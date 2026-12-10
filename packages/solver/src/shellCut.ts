import type { LoadResult, Model, ShellForces } from './types';

export interface FloorShellCut {
  axis: 'X' | 'Y';
  at: number;
  level: number;
  from: number;
  to: number;
}

const TOL = 1e-7;
const near = (a: number, b: number) => Math.abs(a - b) <= TOL;

/** Integrate piecewise-constant floor shell resultants on the positive global cut face. */
export function floorShellSectionCut(model: Model, result: LoadResult, cut: FloorShellCut) {
  const { axis, at, level, from, to } = cut;
  if (![at, level, from, to].every(Number.isFinite) || to - from <= TOL) return null;
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const intervals: { lo: number; hi: number; values: ShellForces; positiveSide: boolean }[] = [];
  const normal = axis === 'X' ? 'x' : 'y', along = normal === 'x' ? 'y' : 'x';
  for (const shell of model.shells ?? []) {
    const values = result.shells?.[shell.id];
    const [a, b, c, d] = shell.nodes.map((id) => nodes.get(id));
    if (!values || !a || !b || !c || !d || ![a, b, c, d].every((n) => near(n.z, level))) continue;
    if (!near(a.y, b.y) || !near(b.x, c.x) || !near(c.y, d.y) || !near(d.x, a.x) || b.x <= a.x || d.y <= a.y) continue;
    if (at < a[normal] - TOL || at > c[normal] + TOL) continue;
    const lo = Math.max(from, a[along]), hi = Math.min(to, c[along]);
    if (hi - lo > TOL) intervals.push({ lo, hi, values, positiveSide: c[normal] - at > TOL });
  }
  if (!intervals.length) return null;
  const stations = [...new Set(intervals.flatMap(({ lo, hi }) => [lo, hi]))].sort((a, b) => a - b);
  intervals.sort((a, b) => a.lo - b.lo);
  const scale = axis === 'X' ? [0, 2, 6, 3, 5] : [1, 2, 7, 4, 5];
  const total = [0, 0, 0, 0, 0];
  let width = 0, next = 0;
  let active: typeof intervals = [];
  for (let i = 1; i < stations.length; i++) {
    const length = stations[i] - stations[i - 1];
    if (length <= TOL) continue;
    const mid = (stations[i] + stations[i - 1]) / 2;
    active = active.filter((item) => item.hi > mid);
    while (next < intervals.length && intervals[next].lo <= mid) {
      const item = intervals[next++];
      if (item.hi > mid) active.push(item);
    }
    const section = active.find((item) => item.positiveSide) ?? active[0];
    if (!section) continue;
    width += length;
    scale.forEach((component, j) => { total[j] += section.values[component] * length; });
  }
  const [axial, inPlaneShear, transverseShear, bending, twisting] = total;
  return { width, axial, inPlaneShear, transverseShear, bending, twisting };
}
