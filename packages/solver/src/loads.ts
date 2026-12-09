import type { Seg } from './types';

const G = [-Math.sqrt(0.6), 0, Math.sqrt(0.6)];
const W = [5 / 9, 8 / 9, 5 / 9];

/** Intensity of a segment at x (component k), assuming a ≤ x ≤ b. */
export function segAt(s: Seg, k: number, x: number): number {
  const t = s.b > s.a ? (x - s.a) / (s.b - s.a) : 0;
  return s.wa[k] + (s.wb[k] - s.wa[k]) * t;
}

/** Equivalent nodal loads (local, 12) of one segment on a member of length L (exact for linear loads). */
export function segEquivalent(s: Seg, L: number, out = new Float64Array(12)): Float64Array {
  const a = Math.max(0, s.a), b = Math.min(L, s.b);
  if (b <= a) return out;
  const h = (b - a) / 2, m = (a + b) / 2;
  for (let g = 0; g < 3; g++) {
    const x = m + h * G[g];
    const wt = h * W[g];
    const xi = x / L;
    const N1 = 1 - 3 * xi ** 2 + 2 * xi ** 3;
    const N2 = L * (xi - 2 * xi ** 2 + xi ** 3);
    const N3 = 3 * xi ** 2 - 2 * xi ** 3;
    const N4 = L * (-(xi ** 2) + xi ** 3);
    const qx = segAt(s, 0, x) * wt, qy = segAt(s, 1, x) * wt, qz = segAt(s, 2, x) * wt, qt = segAt(s, 3, x) * wt;
    out[0] += (1 - xi) * qx; out[6] += xi * qx;
    out[1] += N1 * qy; out[5] += N2 * qy; out[7] += N3 * qy; out[11] += N4 * qy;
    out[2] += N1 * qz; out[4] -= N2 * qz; out[8] += N3 * qz; out[10] -= N4 * qz;
    out[3] += (1 - xi) * qt; out[9] += xi * qt;
  }
  return out;
}

/**
 * Load resultants on [0, s]: R[k] = ∫ q_k dx and moments about the cut I[k] = ∫ (s − x) q_k dx.
 * Exact for linear segments.
 */
export function segResultants(segs: Seg[], s: number) {
  const R = [0, 0, 0, 0];
  const I = [0, 0, 0, 0];
  for (const sg of segs) {
    const a = sg.a, b = Math.min(sg.b, s);
    if (b <= a) continue;
    const h = (b - a) / 2, m = (a + b) / 2;
    for (let g = 0; g < 3; g++) {
      const x = m + h * G[g];
      const wt = h * W[g];
      for (let k = 0; k < 4; k++) {
        const q = segAt(sg, k, x) * wt;
        R[k] += q;
        I[k] += (s - x) * q;
      }
    }
  }
  return { R, I };
}

/** Breakpoints of all segments inside (0, L), sorted, including 0 and L. */
export function breakpoints(segs: Seg[], L: number): number[] {
  const set = new Set<number>([0, L]);
  for (const s of segs) {
    if (s.a > 0 && s.a < L) set.add(s.a);
    if (s.b > 0 && s.b < L) set.add(s.b);
  }
  return [...set].sort((p, q) => p - q);
}

export const GAUSS3 = { G, W };
