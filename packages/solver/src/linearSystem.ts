import { SingularError, Skyline } from './skyline';

export type LinearSolver = 'skyline' | 'sparse';

export interface LinearSystem {
  readonly size: number;
  add(i: number, j: number, value: number): void;
  get(i: number, j: number): number;
  factor(): void;
  solve(rhs: Float64Array): Float64Array;
}

interface SparseFactors {
  colPtr: Int32Array;
  row: Int32Array;
  value: Float64Array;
  diagonal: Float64Array;
}

export interface SparseCsc {
  n: number;
  colPtr: Int32Array;
  row: Int32Array;
  value: Float64Array;
}

export interface SparseInput extends SparseCsc {
  parent: Int32Array;
  factorPtr: Int32Array;
}

/** Returns original equation numbers in elimination order. */
export type SparseOrdering = (matrix: SparseCsc) => Int32Array;
export type SparseKernel = (input: SparseInput) => (rhs: Float64Array) => Float64Array;

const MAX_FACTOR_ENTRIES = 32_000_000;
const MAX_WASM_FACTOR_ENTRIES = 64_000_000;

/** Symmetric upper triangle for assembly, with a sparse left-looking LDLᵀ factor in CSC. */
export class SparseLdl implements LinearSystem {
  private columns: Map<number, number>[] | null;
  private factorData?: SparseFactors;
  private wasmSolve?: ReturnType<SparseKernel>;
  private factorEntries?: number;
  private permutation?: Int32Array;
  private rhsBuffer?: Float64Array;
  private entries: number;

  constructor(readonly n: number, private readonly kernel?: SparseKernel, private readonly order?: SparseOrdering) {
    this.columns = Array.from({ length: n }, (_, j) => new Map([[j, 0]]));
    this.entries = n;
  }

  get size(): number {
    return this.factorEntries ?? this.entries;
  }

  add(i: number, j: number, value: number) {
    if (!this.columns) throw new Error('matrix is already factored');
    const col = this.columns[Math.max(i, j)];
    const row = Math.min(i, j);
    const prior = col.get(row);
    if (prior === undefined) this.entries++;
    col.set(row, (prior ?? 0) + value);
  }

  get(i: number, j: number) {
    if (!this.columns) throw new Error('matrix is already factored');
    return this.columns[Math.max(i, j)].get(Math.min(i, j)) ?? 0;
  }

  private toCsc(columns: Map<number, number>[]): SparseCsc {
    const colPtr = new Int32Array(this.n + 1);
    const row = new Int32Array(this.entries);
    const value = new Float64Array(this.entries);
    let offset = 0;
    for (let j = 0; j < this.n; j++) {
      for (const [i, a] of columns[j]) {
        if (i !== j && a === 0) continue;
        row[offset] = i;
        value[offset++] = a;
      }
      colPtr[j + 1] = offset;
    }
    return { n: this.n, colPtr, row: row.subarray(0, offset), value: value.subarray(0, offset) };
  }

  factor() {
    const columns = this.columns;
    if (!columns) throw new Error('matrix is already factored');
    let ordered = columns;
    if (this.order && this.n) {
      const permutation = this.order(this.toCsc(columns));
      if (permutation.length !== this.n) throw new Error('AMD returned an invalid permutation');
      const index = new Int32Array(this.n).fill(-1);
      permutation.forEach((original, ordinal) => {
        if (original < 0 || original >= this.n || index[original] !== -1) throw new Error('AMD returned an invalid equation index');
        index[original] = ordinal;
      });
      ordered = Array.from({ length: this.n }, () => new Map<number, number>());
      for (let j = 0; j < this.n; j++) {
        for (const [i, value] of columns[j]) {
          if (i !== j && value === 0) continue;
          const a = index[i], b = index[j];
          ordered[Math.max(a, b)].set(Math.min(a, b), value);
        }
      }
      this.permutation = permutation;
      this.rhsBuffer = new Float64Array(this.n);
    }
    try {
      this.factorColumns(ordered);
    } catch (error) {
      if (this.permutation && error instanceof SingularError) {
        throw new SingularError(this.permutation[error.equation], error.message);
      }
      throw error;
    }
  }

  private factorColumns(cols: Map<number, number>[]) {
    const n = this.n;
    const parent = new Int32Array(n).fill(-1);
    const visit = new Int32Array(n).fill(-1);
    const count = new Int32Array(n);
    // Each column entry reaches the diagonal along its elimination-tree path.
    for (let k = 0; k < n; k++) {
      visit[k] = k;
      for (const [i, value] of cols[k]) {
        if (i === k || value === 0) continue;
        for (let j = i; visit[j] !== k; j = parent[j]) {
          if (parent[j] === -1) parent[j] = k;
          count[j]++;
          visit[j] = k;
        }
      }
    }

    const colPtr = new Int32Array(n + 1);
    const maxEntries = this.kernel ? MAX_WASM_FACTOR_ENTRIES : MAX_FACTOR_ENTRIES;
    for (let k = 0; k < n; k++) {
      colPtr[k + 1] = colPtr[k] + count[k];
      if (colPtr[k + 1] > maxEntries) {
        throw new Error('ตัวประกอบเมทริกซ์ใช้หน่วยความจำเกินขอบเขต · ลดขนาดโมเดลหรือวิเคราะห์แยกชั้น');
      }
    }
    this.factorEntries = n + colPtr[n];
    if (this.kernel) {
      this.columns = null;
      this.wasmSolve = this.kernel({ ...this.toCsc(cols), parent, factorPtr: colPtr });
      return;
    }
    const row = new Int32Array(colPtr[n]);
    const value = new Float64Array(colPtr[n]);
    const diagonal = new Float64Array(n);
    const work = new Float64Array(n);
    const path = new Int32Array(n);
    const pattern = new Int32Array(n);
    count.fill(0);
    visit.fill(-1);

    for (let k = 0; k < n; k++) {
      let top = n;
      visit[k] = k;
      for (const [i, value] of cols[k]) {
        if (value === 0) continue;
        work[i] += value;
        let length = 0;
        for (let j = i; visit[j] !== k; j = parent[j]) {
          path[length++] = j;
          visit[j] = k;
        }
        while (length) pattern[--top] = path[--length];
      }
      let pivot = work[k];
      const scale = Math.max(Math.abs(pivot), 1e-30);
      work[k] = 0;
      for (; top < n; top++) {
        const j = pattern[top];
        const y = work[j];
        work[j] = 0;
        const end = colPtr[j] + count[j];
        for (let p = colPtr[j]; p < end; p++) work[row[p]] -= value[p] * y;
        const l = y / diagonal[j];
        pivot -= y * l;
        row[end] = k;
        value[end] = l;
        count[j]++;
      }
      if (!(pivot > scale * 1e-11) || !Number.isFinite(pivot)) {
        throw new SingularError(k, `stiffness matrix is singular at equation ${k}`);
      }
      diagonal[k] = pivot;
    }
    this.factorData = { colPtr, row, value, diagonal };
    this.columns = null;
  }

  solve(rhs: Float64Array) {
    const indices = this.permutation, work = this.rhsBuffer;
    if (!indices || !work) return this.solveOrdered(rhs);
    for (let j = 0; j < this.n; j++) work[j] = rhs[indices[j]];
    this.solveOrdered(work);
    for (let j = 0; j < this.n; j++) rhs[indices[j]] = work[j];
    return rhs;
  }

  private solveOrdered(rhs: Float64Array) {
    if (this.wasmSolve) return this.wasmSolve(rhs);
    if (!this.factorData) throw new Error('factor() first');
    const { colPtr, row, value, diagonal } = this.factorData;
    for (let j = 0; j < this.n; j++) {
      const x = rhs[j];
      for (let p = colPtr[j]; p < colPtr[j + 1]; p++) rhs[row[p]] -= value[p] * x;
    }
    for (let j = 0; j < this.n; j++) rhs[j] /= diagonal[j];
    for (let j = this.n - 1; j >= 0; j--) {
      for (let p = colPtr[j]; p < colPtr[j + 1]; p++) rhs[j] -= value[p] * rhs[row[p]];
    }
    return rhs;
  }
}

export function createLinearSystem(method: LinearSolver, n: number, skylineProfile: () => Int32Array, kernel?: SparseKernel, order?: SparseOrdering): LinearSystem {
  return method === 'sparse' ? new SparseLdl(n, kernel, order) : new Skyline(skylineProfile());
}
