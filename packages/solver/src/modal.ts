import type { LinearSystem } from './linearSystem';
import type { ModalResult } from './types';

export type JointEquationMap = ReadonlyArray<ReadonlyArray<{ eq: number; c: number }>>;

export class ModalConvergenceError extends Error {}

const dot = (a: Float64Array, b: Float64Array) => {
  let out = 0;
  for (let i = 0; i < a.length; i++) out += a[i] * b[i];
  return out;
};

function axpy(out: Float64Array, a: number, x: Float64Array) {
  for (let i = 0; i < out.length; i++) out[i] += a * x[i];
}

function symmetricEigen(matrix: Float64Array, n: number) {
  const modes = Float64Array.from({ length: n * n }, (_, i) => Number(i % (n + 1) === 0));
  for (let sweep = 0; sweep < 50; sweep++) {
    let largest = 0, scale = 0;
    for (let i = 0; i < n; i++) scale = Math.max(scale, Math.abs(matrix[i * n + i]));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const off = matrix[i * n + j];
      largest = Math.max(largest, Math.abs(off));
      if (Math.abs(off) <= 1e-14 * scale) continue;
      const aa = matrix[i * n + i], bb = matrix[j * n + j];
      const tau = (bb - aa) / (2 * off);
      const t = (tau >= 0 ? 1 : -1) / (Math.abs(tau) + Math.hypot(1, tau));
      const c = 1 / Math.hypot(1, t), s = c * t;
      matrix[i * n + i] = aa - t * off;
      matrix[j * n + j] = bb + t * off;
      matrix[i * n + j] = matrix[j * n + i] = 0;
      for (let k = 0; k < n; k++) {
        if (k !== i && k !== j) {
          const p = matrix[k * n + i], q = matrix[k * n + j];
          matrix[k * n + i] = matrix[i * n + k] = c * p - s * q;
          matrix[k * n + j] = matrix[j * n + k] = s * p + c * q;
        }
        const p = modes[k * n + i], q = modes[k * n + j];
        modes[k * n + i] = c * p - s * q;
        modes[k * n + j] = s * p + c * q;
      }
    }
    if (largest <= 1e-13 * scale) break;
  }
  return Array.from({ length: n }, (_, i) => ({
    reciprocal: matrix[i * n + i],
    vector: Float64Array.from({ length: n }, (_, k) => modes[k * n + i]),
  })).sort((a, b) => b.reciprocal - a.reciprocal);
}

/** Diagonal global translational mass reduced through the same constraints as stiffness. */
export function solveModes(
  K: LinearSystem,
  equations: number,
  map: JointEquationMap,
  nodeMass: Float64Array,
  requested: number,
  progress?: (message: string) => void,
  inertiaMap = map,
): ModalResult {
  const totalMass = [0, 0, 0];
  let horizontalMass = 0;
  const loadDirections = totalMass.map(() => new Float64Array(equations));
  const active: { terms: JointEquationMap[number]; mass: number }[] = [];
  for (const [node, mass] of nodeMass.entries()) {
    if (!(mass > 0)) continue;
    if (inertiaMap[node * 6].length || inertiaMap[node * 6 + 1].length) horizontalMass += mass;
    for (let q = 0; q < 3; q++) {
      const terms = inertiaMap[node * 6 + q];
      if (!terms.length) continue;
      active.push({ terms, mass });
      totalMass[q] += mass;
      for (const t of terms) loadDirections[q][t.eq] += t.c * mass;
    }
  }
  if (!active.length) throw new Error('Modal ต้องมีมวลที่จุดต่อที่เคลื่อนที่ได้ · ตรวจ Mass Source และจุดรองรับ');
  // Additional vectors keep frequency clusters near the requested cutoff inside the subspace.
  const size = Math.min(equations, active.length, requested + Math.max(6, Math.ceil(requested * 0.75)));
  function massTimes(x: Float64Array) {
    const out = new Float64Array(equations);
    for (const { mass, terms } of active) {
      let d = 0;
      for (const term of terms) d += term.c * x[term.eq];
      for (const term of terms) out[term.eq] += term.c * mass * d;
    }
    return out;
  }

  type Basis = { q: Float64Array; mq: Float64Array }[];
  const orthonormalize = (columns: Float64Array[]): Basis => {
    const basis: Basis = [];
    for (const q of columns) {
      const mq = massTimes(q);
      const initial = dot(q, mq);
      for (let pass = 0; pass < 2; pass++) for (const p of basis) {
        const a = dot(p.mq, q);
        axpy(q, -a, p.q);
        axpy(mq, -a, p.mq);
      }
      const norm = dot(q, mq);
      if (!(norm > 1e-20 * initial)) continue;
      const s = 1 / Math.sqrt(norm);
      for (let k = 0; k < equations; k++) { q[k] *= s; mq[k] *= s; }
      basis.push({ q, mq });
    }
    return basis;
  };

  let seed = 29123;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  let basis = orthonormalize(Array.from({ length: size }, () => K.solve(massTimes(Float64Array.from({ length: equations }, random)))));
  if (!basis.length) throw new Error('Modal จัดกลุ่มสมการที่มีมวลไม่ได้');
  const count = Math.min(requested, basis.length);
  const tolerance = 1e-7;
  const maxIterations = 80;
  let modes: ModalResult['modes'] = [];
  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const width = basis.length;
    const image = basis.map((p) => K.solve(p.mq.slice()));
    const h = new Float64Array(width * width);
    for (let i = 0; i < width; i++) for (let j = 0; j <= i; j++) h[i * width + j] = h[j * width + i] = dot(basis[i].mq, image[j]);
    const projections = symmetricEigen(h, width).slice(0, count);
    modes = projections.map(({ reciprocal, vector }) => {
      if (!(reciprocal > 0) || !Number.isFinite(reciprocal)) throw new Error('Modal พบความถี่ไม่เป็นบวก');
      const shape = new Float64Array(equations), residual = new Float64Array(equations);
      for (let k = 0; k < width; k++) {
        axpy(shape, vector[k], basis[k].q);
        axpy(residual, vector[k], image[k]);
      }
      axpy(residual, -reciprocal, shape);
      const error = Math.sqrt(Math.max(0, dot(residual, massTimes(residual)))) / reciprocal;
      const participation = loadDirections.map((f) => dot(f, shape));
      const massRatio = participation.map((factor, i) => totalMass[i] ? factor ** 2 / totalMass[i] : 0);
      const displacement = Float64Array.from(map, (terms) => terms.reduce((sum, t) => sum + t.c * shape[t.eq], 0));
      const omega = 1 / Math.sqrt(reciprocal);
      return { period: 2 * Math.PI / omega, frequency: omega / (2 * Math.PI), participation, massRatio, displacement, error };
    });
    if (modes.length === count && modes.every((mode) => mode.error <= tolerance)) {
      progress?.(`Modal · ลู่เข้าที่รอบ ${iteration} · ${modes.length} โหมด`);
      return { totalMass, horizontalMass, modes, iterations: iteration };
    }
    basis = orthonormalize(image);
    if (basis.length < count) break;
  }
  throw new ModalConvergenceError(`Modal ยังไม่ลู่เข้า · ค่าคลาดเคลื่อนสูงสุด ${Math.max(...modes.map((mode) => mode.error)).toExponential(2)}`);
}
