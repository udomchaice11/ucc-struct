// 3D Euler–Bernoulli frame element, 12 DOF: [u1 v1 w1 θx1 θy1 θz1  u2 v2 w2 θx2 θy2 θz2]
// v/θz bend in the 1-2 plane (I33), w/θy bend in the 1-3 plane (I22).

export type Vec3 = [number, number, number];

export interface Axes {
  L: number;
  /** Rows: local 1, 2, 3 expressed in global components (row-major 3×3). */
  R: Float64Array;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function memberAxes(pi: Vec3, pj: Vec3, angleDeg = 0): Axes {
  const d: Vec3 = [pj[0] - pi[0], pj[1] - pi[1], pj[2] - pi[2]];
  const L = Math.hypot(d[0], d[1], d[2]);
  if (!(L > 1e-9)) throw new Error('zero-length member');
  const x: Vec3 = [d[0] / L, d[1] / L, d[2] / L];
  const vertical = Math.abs(x[2]) > 0.999;
  const ref: Vec3 = vertical ? [1, 0, 0] : [0, 0, 1];
  const p = dot(ref, x);
  let v2 = norm([ref[0] - p * x[0], ref[1] - p * x[1], ref[2] - p * x[2]]);
  let v3 = cross(x, v2);
  if (angleDeg) {
    const c = Math.cos((angleDeg * Math.PI) / 180);
    const s = Math.sin((angleDeg * Math.PI) / 180);
    const n2: Vec3 = [c * v2[0] + s * v3[0], c * v2[1] + s * v3[1], c * v2[2] + s * v3[2]];
    const n3: Vec3 = [-s * v2[0] + c * v3[0], -s * v2[1] + c * v3[1], -s * v2[2] + c * v3[2]];
    v2 = n2;
    v3 = n3;
  }
  const R = new Float64Array([x[0], x[1], x[2], v2[0], v2[1], v2[2], v3[0], v3[1], v3[2]]);
  return { L, R };
}

export function localStiffness(E: number, G: number, A: number, I33: number, I22: number, J: number, L: number): Float64Array {
  const k = new Float64Array(144);
  const set = (r: number, c: number, v: number) => {
    k[r * 12 + c] = v;
    k[c * 12 + r] = v;
  };
  const ea = (E * A) / L;
  set(0, 0, ea); set(6, 6, ea); set(0, 6, -ea);
  const gj = (G * J) / L;
  set(3, 3, gj); set(9, 9, gj); set(3, 9, -gj);
  // 1-2 plane, I33: v (1, 7), θz (5, 11)
  {
    const EI = E * I33;
    const a = (12 * EI) / L ** 3, b = (6 * EI) / L ** 2, c = (4 * EI) / L, d = (2 * EI) / L;
    set(1, 1, a); set(1, 5, b); set(1, 7, -a); set(1, 11, b);
    set(5, 5, c); set(5, 7, -b); set(5, 11, d);
    set(7, 7, a); set(7, 11, -b);
    set(11, 11, c);
  }
  // 1-3 plane, I22: w (2, 8), θy (4, 10)
  {
    const EI = E * I22;
    const a = (12 * EI) / L ** 3, b = (6 * EI) / L ** 2, c = (4 * EI) / L, d = (2 * EI) / L;
    set(2, 2, a); set(2, 4, -b); set(2, 8, -a); set(2, 10, -b);
    set(4, 4, c); set(4, 8, b); set(4, 10, d);
    set(8, 8, a); set(8, 10, b);
    set(10, 10, c);
  }
  return k;
}

/** global (12) → local (12): u_l = T u_g */
export function toLocal(R: Float64Array, g: ArrayLike<number>, out = new Float64Array(12)): Float64Array {
  for (let blk = 0; blk < 4; blk++) {
    const o = blk * 3;
    for (let r = 0; r < 3; r++) out[o + r] = R[r * 3] * g[o] + R[r * 3 + 1] * g[o + 1] + R[r * 3 + 2] * g[o + 2];
  }
  return out;
}

/** local (12) → global (12): f_g = Tᵀ f_l */
export function toGlobal(R: Float64Array, l: ArrayLike<number>, out = new Float64Array(12)): Float64Array {
  for (let blk = 0; blk < 4; blk++) {
    const o = blk * 3;
    for (let c = 0; c < 3; c++) out[o + c] = R[c] * l[o] + R[3 + c] * l[o + 1] + R[6 + c] * l[o + 2];
  }
  return out;
}

/** k_g = Tᵀ k_l T */
export function globalStiffness(kl: Float64Array, R: Float64Array): Float64Array {
  const kt = new Float64Array(144);
  // kt = k_l T  (T block-diagonal with R)
  for (let r = 0; r < 12; r++) {
    for (let blk = 0; blk < 4; blk++) {
      const o = blk * 3;
      for (let c = 0; c < 3; c++) {
        kt[r * 12 + o + c] = kl[r * 12 + o] * R[c] + kl[r * 12 + o + 1] * R[3 + c] + kl[r * 12 + o + 2] * R[6 + c];
      }
    }
  }
  const kg = new Float64Array(144);
  for (let blk = 0; blk < 4; blk++) {
    const o = blk * 3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 12; c++) {
        kg[(o + r) * 12 + c] = R[r] * kt[o * 12 + c] + R[3 + r] * kt[(o + 1) * 12 + c] + R[6 + r] * kt[(o + 2) * 12 + c];
      }
    }
  }
  return kg;
}

/** Equivalent nodal loads (local) for a full-length uniform load [w1, w2, w3]. */
export function uniformEquivalent(w: [number, number, number], L: number): Float64Array {
  const [wx, wy, wz] = w;
  const L2 = (L * L) / 12;
  return new Float64Array([
    (wx * L) / 2, (wy * L) / 2, (wz * L) / 2, 0, -wz * L2, wy * L2,
    (wx * L) / 2, (wy * L) / 2, (wz * L) / 2, 0, wz * L2, -wy * L2,
  ]);
}

/** Member end points including rigid end offsets. */
export function memberEnds(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  offset?: { i?: Vec3 | [number, number, number]; j?: Vec3 | [number, number, number] },
): [Vec3, Vec3] {
  const oi = offset?.i ?? [0, 0, 0], oj = offset?.j ?? [0, 0, 0];
  return [[a.x + oi[0], a.y + oi[1], a.z + oi[2]], [b.x + oj[0], b.y + oj[1], b.z + oj[2]]];
}

/**
 * Rigid-link transformation from node DOFs to member-end DOFs (both global):
 * u_end = u_node + θ_node × r = u_node − [r]× θ_node, θ_end = θ_node.
 */
export function offsetT(oi: Vec3 | null, oj: Vec3 | null): Float64Array {
  const T = new Float64Array(144);
  for (let k = 0; k < 12; k++) T[k * 12 + k] = 1;
  const put = (base: number, r: Vec3 | null) => {
    if (!r) return;
    const [x, y, z] = r;
    // −[r]× = [[0, z, −y], [−z, 0, x], [y, −x, 0]]
    const S = [0, z, -y, -z, 0, x, y, -x, 0];
    for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) T[(base + a) * 12 + base + 3 + c] = S[a * 3 + c];
  };
  put(0, oi);
  put(6, oj);
  return T;
}

/** Tᵀ K T */
export function transformK(K: Float64Array, T: Float64Array): Float64Array {
  const KT = new Float64Array(144);
  for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) {
    let s = 0;
    for (let k = 0; k < 12; k++) s += K[r * 12 + k] * T[k * 12 + c];
    KT[r * 12 + c] = s;
  }
  const out = new Float64Array(144);
  for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) {
    let s = 0;
    for (let k = 0; k < 12; k++) s += T[k * 12 + r] * KT[k * 12 + c];
    out[r * 12 + c] = s;
  }
  return out;
}

/** y = T x (transpose = false) or Tᵀ x */
export function mulT(T: Float64Array, x: ArrayLike<number>, transpose: boolean, out = new Float64Array(12)): Float64Array {
  for (let r = 0; r < 12; r++) {
    let s = 0;
    for (let k = 0; k < 12; k++) s += (transpose ? T[k * 12 + r] : T[r * 12 + k]) * x[k];
    out[r] = s;
  }
  return out;
}
