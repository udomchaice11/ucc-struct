import { checkPunching, type PunchingDemand } from './punching';

type Point = { x: number; y: number };
export interface PunchingStudInput {
  width: number;
  length: number;
  depth: number;
  thickness: number;
  fc: number;
  demand: PunchingDemand;
  /** Clear distances from column faces to the nearest edge, opening or adjacent support, mm. */
  clearX: number;
  clearY: number;
  diameter: number;
  headDiameter: number;
  assemblyHeight: number;
  topCover: number;
  bottomCover: number;
  barDiameter: number;
  fy: number;
}

/** Offset a convex, counter-clockwise polygon by the same perpendicular distance on all sides. */
function offset(points: Point[], distance: number) {
  const normals = points.map((p, i) => {
    const q = points[(i + 1) % points.length];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    return { x: (q.y - p.y) / length, y: -(q.x - p.x) / length };
  });
  return points.map((p, i) => {
    const a = normals[(i + points.length - 1) % points.length], b = normals[i];
    const factor = distance / (1 + a.x * b.x + a.y * b.y);
    return { x: p.x + factor * (a.x + b.x), y: p.y + factor * (a.y + b.y) };
  });
}

function railPerimeter(halfWidth: number, halfLength: number, nx: number, ny: number, extent: number, d: number, demand: PunchingDemand) {
  const sx = halfWidth * (1 - 1 / nx), sy = halfLength * (1 - 1 / ny);
  const hx = halfWidth + extent, hy = halfLength + extent;
  const vertices = offset([
    { x: hx, y: sy }, { x: sx, y: hy }, { x: -sx, y: hy }, { x: -hx, y: sy },
    { x: -hx, y: -sy }, { x: -sx, y: -hy }, { x: sx, y: -hy }, { x: hx, y: -sy },
  ], d / 2);
  let b0 = 0, ix = 0, iy = 0;
  for (const [i, p] of vertices.entries()) {
    const q = vertices[(i + 1) % vertices.length];
    const l = Math.hypot(p.x - q.x, p.y - q.y);
    b0 += l;
    ix += l * d / 3 * (p.y ** 2 + p.y * q.y + q.y ** 2);
    iy += l * d / 3 * (p.x ** 2 + p.x * q.x + q.x ** 2);
  }
  // Symmetry makes the centroid the column centre and the product of inertia zero.
  // For the diagonal perimeter, use the line inertia and the whole moment as eccentric shear.
  const direct = demand.shear * 1e3 / (b0 * d);
  const stress = Math.max(...vertices.map((p) => Math.abs(direct + demand.mx * 1e6 * p.y / ix - demand.my * 1e6 * p.x / iy)));
  return { vertices, b0, stress, ix, iy };
}

const floor5 = (v: number) => Math.floor(v / 5) * 5;
/** ACI 318-19 §§8.7.7, 22.6.4.2, 22.6.6, 22.6.8. Symmetric interior four-sided stud layout. */
export function designPunchingStuds(i: PunchingStudInput) {
  const { width, length, depth: d, thickness, fc, demand, clearX, clearY, diameter, headDiameter, assemblyHeight, topCover, bottomCover, barDiameter, fy } = i;
  if (![width, length, d, thickness, fc, clearX, clearY, diameter, headDiameter, assemblyHeight, topCover, bottomCover, barDiameter, fy,
    demand.shear, demand.mx, demand.my].every(Number.isFinite)
    || Math.min(width, length, d, thickness, fc, clearX, clearY, diameter, headDiameter, assemblyHeight, topCover, bottomCover, barDiameter, fy) <= 0
    || d < 100 || d >= thickness || fc > 70 || fy > 420 || demand.shear < 0) return undefined;
  const base = checkPunching({ width, length, depth: d, fc, demand, location: 'interior' })!.column;
  const maxStress = 0.75 * 0.66 * Math.sqrt(fc);
  const vcInside = Math.min(0.25, 0.17 + 0.33 / base.beta, 0.17 + 0.083 * 40 * d / base.b0) * base.sizeFactor * Math.sqrt(fc);
  const phiVcOutside = 0.75 * 0.17 * base.sizeFactor * Math.sqrt(fc);
  const minHeight = thickness - topCover - bottomCover - barDiameter / 2;
  const maxHeight = thickness - topCover - bottomCover;
  const headRatio = (headDiameter / diameter) ** 2 - 1;
  const limits = { base, maxStress, vcInside, phiVcOutside, minHeight, maxHeight, headRatio };
  if (clearX < 4 * thickness || clearY < 4 * thickness) return { ...limits, status: 'clearance' as const };
  if (minHeight <= 0 || assemblyHeight < minHeight || assemblyHeight > maxHeight || headRatio < 10) return { ...limits, status: 'assembly' as const };
  if (base.stress / maxStress > 1) return { ...limits, status: 'crushing' as const };

  const first = floor5(d / 2);
  const pitch = first;
  if (pitch < headDiameter + 5) return { ...limits, status: 'assembly' as const };
  // Flat slabs with fully symmetric rails. Keep the first perimeter rail separation at most 2d, including corners.
  const minX = Math.max(2, Math.ceil(width / d));
  const minY = Math.max(2, Math.ceil(length / d));
  const studArea = Math.PI * diameter ** 2 / 4;
  const maxRows = Math.min(24, Math.floor((Math.min(clearX, clearY) - d / 2 - first) / pitch) + 1);
  const vMin = 0.17 * Math.sqrt(fc);
  const q = (b0: number) => b0 * pitch / fy;
  type Layout = { nx: number; ny: number; rows: number; av: number; avMin: number; avRequired: number; insideRatio: number; outsideRatio: number;
    outside: ReturnType<typeof railPerimeter>; cost: number; extent: number };
  let best: Layout | undefined;
  for (let nx = minX; nx <= 16; nx++) for (let ny = minY; ny <= 16; ny++) {
    if (width / nx < headDiameter + 5 || length / ny < headDiameter + 5) continue;
    const av = 2 * (nx + ny) * studArea;
    const avReq = Math.max(vMin, base.stress / 0.75 - vcInside) * q(base.b0);
    if (av < avReq || 4 * (nx + ny) >= (best?.cost ?? Infinity)) continue;
    let intermediateB0 = base.b0;
    let stressInside = base.stress;
    for (let row = 2; row <= maxRows; row++) {
      const extent = first + (row - 1) * pitch;
      const innerRow = railPerimeter(width / 2, length / 2, nx, ny, extent - pitch, d, demand);
      intermediateB0 = Math.max(intermediateB0, innerRow.b0);
      stressInside = Math.max(stressInside, innerRow.stress);
      const vcAtMaxB0 = Math.min(vcInside, (0.17 + 0.083 * 40 * d / intermediateB0) * base.sizeFactor * Math.sqrt(fc));
      const avMin = vMin * q(intermediateB0);
      const avRequired = Math.max(avMin, (stressInside / 0.75 - vcAtMaxB0) * q(intermediateB0));
      const insideRatio = stressInside / (0.75 * (vcAtMaxB0 + av / q(intermediateB0)));
      if (av < avRequired || stressInside > maxStress) break;
      const outside = railPerimeter(width / 2, length / 2, nx, ny, extent, d, demand);
      const outsideRatio = outside.stress / phiVcOutside;
      const cost = 2 * (nx + ny) * row;
      const withinClearance = outside.vertices.every((p) => Math.abs(p.x) <= width / 2 + clearX && Math.abs(p.y) <= length / 2 + clearY);
      if (!withinClearance || cost >= (best?.cost ?? Infinity)) break;
      if (outsideRatio > 1) continue;
      best = { nx, ny, rows: row, av, avMin, avRequired, insideRatio, outsideRatio, outside, cost, extent };
      break;
    }
  }
  if (!best) return { ...limits, status: 'no-layout' as const };
  return { ...limits, ...best, first, pitch, proposedPitchX: width / best.nx, proposedPitchY: length / best.ny,
    ratio: Math.max(base.stress / maxStress, best.insideRatio, best.outsideRatio, best.avMin / best.av), status: 'checked' as const };
}
