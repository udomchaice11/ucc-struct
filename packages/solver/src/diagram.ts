import { memberAxes, memberEnds, type Vec3 } from './frame';
import { breakpoints, GAUSS3, segResultants } from './loads';
import { lookup } from './lookup';
import type { LoadResult, Model } from './types';

export interface Stations {
  L: number;
  s: number[];
  N: number[];
  V2: number[];
  V3: number[];
  T: number[];
  M2: number[];
  M3: number[];
  /** Global displacement at each station [dx, dy, dz] */
  defl: [number, number, number][];
  /** Local axes rows (1, 2, 3) in global components */
  R: Float64Array;
  /** Start of the flexible member (node i plus any rigid offset), global */
  origin: Vec3;
}

export type ForceKey = 'N' | 'V2' | 'V3' | 'T' | 'M2' | 'M3';

/** Section forces at distance s along the flexible member, from its local i end. */
export function memberSectionForces(result: LoadResult, memberId: string, s: number): Record<ForceKey, number> | undefined {
  const F = result.end[memberId];
  if (!F) return undefined;
  const { R, I } = segResultants(result.segs[memberId] ?? [], s);
  return {
    N: -(F[0] + R[0]),
    V2: -(F[1] + R[1]),
    V3: -(F[2] + R[2]),
    T: -(F[3] + R[3]),
    M2: -(F[4] + s * F[2] + I[2]),
    M3: -(F[5] - s * F[1] - I[1]),
  };
}

/**
 * Internal forces along a member (sign convention: N tension +, M3 sagging +).
 * Deflection is the exact elastic curve: end displacements/rotations plus double integration of curvature.
 */
export function memberStations(model: Model, res: LoadResult, memberId: string, n = 21, withDefl = true, extra?: (length: number) => number[]): Stations {
  const lk = lookup(model);
  const m = lk.member.get(memberId);
  if (!m) throw new Error(`member ${memberId} not found`);
  const a = lk.node.get(m.i)!;
  const b = lk.node.get(m.j)!;
  const [pi, pj] = memberEnds(a, b, m.offset);
  const { L, R } = memberAxes(pi, pj, m.angle ?? 0);
  const sec = lk.section.get(m.section)!;
  const mat = lk.material.get(m.material)!;
  const ul = res.local[memberId];
  const segs = res.segs[memberId] ?? [];
  const EI3 = mat.E * sec.I33, EI2 = mat.E * sec.I22;

  const forces = (s: number) => memberSectionForces(res, memberId, s)!;
  // ∫0^s (s − x) κ(x) dx, exact for piecewise polynomial moments
  const bps = breakpoints(segs, L);
  const doubleInt = (s: number, key: 'M3' | 'M2') => {
    let acc = 0;
    for (let k = 0; k < bps.length - 1; k++) {
      const x0 = bps[k], x1 = Math.min(bps[k + 1], s);
      if (x1 <= x0) break;
      const h = (x1 - x0) / 2, mid = (x0 + x1) / 2;
      for (let g = 0; g < 3; g++) {
        const x = mid + h * GAUSS3.G[g];
        acc += h * GAUSS3.W[g] * (s - x) * forces(x)[key];
      }
    }
    return acc;
  };
  const v = (s: number) => ul[1] + ul[5] * s + doubleInt(s, 'M3') / EI3;
  const w = (s: number) => ul[2] - ul[4] * s - doubleInt(s, 'M2') / EI2;
  const ev = withDefl ? ul[7] - v(L) : 0, ew = withDefl ? ul[8] - w(L) : 0;

  const out: Stations = { L, s: [], N: [], V2: [], V3: [], T: [], M2: [], M3: [], defl: [], R, origin: pi };
  const regular = Array.from({ length: n }, (_, k) => (L * k) / (n - 1));
  const positions = extra ? [...new Set([...regular, ...extra(L).filter((x) => x >= 0 && x <= L)])].sort((a, b) => a - b) : regular;
  for (const s of positions) {
    const f = forces(s);
    out.s.push(s);
    out.N.push(f.N); out.V2.push(f.V2); out.V3.push(f.V3); out.T.push(f.T); out.M2.push(f.M2); out.M3.push(f.M3);
    if (!withDefl) { out.defl.push([0, 0, 0]); continue; }
    const u = ul[0] + ((ul[6] - ul[0]) * s) / L;
    const vv = v(s) + (ev * s) / L;
    const ww = w(s) + (ew * s) / L;
    out.defl.push([R[0] * u + R[3] * vv + R[6] * ww, R[1] * u + R[4] * vv + R[7] * ww, R[2] * u + R[5] * vv + R[8] * ww]);
  }
  return out;
}

export function memberExtreme(st: Stations, key: ForceKey): { max: number; min: number; absMax: number } {
  const arr = st[key];
  let max = -Infinity, min = Infinity;
  for (const v of arr) {
    if (v > max) max = v;
    if (v < min) min = v;
  }
  return { max, min, absMax: Math.max(Math.abs(max), Math.abs(min)) };
}

/** Peak combined normal stress |N|/A + |M3|/S33 + |M2|/S22 along the member, kPa. */
export function memberStress(model: Model, st: Stations, memberId: string): number {
  const lk = lookup(model);
  const m = lk.member.get(memberId)!;
  const sec = lk.section.get(m.section)!;
  const b = sec.shape?.b ?? Math.sqrt(sec.A), h = sec.shape?.h ?? Math.sqrt(sec.A);
  const tee = sec.shape?.kind === 'tee' ? sec.shape : undefined;
  const S33 = sec.I33 / (tee ? Math.max(tee.centroid, h - tee.centroid) : h / 2);
  const S22 = sec.I22 / ((tee?.bf ?? b) / 2);
  let mx = 0;
  for (let k = 0; k < st.s.length; k++) mx = Math.max(mx, Math.abs(st.N[k]) / sec.A + Math.abs(st.M3[k]) / S33 + Math.abs(st.M2[k]) / S22);
  return mx;
}
