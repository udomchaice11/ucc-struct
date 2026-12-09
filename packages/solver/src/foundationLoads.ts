import { pileLayout } from './foundations';
import type { FoundationAssignment } from './types';

export function foundationLoads(cap: FoundationAssignment, reaction: readonly number[], weightFactor = 0) {
  const points = pileLayout(cap.count, cap.spacing);
  const edge = Math.max(cap.diameter, 0.3);
  const width = 2 * (Math.max(...points.map(([x]) => Math.abs(x))) + edge);
  const depth = 2 * (Math.max(...points.map(([, y]) => Math.abs(y))) + edge);
  const weight = width * depth * cap.thickness * 24;
  const [fx, fy, fz, mx, my, mz] = reaction;
  const axial = fz + weight * weightFactor;
  // Move the load from the cap top to the plane of the pile heads.
  const headMx = mx - cap.thickness * fy;
  const headMy = my + cap.thickness * fx;
  const xx = points.reduce((sum, [x]) => sum + x * x, 0);
  const yy = points.reduce((sum, [, y]) => sum + y * y, 0);
  const piles = points.map(([x, y]) => ({
    x, y, force: axial / points.length + (yy ? headMx * y / yy : 0) - (xx ? headMy * x / xx : 0),
  }));
  return { width, depth, weight, axial, headMx, headMy, piles,
    residualMx: yy ? 0 : headMx, residualMy: xx ? 0 : headMy, residualMz: mz };
}
