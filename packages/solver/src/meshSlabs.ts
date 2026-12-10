import { slabLoadForCase } from './slabs';
import type { Bay } from './slabs';
import type { Model, NodeDef, ShellDef, SlabPanel } from './types';

const TOL = 1e-6;
const DEFAULT_CASES = { dead: 'DL', sdl: 'SDL', live: 'LL' };
const key = (x: number, y: number, z: number) => [x, y, z].map((v) => Math.round(v / TOL)).join('/');
const near = (a: number, b: number) => Math.abs(a - b) < TOL;
const within = (x: number, a: number, b: number) => x >= a - TOL && x <= b + TOL;
const inside = (x: number, y: number, p: SlabPanel) => within(x, p.x0, p.x1) && within(y, p.y0, p.y1);
const supportsShell = (panel: SlabPanel) => panel.type === 'two-way' || panel.type === 'post-tensioned' || panel.type === 'cantilever';

function thickenedRegions(panel: SlabPanel, headJoints: NodeDef[]): (Bay & { depth: number; group: 'drop' | 'capital' | 'band' })[] {
  const pt = panel.pt;
  if (!pt) return [];
  if (pt.system === 'flat-slab') return (['drop', 'capital'] as const).flatMap((group) => {
    const detail = pt[group];
    if (!detail || ![detail.x, detail.y, detail.depth].every((n) => n > 0 && Number.isFinite(n))) return [];
    return headJoints.filter((n) => near(n.z, panel.z) && inside(n.x, n.y, panel)).map((n) => ({
      x0: Math.max(panel.x0, n.x - detail.x / 2), x1: Math.min(panel.x1, n.x + detail.x / 2),
      y0: Math.max(panel.y0, n.y - detail.y / 2), y1: Math.min(panel.y1, n.y + detail.y / 2), depth: detail.depth, group,
    }));
  });
  const band = pt.bandBeam;
  if (pt.system !== 'band-beam' || !band || ![band.width, band.depth].every(Number.isFinite) || band.width <= 0 || band.depth <= panel.thickness) return [];
  const depth = band.depth - panel.thickness;
  const alongX = pt.x.layout === 'banded' || pt.y.layout !== 'banded';
  const cx = (panel.x0 + panel.x1) / 2, cy = (panel.y0 + panel.y1) / 2;
  return [alongX
    ? { x0: panel.x0, x1: panel.x1, y0: Math.max(panel.y0, cy - band.width / 2), y1: Math.min(panel.y1, cy + band.width / 2), depth, group: 'band' }
    : { x0: Math.max(panel.x0, cx - band.width / 2), x1: Math.min(panel.x1, cx + band.width / 2), y0: panel.y0, y1: panel.y1, depth, group: 'band' }];
}

function partition(values: Set<number>, maxSpacing: number) {
  const sorted = [...values].sort((a, b) => a - b).filter((v, i, a) => i === 0 || !near(a[i - 1], v));
  const cuts = sorted.length ? [sorted[0]] : [];
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i], n = Math.ceil((b - a) / maxSpacing - 1e-10);
    if (cuts.length + n > 30_001) return null;
    for (let k = 1; k < n; k++) cuts.push(a + (b - a) * k / n);
    cuts.push(b);
  }
  return cuts;
}

export function canMeshSlab(panel: SlabPanel, size: number) {
  return supportsShell(panel) && Number.isFinite(size) && size >= 0.15 && size <= 10;
}

/** Rectangular, conforming mesh. The callback splits the live frame and apportions its loads and releases. */
export function meshSlabs(model: Model, splitFrame: (id: string, fractions: number[]) => string[]): string[] {
  const panels = (model.meta?.slabs ?? []).filter((panel) => panel.mesh);
  if (!panels.length) return [];
  const errors: string[] = [];
  const mat = model.materials.find((m) => m.fc !== undefined);
  if (!mat) return ['เลือกวัสดุคอนกรีตสำหรับพื้น Shell'];
  const byLevel = new Map<number, SlabPanel[]>();
  for (const p of panels) {
    if (!canMeshSlab(p, p.mesh!.size)) { errors.push(`พื้น ${p.id}: ตรวจชนิดพื้นและระยะตาม Shell mesh`); continue; }
    if ((p.mesh!.winkler ?? 0) < 0 || !Number.isFinite(p.mesh!.winkler ?? 0)) { errors.push(`พื้น ${p.id}: ตรวจความแข็งดิน Winkler`); continue; }
    if (![p.x0, p.x1, p.y0, p.y1, p.z, p.thickness].every(Number.isFinite) || p.x1 <= p.x0 || p.y1 <= p.y0 || p.thickness <= 0) {
      errors.push(`พื้น ${p.id}: ตรวจพิกัดและความหนา`); continue;
    }
    const level = byLevel.get(p.z) ?? [];
    level.push(p);
    byLevel.set(p.z, level);
  }
  if (errors.length) return errors;
  const originalFrames = [...model.members];
  const originalNodes = new Map(model.nodes.map((node) => [node.id, node]));
  const columnNodes = new Set(originalFrames.filter((member) => member.kind === 'column').flatMap((m) => [m.i, m.j]));
  const headJoints = [...originalNodes.values()].filter((node) => columnNodes.has(node.id));
  const allCases = new Set(model.cases.map((item) => item.id));
  const shells = [...(model.shells ?? [])], loads = [...(model.shellLoads ?? [])];
  const shellsById = new Set(shells.map((s) => s.id));
  const nodes = new Map(model.nodes.map((node) => [key(node.x, node.y, node.z), node]));
  const nodeIds = new Set(model.nodes.map((node) => node.id));
  const nodeAt = (x: number, y: number, z: number) => {
    const location = key(x, y, z);
    let node = nodes.get(location);
    if (!node) {
      const stem = `SM@${location}`;
      let id = stem;
      for (let n = 1; nodeIds.has(id); n++) id = `${stem}.${n}`;
      node = { id, x, y, z };
      model.nodes.push(node);
      nodes.set(location, node);
      nodeIds.add(id);
    }
    return node.id;
  };
  const ranges = (a: number, b: number, x0: number, x1: number) => Math.max(Math.min(a, b), x0) < Math.min(Math.max(a, b), x1) - TOL;
  const coordinates = (joint: NodeDef, axis: 'x' | 'y') => joint[axis];

  for (const [z, level] of byLevel) {
    const xs = new Set<number>(), ys = new Set<number>();
    const size = Math.min(...level.map((p) => p.mesh!.size));
    for (const p of level) { xs.add(p.x0); xs.add(p.x1); ys.add(p.y0); ys.add(p.y1); }
    const regions = new Map(level.map((p) => [p.id, thickenedRegions(p, headJoints)]));
    for (const zones of regions.values()) for (const zone of zones) { xs.add(zone.x0); xs.add(zone.x1); ys.add(zone.y0); ys.add(zone.y1); }
    const frames = originalFrames.flatMap((member) => {
      if (member.kind === 'column') return [];
      const a = originalNodes.get(member.i), b = originalNodes.get(member.j);
      if (!a || !b || !near(a.z, z) || !near(b.z, z)) return [];
      const axis: 'x' | 'y' | undefined = near(a.y, b.y) && !near(a.x, b.x) ? 'x' : near(a.x, b.x) && !near(a.y, b.y) ? 'y' : undefined;
      if (!axis) {
        if (level.some((p) => ranges(a.x, b.x, p.x0, p.x1) && ranges(a.y, b.y, p.y0, p.y1))) errors.push(`ชั้นที่ z=${z}: คาน ${member.id} ตัดแผง Shell แนวทแยง`);
        return [];
      }
      const onSlab = level.some((p) => axis === 'x'
        ? within(a.y, p.y0, p.y1) && ranges(a.x, b.x, p.x0, p.x1)
        : within(a.x, p.x0, p.x1) && ranges(a.y, b.y, p.y0, p.y1));
      if (!onSlab) return [];
      for (const n of [a, b]) if (level.some((p) => inside(n.x, n.y, p))) { xs.add(n.x); ys.add(n.y); }
      const normal = axis === 'x' ? ys : xs;
      normal.add(axis === 'x' ? a.y : a.x);
      return [{ member, a, b, axis }] as const;
    });
    for (const node of originalNodes.values()) {
      if (!near(node.z, z) || !level.some((p) => inside(node.x, node.y, p))) continue;
      xs.add(node.x); ys.add(node.y);
      if (columnNodes.has(node.id) && level.some((p) => p.mesh?.refine && inside(node.x, node.y, p))) {
        for (const d of [-size / 3, size / 3]) {
          if (level.some((p) => inside(node.x + d, node.y, p))) xs.add(node.x + d);
          if (level.some((p) => inside(node.x, node.y + d, p))) ys.add(node.y + d);
        }
      }
    }
    if (errors.length) return errors;
    const gx = partition(xs, size), gy = partition(ys, size);
    if (!gx || !gy) return ['ระยะ Shell mesh สร้างกริดเกินขอบเขต · เพิ่มระยะ mesh'];
    const cells = level.map((p) => ({ p, x: gx.filter((v) => within(v, p.x0, p.x1)), y: gy.filter((v) => within(v, p.y0, p.y1)) }));
    const count = cells.reduce((sum, { x, y }) => sum + (x.length - 1) * (y.length - 1), 0);
    if (shells.length + count > 30_000) return ['Shell mesh ใหญ่เกิน 30,000 แผง · เพิ่มระยะ mesh'];
    for (const { p, x, y } of cells) {
      const cases = p.cases ?? DEFAULT_CASES;
      const caseIds = new Set([...Object.values(cases), ...Object.keys(p.extraLoads ?? {})]);
      for (const id of caseIds) if (!allCases.has(id) && slabLoadForCase(p, id) !== 0) errors.push(`พื้น ${p.id}: ไม่พบ Load Case ${id} สำหรับโหลด Shell`);
      if (errors.length) return errors;
      for (let j = 1; j < y.length; j++) for (let i = 1; i < x.length; i++) {
        const stem = `${p.id}@MITC4/${i}/${j}`;
        let id = stem;
        for (let k = 1; shellsById.has(id); k++) id = `${stem}.${k}`;
        const nodeIds: ShellDef['nodes'] = [nodeAt(x[i - 1], y[j - 1], z), nodeAt(x[i], y[j - 1], z), nodeAt(x[i], y[j], z), nodeAt(x[i - 1], y[j], z)];
        const cx = (x[i - 1] + x[i]) / 2, cy = (y[j - 1] + y[j]) / 2;
        const depths = { drop: 0, capital: 0, band: 0 };
        for (const zone of regions.get(p.id)!) if (within(cx, zone.x0, zone.x1) && within(cy, zone.y0, zone.y1)) depths[zone.group] = Math.max(depths[zone.group], zone.depth);
        const extra = depths.drop + depths.capital + depths.band;
        shells.push({ id, nodes: nodeIds, material: mat.id, thickness: p.thickness + extra, panel: p.id, selfWeight: false,
          ...(extra ? { midOffset: -extra / 2 } : {}), ...(p.mesh!.winkler ? { winkler: p.mesh!.winkler } : {}) });
        shellsById.add(id);
        for (const caseId of caseIds) {
          const q = slabLoadForCase(p, caseId) + (caseId === cases.dead ? extra * mat.gamma : 0);
          if (q) loads.push({ case: caseId, shell: id, pressure: -q, dir: 'GZ' });
        }
      }
    }
    for (const { member, a, b, axis } of frames) {
      const from = coordinates(a, axis), to = coordinates(b, axis);
      const fractions = (axis === 'x' ? gx : gy)
        .filter((pos) => axis === 'x' ? level.some((p) => inside(pos, a.y, p)) : level.some((p) => inside(a.x, pos, p)))
        .map((pos) => (pos - from) / (to - from)).filter((f) => f > TOL && f < 1 - TOL);
      if (!fractions.length) continue;
      const pieces = splitFrame(member.id, fractions);
      const start = model.members.findIndex((m) => m.id === pieces[0]);
      for (const part of model.members.slice(start, start + pieces.length)) part.meshParent = member.id;
    }
  }
  const ids = new Set(panels.map((panel) => panel.id));
  model.memberLoads = model.memberLoads.filter((load) => !load.src || !ids.has(load.src));
  model.shells = shells;
  model.shellLoads = loads;
  return errors;
}
