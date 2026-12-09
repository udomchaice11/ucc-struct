// Skyline (profile) storage with LDLᵀ factorisation — symmetric positive definite systems.
// Column j stores rows top[j]..j contiguously.

export class SingularError extends Error {
  constructor(public equation: number, message: string) {
    super(message);
    this.name = 'SingularError';
  }
}

export class Skyline {
  readonly n: number;
  readonly top: Int32Array;
  readonly ptr: Int32Array;
  readonly a: Float64Array;
  private factored = false;

  constructor(top: Int32Array) {
    this.n = top.length;
    this.top = top;
    this.ptr = new Int32Array(this.n + 1);
    for (let j = 0; j < this.n; j++) this.ptr[j + 1] = this.ptr[j] + (j - top[j] + 1);
    this.a = new Float64Array(this.ptr[this.n]);
  }

  get size(): number {
    return this.ptr[this.n];
  }

  /** Adds v to A(i, j) with i ≤ j (upper triangle). */
  add(i: number, j: number, v: number): void {
    if (i > j) [i, j] = [j, i];
    const t = this.top[j];
    if (i < t) throw new Error(`entry (${i},${j}) outside profile`);
    this.a[this.ptr[j] + (i - t)] += v;
  }

  get(i: number, j: number): number {
    if (i > j) [i, j] = [j, i];
    const t = this.top[j];
    if (i < t) return 0;
    return this.a[this.ptr[j] + (i - t)];
  }

  /** In-place LDLᵀ (Crout, column by column). Throws SingularError on a non-positive pivot. */
  factor(): void {
    const { n, top, ptr, a } = this;
    const diag0 = new Float64Array(n);
    for (let j = 0; j < n; j++) diag0[j] = a[ptr[j] + (j - top[j])];
    for (let j = 0; j < n; j++) {
      const tj = top[j];
      const pj = ptr[j];
      // g_ij = a_ij - Σ l_ki g_kj
      for (let i = tj + 1; i < j; i++) {
        const ti = top[i];
        const pi = ptr[i];
        const k0 = Math.max(ti, tj);
        let s = 0;
        for (let k = k0; k < i; k++) s += a[pi + (k - ti)] * a[pj + (k - tj)];
        a[pj + (i - tj)] -= s;
      }
      let d = a[pj + (j - tj)];
      for (let i = tj; i < j; i++) {
        const g = a[pj + (i - tj)];
        const di = a[ptr[i] + (i - top[i])];
        const l = g / di;
        d -= l * g;
        a[pj + (i - tj)] = l;
      }
      const scale = Math.max(Math.abs(diag0[j]), 1e-30);
      if (!(d > scale * 1e-11)) {
        throw new SingularError(j, `stiffness matrix is singular at equation ${j}`);
      }
      a[pj + (j - tj)] = d;
    }
    this.factored = true;
  }

  /** Solves A x = b in place (b becomes x). Requires factor(). */
  solve(b: Float64Array): Float64Array {
    if (!this.factored) throw new Error('factor() first');
    const { n, top, ptr, a } = this;
    for (let j = 0; j < n; j++) {
      const tj = top[j];
      const pj = ptr[j];
      let s = 0;
      for (let i = tj; i < j; i++) s += a[pj + (i - tj)] * b[i];
      b[j] -= s;
    }
    for (let j = 0; j < n; j++) b[j] /= a[ptr[j] + (j - top[j])];
    for (let j = n - 1; j >= 0; j--) {
      const tj = top[j];
      const pj = ptr[j];
      const xj = b[j];
      for (let i = tj; i < j; i++) b[i] -= a[pj + (i - tj)] * xj;
    }
    return b;
  }
}
