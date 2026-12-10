import type { Model, NodalLoad, NodeDef } from './types';

export const CFD_WIND_DIRECTIONS = ['+X', '−X', '+Y', '−Y'] as const;
export type CfdWindDirection = typeof CFD_WIND_DIRECTIONS[number];
export const CFD_WALLS = ['X−', 'X+', 'Y−', 'Y+'] as const;
export const CFD_FACES = [...CFD_WALLS, 'Roof'] as const;
type Wall = typeof CFD_WALLS[number];
type Face = typeof CFD_FACES[number];
export interface CfdWindInput { direction: CfdWindDirection; speed: number; density: number; resolution: 'preview' | 'standard' }
export interface CfdWindGeometry {
  minX: number; maxX: number; minY: number; maxY: number;
  floors: { story: string; z: number }[];
}
export interface CfdWindSummary {
  input: CfdWindInput;
  geometry: CfdWindGeometry;
  mesh: [number, number, number];
  bodyCells: [number, number, number];
  steps: number;
  sampled: number;
  dragChange: number;
  bands: { story: string; bottom: number; top: number; pressures: Record<Wall, number> }[];
  roofPressure: number;
  levels: { story: string; z: number; forces: Record<Face, number> }[];
}
export interface CfdWindField {
  width: number; height: number; relativeZ: number;
  speed: Float32Array; along: Float32Array; across: Float32Array;
  building: { x: number; y: number; w: number; h: number };
}

const tolerance = 1e-5;
const usedNodes = (model: Model) => {
  const used = new Set(model.members.flatMap((member) => [member.i, member.j]));
  return model.nodes.filter((node) => used.has(node.id));
};

export function cfdWindGeometry(model: Model): CfdWindGeometry | undefined {
  const nodes = usedNodes(model);
  if (!nodes.length) return;
  const stories = model.meta?.stories ?? [];
  const floors = stories.filter((story) => nodes.some((node) => Math.abs(story.z - node.z) < tolerance))
    .map((story) => ({ story: story.name, z: story.z })).sort((a, b) => a.z - b.z);
  if (floors.length < 2 || floors.some((floor, index) => index > 0 && floor.z - floors[index - 1].z < tolerance)) return;
  if (nodes.some((node) => node.z < floors[0].z - tolerance || node.z > floors[floors.length - 1].z + tolerance)) return;
  const aboveBase = nodes.filter((node) => node.z > floors[0].z + tolerance);
  const minX = Math.min(...aboveBase.map((node) => node.x)), maxX = Math.max(...aboveBase.map((node) => node.x));
  const minY = Math.min(...aboveBase.map((node) => node.y)), maxY = Math.max(...aboveBase.map((node) => node.y));
  if (![minX, maxX, minY, maxY].every(Number.isFinite) || maxX - minX < 0.5 || maxY - minY < 0.5) return;
  return { minX, maxX, minY, maxY, floors };
}

export function cfdWindCaseId(direction: CfdWindDirection): string {
  return `WCFD-${direction[1]}${direction[0] === '+' ? 'P' : 'N'}`;
}

export function sameCfdWindGeometry(a: CfdWindGeometry, b: CfdWindGeometry) {
  return (['minX', 'maxX', 'minY', 'maxY'] as const).every((key) => Math.abs(a[key] - b[key]) < tolerance)
    && a.floors.length === b.floors.length && a.floors.every((floor, index) =>
      floor.story === b.floors[index].story && Math.abs(floor.z - b.floors[index].z) < tolerance);
}

const faceForces = (): Record<Face, number> => ({ 'X−': 0, 'X+': 0, 'Y−': 0, 'Y+': 0, Roof: 0 });
const normal: Record<Face, [number, number, number]> = { 'X−': [1, 0, 0], 'X+': [-1, 0, 0], 'Y−': [0, 1, 0], 'Y+': [0, -1, 0], Roof: [0, 0, -1] };

export function cfdWindResultant(summary: CfdWindSummary) {
  return summary.levels.reduce(([fx, fy, fz], { forces }) => [
    fx + forces['X−'] - forces['X+'], fy + forces['Y−'] - forces['Y+'], fz - forces.Roof,
  ], [0, 0, 0]);
}

export function cfdWindLoads(model: Model, summary: CfdWindSummary): NodalLoad[] | undefined {
  const geometry = cfdWindGeometry(model);
  if (!geometry || !sameCfdWindGeometry(geometry, summary.geometry) || summary.levels.length !== geometry.floors.length) return;
  const nodes = usedNodes(model);
  const loads: NodalLoad[] = [];
  for (const [index, floor] of geometry.floors.entries()) {
    const level = summary.levels[index];
    if (Math.abs(level.z - floor.z) >= tolerance || !CFD_FACES.every((face) => Number.isFinite(level.forces[face]))) return;
    const joints = nodes.filter((node) => Math.abs(level.z - node.z) < tolerance);
    if (!joints.length) return;
    const vectors = new Map<string, NodalLoad['F']>();
    for (const face of CFD_FACES) {
      if (Math.abs(level.forces[face]) < 1e-10) continue;
      let receivers: NodeDef[] = joints;
      if (face !== 'Roof') {
        const axis = face[0] === 'X' ? 'x' : 'y';
        const side = face[1] === '+' ? Math.max : Math.min;
        const edge = side(...joints.map((node) => node[axis]));
        receivers = joints.filter((node) => Math.abs(node[axis] - edge) < tolerance);
      }
      const share = level.forces[face] / receivers.length;
      for (const node of receivers) {
        const values = vectors.get(node.id) ?? [0, 0, 0, 0, 0, 0];
        normal[face].forEach((component, axis) => { values[axis] += component * share; });
        vectors.set(node.id, values);
      }
    }
    for (const [node, F] of vectors) loads.push({ case: cfdWindCaseId(summary.input.direction), node, F });
  }
  return loads;
}

// D3Q19 lattice velocities, weights and opposite directions for BGK collision and bounce-back.
const directions = [
  [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 0, 1], [-1, 0, -1],
  [1, 0, -1], [-1, 0, 1], [0, 1, 1], [0, -1, -1], [0, 1, -1], [0, -1, 1],
] as const;
const Q = directions.length;
const [cx, cy, cz] = [0, 1, 2].map((axis) => Int8Array.from(directions, (direction) => direction[axis]));
const weight = Float64Array.from(directions, (_, q) => q === 0 ? 1 / 3 : q <= 6 ? 1 / 18 : 1 / 36);
const directionIndex = (x: number, y: number, z: number) => directions.findIndex((d) => d[0] === x && d[1] === y && d[2] === z);
const opposite = directions.map(([x, y, z]) => directionIndex(-x, -y, -z));
const uInlet = 0.065;
const omega = 1 / 0.61;

const localWalls: Record<CfdWindDirection, [Wall, Wall, Wall, Wall]> = {
  '+X': ['X−', 'X+', 'Y−', 'Y+'], '−X': ['X+', 'X−', 'Y+', 'Y−'],
  '+Y': ['Y−', 'Y+', 'X+', 'X−'], '−Y': ['Y+', 'Y−', 'X−', 'X+'],
};

/** Mean pressures on a rectangular, flat-roof envelope in a uniform inlet flow. */
export function simulateCfdWind(geometry: CfdWindGeometry, input: CfdWindInput, progress?: (fraction: number) => void): { summary: CfdWindSummary; field: CfdWindField } {
  if (!(input.speed > 0 && input.speed <= 100 && input.density >= 0.8 && input.density <= 1.6) || !CFD_WIND_DIRECTIONS.includes(input.direction)) {
    throw new Error('ตรวจความเร็วลม ความหนาแน่นอากาศ และทิศลม');
  }
  const floors = geometry.floors;
  if (floors.length < 2 || floors.some((floor, i) => !Number.isFinite(floor.z) || (i > 0 && floor.z - floors[i - 1].z < tolerance))) {
    throw new Error('CFD ต้องมีอย่างน้อยสองระดับและความสูงเรียงจากล่างขึ้นบน');
  }
  const [minX, maxX, minY, maxY] = [geometry.minX, geometry.maxX, geometry.minY, geometry.maxY];
  const lx = maxX - minX, ly = maxY - minY, ground = floors[0].z, height = floors[floors.length - 1].z - ground;
  const xFlow = input.direction[1] === 'X';
  const length = xFlow ? lx : ly, breadth = xFlow ? ly : lx;
  const shortest = Math.min(length, breadth, height);
  if (!(shortest > 0) || !Number.isFinite(length + breadth + height)) throw new Error('ตรวจขนาดกรอบอาคารสำหรับ CFD');

  const nominal = input.resolution === 'standard' ? 10 : 7;
  let spacing = Math.max(shortest / nominal, Math.max(length, breadth, height) / 27);
  const mesh = () => {
    const body = [length, breadth, height].map((size) => Math.round(size / spacing));
    const padding = [Math.max(8, body[0]), Math.max(16, body[0] * 2), Math.max(8, body[1]), Math.max(7, body[2])];
    const [up, down, side, top] = padding;
    return { body, domain: [up + body[0] + down, body[1] + side * 2, body[2] + top], up, side };
  };
  let layout = mesh();
  while (layout.domain.reduce((a, b) => a * b) > (input.resolution === 'standard' ? 66_000 : 38_000)) {
    spacing *= 1.12;
    layout = mesh();
  }
  const [bx, by, bz] = layout.body;
  if (Math.min(bx, by, bz) < 4) throw new Error('กรอบอาคารเพรียวเกินกว่าตาข่าย CFD ในโหมดนี้');
  const [nx, ny, nz] = layout.domain, x0 = layout.up, y0 = layout.side, x1 = x0 + bx, y1 = y0 + by;
  const count = nx * ny * nz;
  const cell = (x: number, y: number, z: number) => (z * ny + y) * nx + x;
  const solid = (x: number, y: number, z: number) => x >= x0 && x < x1 && y >= y0 && y < y1 && z < bz;
  const streams = new Int32Array(count * Q).fill(-1);
  const fluid: number[] = [];
  const inlet = new Float64Array(Q);
  for (let q = 0; q < Q; q++) inlet[q] = weight[q] * (1 + 3 * cx[q] * uInlet + 4.5 * (cx[q] * uInlet) ** 2 - 1.5 * uInlet ** 2);
  let state = new Float32Array(count * Q), next = new Float32Array(count * Q);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (solid(x, y, z)) continue;
    const base = cell(x, y, z) * Q;
    state.set(inlet, base);
    fluid.push(base);
    for (let q = 0; q < Q; q++) {
      const xx = x + cx[q], yy = y + cy[q], zz = z + cz[q];
      if (xx < 0 || xx >= nx) continue;
      if (zz < 0 || solid(xx, yy, zz)) {
        streams[base + q] = base + opposite[q];
      } else if (yy < 0 || yy >= ny || zz >= nz) {
        // Slip boundaries reflect only the velocity component normal to the boundary.
        const clipY = yy < 0 || yy >= ny, clipZ = zz >= nz;
        const reflected = directionIndex(cx[q], clipY ? -cy[q] : cy[q], clipZ ? -cz[q] : cz[q]);
        streams[base + q] = cell(xx, clipY ? y : yy, clipZ ? z : zz) * Q + reflected;
      } else streams[base + q] = cell(xx, yy, zz) * Q + q;
    }
  }

  const wallCells: number[][] = Array.from({ length: 4 * bz + 1 }, () => []);
  for (let z = 0; z < bz; z++) {
    for (let y = y0; y < y1; y++) {
      wallCells[z].push(cell(x0 - 1, y, z) * Q);
      wallCells[bz + z].push(cell(x1, y, z) * Q);
    }
    for (let x = x0; x < x1; x++) {
      wallCells[2 * bz + z].push(cell(x, y0 - 1, z) * Q);
      wallCells[3 * bz + z].push(cell(x, y1, z) * Q);
    }
  }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) wallCells[4 * bz].push(cell(x, y, bz) * Q);
  const wallSums = new Float64Array(wallCells.length);
  const referenceSums = new Float64Array(bz + 1);
  const steps = Math.ceil(1.75 * nx / uInlet);
  const meanStart = Math.ceil(steps * 0.67), meanMiddle = Math.floor((steps + meanStart) / 2);
  let sampleCount = 0, firstCount = 0, lastCount = 0, firstDrag = 0, lastDrag = 0;
  const densityAt = (base: number) => {
    let density = 0;
    for (let q = 0; q < Q; q++) density += state[base + q];
    return density;
  };
  for (let step = 0; step < steps; step++) {
    for (const base of fluid) {
      let density = 0, ux = 0, uy = 0, uz = 0;
      for (let q = 0; q < Q; q++) {
        const f = state[base + q];
        density += f; ux += f * cx[q]; uy += f * cy[q]; uz += f * cz[q];
      }
      ux /= density; uy /= density; uz /= density;
      const speedSq = ux * ux + uy * uy + uz * uz;
      if (!(density > 0.8 && density < 1.2 && speedSq < 0.09)) throw new Error('สนามไหล CFD ไม่เสถียรในตาข่ายนี้');
      const common = 1 - 1.5 * speedSq;
      for (let q = 0; q < Q; q++) {
        const target = streams[base + q];
        if (target < 0) continue;
        const dot = cx[q] * ux + cy[q] * uy + cz[q] * uz;
        const equilibrium = weight[q] * density * (common + 3 * dot + 4.5 * dot * dot);
        const f = state[base + q];
        next[target] = f + omega * (equilibrium - f);
      }
    }
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
      const outlet = cell(nx - 1, y, z) * Q;
      next.set(inlet, cell(0, y, z) * Q);
      for (let q = 0; q < Q; q++) next[outlet + q] = next[outlet - Q + q];
    }
    const previous = state; state = next; next = previous;
    if (step >= meanStart && step % 4 === 0) {
      let drag = 0;
      wallCells.forEach((positions, row) => {
        let sum = 0;
        for (const position of positions) sum += densityAt(position);
        wallSums[row] += sum;
        if (row < bz) drag += sum;
        else if (row < 2 * bz) drag -= sum;
      });
      // Use the outboard air on both sides at the same elevation as the static pressure reference.
      // A single inlet density would include the artificial common pressure rise in this finite domain.
      for (let z = 0; z <= bz; z++) for (let x = x0; x < x1; x++) {
        referenceSums[z] += densityAt(cell(x, 2, z) * Q) + densityAt(cell(x, ny - 3, z) * Q);
      }
      if (step < meanMiddle) { firstDrag += drag; firstCount++; }
      else { lastDrag += drag; lastCount++; }
      sampleCount++;
    }
    if (step % 25 === 0) progress?.(step / steps);
  }
  const toKpa = input.density * input.speed ** 2 / (3000 * uInlet ** 2);
  const rowPressure = wallCells.map((positions, i) => {
    const referenceZ = i === 4 * bz ? bz : i % bz;
    const reference = referenceSums[referenceZ] / (2 * bx * sampleCount);
    return (wallSums[i] / (positions.length * sampleCount) - reference) * toKpa;
  });
  const levels = floors.map((floor) => ({ ...floor, forces: faceForces() }));
  const walls = localWalls[input.direction];
  const bands = floors.slice(1).map((floor, i) => {
    const bottom = floors[i].z, top = floor.z;
    const pressures = { 'X−': 0, 'X+': 0, 'Y−': 0, 'Y+': 0 };
    for (let row = 0; row < bz; row++) {
      const low = Math.max(bottom, ground + height * row / bz), high = Math.min(top, ground + height * (row + 1) / bz);
      if (low >= high) continue;
      // Linear interpolation to the levels above and below preserves overturning about the base.
      const upperWeight = ((low + high) / 2 - bottom) / (top - bottom);
      walls.forEach((wall, side) => {
        const integrated = rowPressure[side * bz + row] * (high - low);
        const force = integrated * (side < 2 ? breadth : length);
        pressures[wall] += integrated / (top - bottom);
        levels[i].forces[wall] += force * (1 - upperWeight);
        levels[i + 1].forces[wall] += force * upperWeight;
      });
    }
    return { story: floor.story, bottom, top, pressures };
  });
  const roofPressure = rowPressure[4 * bz];
  levels[levels.length - 1].forces.Roof = roofPressure * lx * ly;
  const meanA = firstDrag / firstCount, meanB = lastDrag / lastCount;
  const dragChange = Math.abs(meanA - meanB) / Math.max(Math.abs((meanA + meanB) / 2), 1e-9);
  const summary: CfdWindSummary = { input, geometry, mesh: [nx, ny, nz], bodyCells: [bx, by, bz], steps, sampled: sampleCount, dragChange, bands, roofPressure, levels };

  const slice = Math.floor(bz / 2);
  const field: CfdWindField = { width: nx, height: ny, relativeZ: height * (slice + 0.5) / bz,
    speed: new Float32Array(nx * ny), along: new Float32Array(nx * ny), across: new Float32Array(nx * ny), building: { x: x0, y: y0, w: bx, h: by } };
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (solid(x, y, slice)) continue;
    const base = cell(x, y, slice) * Q;
    const density = densityAt(base);
    let ux = 0, uy = 0, uz = 0;
    for (let q = 0; q < Q; q++) {
      const f = state[base + q]; ux += f * cx[q]; uy += f * cy[q]; uz += f * cz[q];
    }
    const i = y * nx + x, factor = input.speed / (uInlet * density);
    field.along[i] = ux * factor; field.across[i] = uy * factor;
    field.speed[i] = Math.hypot(ux, uy, uz) * factor;
  }
  progress?.(1);
  return { summary, field };
}
