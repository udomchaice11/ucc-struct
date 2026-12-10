import { pileLayout } from './foundations';
import type { DOF6, FoundationAssignment } from './types';

/** Condensed stiffness for identical axial springs on a centred, rigid pile cap. */
export function pileGroupAxialSprings(cap: FoundationAssignment): DOF6 {
  const k = cap.pileAxialStiffness ?? 0;
  const xy = pileLayout(cap.count, cap.spacing);
  return [0, 0, k * xy.length, k * xy.reduce((sum, [, y]) => sum + y * y, 0), k * xy.reduce((sum, [x]) => sum + x * x, 0), 0];
}

export function foundationLoads(cap: FoundationAssignment, reaction: readonly number[], weightFactor = 0) {
  const points = pileLayout(cap.count, cap.spacing);
  const edge = Math.max(cap.diameter, 0.3);
  const width = 2 * (Math.max(...points.map(([x]) => Math.abs(x))) + edge);
  const depth = 2 * (Math.max(...points.map(([, y]) => Math.abs(y))) + edge);
  const weight = width * depth * cap.thickness * 24;
  const [fx, fy, fz, mx, my, mz] = reaction;
  const axial = fz + weight * weightFactor;
  // A condensed axial group already returns the rocking reaction from its pile spring forces.
  const headShift = (cap.pileAxialStiffness ?? 0) > 0 ? 0 : cap.thickness;
  const headMx = mx - headShift * fy;
  const headMy = my + headShift * fx;
  const xx = points.reduce((sum, [x]) => sum + x * x, 0);
  const yy = points.reduce((sum, [, y]) => sum + y * y, 0);
  const piles = points.map(([x, y]) => ({
    x, y, force: axial / points.length + (yy ? headMx * y / yy : 0) - (xx ? headMy * x / xx : 0),
  }));
  return { width, depth, weight, axial, headMx, headMy, piles,
    residualMx: yy ? 0 : headMx, residualMy: xx ? 0 : headMy, residualMz: mz };
}
