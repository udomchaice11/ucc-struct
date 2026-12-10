import type { Model, NodeDef, ShellDef, ShellWall } from './types';

const TOL = 1e-6;
const near = (x: number, y: number) => Math.abs(x - y) < TOL;
const between = (x: number, lo: number, hi: number) => x >= lo - TOL && x <= hi + TOL;

export function validShellWall(wall: ShellWall) {
  return (wall.axis === 'X' || wall.axis === 'Y') && [wall.at, wall.start, wall.end, wall.z0, wall.z1, wall.thickness, wall.size].every(Number.isFinite)
    && wall.end - wall.start >= 0.1 && wall.z1 - wall.z0 >= 0.1 && wall.thickness >= 0.05 && wall.size >= 0.15 && wall.size <= 10;
}

function alignedGrid(lines: number[], size: number) {
  const ordered = lines.sort((a, b) => a - b).filter((v, index, input) => !index || !near(v, input[index - 1]));
  const grid = ordered.slice(0, 1);
  for (let i = 1; i < ordered.length; i++) {
    const from = ordered[i - 1], to = ordered[i];
    const segments = Math.ceil((to - from) / size - 1e-10);
    if (grid.length + segments > 10001) return null;
    for (let j = 1; j < segments; j++) grid.push(from + (to - from) * j / segments);
    grid.push(to);
  }
  return grid;
}

function wallGrid(model: Model, wall: ShellWall, points: NodeDef[], elevations: number[]) {
  const axis = wall.axis === 'X' ? 'x' : 'y', off = axis === 'x' ? 'y' : 'x';
  const along = [wall.start, wall.end];
  for (const node of points) {
    if (!near(node[off], wall.at) || !between(node[axis], wall.start, wall.end) || !between(node.z, wall.z0, wall.z1)) continue;
    along.push(node[axis]);
  }
  for (const other of model.meta?.shellWalls ?? []) {
    if (wall.id === other.id) continue;
    if (other.axis !== wall.axis && between(other.at, wall.start, wall.end) && between(wall.at, other.start, other.end)) {
      along.push(other.at);
    } else if (other.axis === wall.axis && near(other.at, wall.at)) {
      for (const x of [other.start, other.end]) if (between(x, wall.start, wall.end)) along.push(x);
    }
  }
  const xs = alignedGrid(along, wall.size), zs = elevations.filter((z) => between(z, wall.z0, wall.z1));
  return xs ? { xs, zs, axis, off } as const : null;
}

function wallNodes(model: Model) {
  const key = (x: number, y: number, z: number) => [x, y, z].map((v) => Math.round(v / TOL)).join('/');
  const nodes = new Map(model.nodes.map((node) => [key(node.x, node.y, node.z), node.id]));
  const ids = new Set(model.nodes.map((node) => node.id));
  return (x: number, y: number, z: number) => {
    const location = key(x, y, z);
    const existing = nodes.get(location);
    if (existing) return existing;
    const stem = `WM@${location}`;
    let id = stem;
    for (let i = 1; ids.has(id); i++) id = `${stem}.${i}`;
    model.nodes.push({ id, x, y, z });
    nodes.set(location, id);
    ids.add(id);
    return id;
  };
}

export function meshShellWalls(
  model: Model,
  mode: 'seed' | 'elements',
  split?: (id: string, fractions: number[]) => string[],
  points: NodeDef[] = model.nodes,
): string[] {
  const walls = model.meta?.shellWalls ?? [];
  if (!walls.length) return [];
  const invalid = walls.filter((wall) => !validShellWall(wall) || !model.materials.some((material) => material.id === wall.material));
  if (invalid.length) return invalid.map((wall) => `ผนัง ${wall.id}: ตรวจระยะและวัสดุ Shell`);
  const elevations = alignedGrid([
    ...walls.flatMap((wall) => [wall.z0, wall.z1]),
    ...(model.meta?.stories ?? []).map((story) => story.z).filter((z) => walls.some((wall) => between(z, wall.z0, wall.z1))),
    ...points.filter((node) => walls.some((wall) => between(node.z, wall.z0, wall.z1) && (wall.axis === 'X'
      ? near(node.y, wall.at) && between(node.x, wall.start, wall.end)
      : near(node.x, wall.at) && between(node.y, wall.start, wall.end)))).map((node) => node.z),
  ], Math.min(...walls.map((wall) => wall.size)));
  if (!elevations) return ['ผนัง Shell: จำนวนช่วงตามแนวดิ่งเกินขอบเขต'];
  const errors: string[] = [];
  const at = wallNodes(model);
  const shellSet: ShellDef[] = [...(model.shells ?? [])];
  const shellIds = new Set(shellSet.map((shell) => shell.id));
  const baseLines = [...model.members];
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const fractions = new Map<string, Set<number>>();
  const fixedNodes = new Set<string>();
  let count = shellSet.length;
  for (const wall of walls) {
    const others = walls.filter((item) => item.id !== wall.id && item.axis === wall.axis && near(item.at, wall.at));
    if (others.some((item) => Math.max(item.start, wall.start) < Math.min(item.end, wall.end) - TOL
      && Math.max(item.z0, wall.z0) < Math.min(item.z1, wall.z1) - TOL)) { errors.push(`ผนัง ${wall.id}: พื้นที่ Shell ซ้อนกัน`); continue; }
    const grid = wallGrid(model, wall, points, elevations);
    if (!grid) { errors.push(`ผนัง ${wall.id}: ระยะ mesh เล็กเกินขอบเขต`); continue; }
    const { xs, zs, axis, off } = grid;
    count += (xs.length - 1) * (zs.length - 1);
    if (count > 30000) {
      errors.push(`ผนัง ${wall.id}: จำนวน element เกิน 30,000`);
      continue;
    }
    const idAt = (s: number, z: number) => wall.axis === 'X' ? at(s, wall.at, z) : at(wall.at, s, z);
    if (mode === 'seed') {
      for (const z of zs) for (const s of xs) idAt(s, z);
      continue;
    }
    for (let j = 1; j < zs.length; j++) for (let i = 1; i < xs.length; i++) {
      const stem = `${wall.id}@MITC4/${i}/${j}`;
      let id = stem;
      for (let n = 1; shellIds.has(id); n++) id = `${stem}.${n}`;
      shellIds.add(id);
      shellSet.push({ id, panel: wall.id,
        nodes: [idAt(xs[i - 1], zs[j - 1]), idAt(xs[i], zs[j - 1]), idAt(xs[i], zs[j]), idAt(xs[i - 1], zs[j])],
        material: wall.material, thickness: wall.thickness });
    }
    if (wall.fixedBase) for (const s of xs) fixedNodes.add(idAt(s, zs[0]));
    for (const member of baseLines) {
      const a = byId.get(member.i), b = byId.get(member.j);
      if (!a || !b || !near(a[off], wall.at) || !near(b[off], wall.at)) continue;
      const horizontal = near(a.z, b.z) && between(a.z, wall.z0, wall.z1);
      const vertical = near(a[axis], b[axis]) && between(a[axis], wall.start, wall.end);
      if (!horizontal && !vertical) continue;
      const u = horizontal ? a[axis] : a.z, v = horizontal ? b[axis] : b.z;
      const cuts = (horizontal ? xs : zs).map((x) => (x - u) / (v - u)).filter((f) => f > TOL && f < 1 - TOL);
      if (!cuts.length) continue;
      const merged = fractions.get(member.id) ?? new Set();
      cuts.forEach((f) => merged.add(f));
      fractions.set(member.id, merged);
    }
  }
  if (errors.length || mode === 'seed') return errors;
  if (fixedNodes.size) {
    model.supports = model.supports.filter((support) => !fixedNodes.has(support.node));
    for (const node of fixedNodes) model.supports.push({ node, fix: [true, true, true, true, true, true] });
  }
  for (const [id, cuts] of fractions) {
    const member = model.members.find((m) => m.id === id);
    if (!member || !split) continue;
    const pieces = split(id, [...cuts]);
    const start = model.members.findIndex((m) => m.id === pieces[0]);
    for (const piece of model.members.slice(start, start + pieces.length)) piece.meshParent = member.meshParent ?? member.id;
  }
  model.shells = shellSet;
  return errors;
}
