import { memberAxes, memberEnds, type Vec3 } from './frame';
import { rectSection, sectionName, teeSection } from './generate';
import { applyPtFrameLoads } from './ptLoads';
import { validPtProfile } from './ptProfile';
import { applyMassSource } from './massSource';
import { pileGroupAxialSprings } from './foundationLoads';
import { canMeshSlab, meshSlabs } from './meshSlabs';
import { meshShellWalls, validShellWall } from './meshWalls';
import { panelEdgeLoads, slabLoadForCase } from './slabs';
import { cfdWindCaseId, cfdWindLoads, type CfdWindDirection, type CfdWindSummary } from './windCfd';
import type { Combo, DOF6, Fix6, FoundationAssignment, Group, LoadCase, MemberDef, MemberLoad, Model, NodeDef, PtSlabLayout, ShellWall, SlabPanel } from './types';

export type ReleaseDof = 'T' | 'M2' | 'M3';

/** Model edits applied on top of a generated model (stored with the project). */
export type Op =
  | { op: 'cfdWind'; direction: CfdWindDirection; value: CfdWindSummary | null }
  | { op: 'foundation'; node: string; value: FoundationAssignment | null }
  | { op: 'massSource'; factors: Record<string, number> | null }
  | { op: 'ptLayout'; slab: string; layout: PtSlabLayout }
  | { op: 'memberName'; member: string; name: string }
  | { op: 'loadCase'; value: LoadCase }
  | { op: 'loadCombo'; value: Combo }
  | { op: 'divide'; members: string[]; n: number }
  | { op: 'merge'; a: string; b: string }
  | { op: 'release'; members: string[]; end: 'i' | 'j' | 'both'; dofs: ReleaseDof[]; on: boolean }
  | { op: 'section'; members: string[]; b: number; h: number; flange?: { width: number; thickness: number } }
  | { op: 'sectionRef'; members: string[]; section: string }
  | { op: 'columnOnBeam'; member: string; at: number; b: number; h: number }
  | { op: 'upturn'; members: string[]; on: boolean }
  | { op: 'group'; name: string; members: string[] }
  | { op: 'delete'; members: string[] }
  /** Stair flight supported on the selected beams: its reaction is applied as a line load (SDL and LL). */
  | { op: 'stair'; members: string[]; span: number; t: number; riser: number; tread: number; finish: number; ll: number }
  /** Dropped beam: centreline lowered dz (m) below its nodes, joined by rigid links. dz = 0 removes it. */
  | { op: 'drop'; members: string[]; dz: number }
  /** Display colour; null clears it */
  | { op: 'color'; members: string[]; color: string | null }
  /** Members designed together with one layout (mark such as B1, C1). Empty list removes the group. */
  | { op: 'designGroup'; name: string; members: string[] }
  /** Draws a new beam or column between two points (m); ends snap to existing nodes or split the member they land on. */
  | { op: 'addMember'; kind: 'beam' | 'column'; p1: [number, number, number]; p2: [number, number, number]; size: [number, number] }
  /** Uniform line load on members, kN/m, global Z (negative = downwards) */
  | { op: 'lineLoad'; members: string[]; case: string; w: number }
  | { op: 'assignFrameLoad'; member: string; case: string; w: number }
  | { op: 'assignFrameLoads'; members: string[]; case: string; w: number }
  | { op: 'diaphragm'; id: string; nodes: string[]; on: boolean }
  | { op: 'assignSlabLoad'; slab: string; case: string; q: number }
  /** Joint restraints UX UY UZ RX RY RZ; null removes the support */
  | { op: 'support'; nodes: string[]; fix: Fix6 | null }
  | { op: 'jointSpring'; nodes: string[]; stiffness: DOF6 }
  /** Slab panel on level z; its weight, SDL and LL go to the edge beams (kN/m², thickness m) */
  | { op: 'slab'; id?: string; replaceId?: string; x0: number; y0: number; x1: number; y1: number; z: number; type: 'two-way' | 'one-way-x' | 'one-way-y' | 'post-tensioned'; t: number; sdl: number; ll: number; mesh?: SlabPanel['mesh'] }
  | { op: 'slabMesh'; ids: string[]; mesh: NonNullable<SlabPanel['mesh']> | null }
  | { op: 'shellWall'; id: string; wall: ShellWall | null }
  | { op: 'slabDelete'; ids: string[] }
  | { op: 'replicateStory'; members: string[]; from: number; to: number; loads: boolean; slabs: boolean };

/** Stair loads per plan area (kN/m²) and line load on each supporting beam (kN/m). */
export function stairLoads(o: { span: number; t: number; riser: number; tread: number; finish: number; ll: number }) {
  const cos = o.tread / Math.hypot(o.tread, o.riser);
  const dl = 24 * (o.t / cos + o.riser / 2) + o.finish;
  return { cos, dl, ll: o.ll, wD: (dl * o.span) / 2, wL: (o.ll * o.span) / 2 };
}

const TOL = 1e-6;

function clone(m: Model): Model {
  return {
    ...m,
    nodes: m.nodes.map((n) => ({ ...n })),
    members: m.members.map((x) => ({
      ...x,
      releases: x.releases ? { i: { ...x.releases.i }, j: { ...x.releases.j } } : undefined,
      offset: x.offset ? { i: x.offset.i && [...x.offset.i] as [number, number, number], j: x.offset.j && [...x.offset.j] as [number, number, number] } : undefined,
    })),
    sections: [...m.sections],
    memberLoads: m.memberLoads.map((l) => ({ ...l })),
    nodalLoads: [...m.nodalLoads],
    supports: [...m.supports],
    diaphragms: m.diaphragms?.map((d) => ({ ...d, nodes: [...d.nodes] })),
    groups: m.groups?.map((g) => ({ ...g, members: [...g.members] })),
    designGroups: m.designGroups?.map((g) => ({ ...g, members: [...g.members] })),
    cases: [...m.cases],
    combos: m.combos.map((c) => ({ ...c, factors: { ...c.factors } })),
    meta: m.meta ? { ...m.meta, slabs: m.meta.slabs?.map((p) => ({ ...p, continuous: [...p.continuous] })) } : undefined,
  };
}

/** Load cases slab loads go to; creates any that are missing and adds them to the combinations. */
function slabCases(m: Model, warnings: string[]): { dead: string; sdl: string; live: string } {
  const add = (c: LoadCase, strength: number) => {
    m.cases.push(c);
    for (const cb of m.combos) {
      const deadF = Object.entries(cb.factors).find(([k]) => m.cases.find((x) => x.id === k)?.kind === 'dead')?.[1];
      if (deadF === undefined) continue;
      cb.factors[c.id] = cb.kind === 'service' ? 1 : c.kind === 'live' ? (deadF > 1.3 && !cb.factors.LL ? 0 : strength) : deadF;
    }
    warnings.push(`เพิ่ม load case ${c.id} สำหรับน้ำหนักพื้น และใส่ในการรวมน้ำหนักแล้ว ควรตรวจตัวคูณ`);
  };
  let dead = m.cases.find((c) => c.kind === 'dead') ?? m.cases.find((c) => c.kind === 'superdead');
  if (!dead) { dead = { id: m.cases.some((c) => c.id === 'DL') ? 'DL-S' : 'DL', name: 'น้ำหนักพื้น (DL)', kind: 'dead' }; add(dead, 1.2); }
  const sdl = m.cases.find((c) => c.kind === 'superdead') ?? dead;
  let live = m.cases.find((c) => c.kind === 'live');
  if (!live) { live = { id: m.cases.some((c) => c.id === 'LL') ? 'LL-S' : 'LL', name: 'น้ำหนักจร (LL)', kind: 'live' }; add(live, 1.6); }
  return { dead: dead.id, sdl: sdl.id, live: live.id };
}

function nodeAt(m: Model, x: number, y: number, z: number): NodeDef | undefined {
  return m.nodes.find((n) => Math.abs(n.x - x) < TOL && Math.abs(n.y - y) < TOL && Math.abs(n.z - z) < TOL);
}

function ensureNode(m: Model, x: number, y: number, z: number, hint: string): NodeDef {
  const ex = nodeAt(m, x, y, z);
  if (ex) return ex;
  let id = hint, k = 1;
  const ids = new Set(m.nodes.map((n) => n.id));
  while (ids.has(id)) id = `${hint}.${k++}`;
  const n = { id, x, y, z };
  m.nodes.push(n);
  return n;
}

function uniqueMemberId(m: Model, base: string): string {
  const ids = new Set(m.members.map((x) => x.id));
  let id = base, k = 1;
  while (ids.has(id)) id = `${base}.${k++}`;
  return id;
}

/** Splits a member at relative positions (0 < f < 1). Returns the new member ids in order. */
export function splitMember(m: Model, memberId: string, fractions: number[]): string[] {
  const idx = m.members.findIndex((x) => x.id === memberId);
  if (idx < 0) return [];
  const mem = m.members[idx];
  const fs = [...new Set(fractions.filter((f) => f > 1e-6 && f < 1 - 1e-6))].sort((a, b) => a - b);
  if (!fs.length) return [memberId];
  const a = m.nodes.find((n) => n.id === mem.i)!, b = m.nodes.find((n) => n.id === mem.j)!;
  const cuts = [0, ...fs, 1];
  const pts = cuts.map((f, k) => (k === 0 ? a : k === cuts.length - 1 ? b : ensureNode(m, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f, `${mem.id}@${Math.round(f * 1000) / 10}`)));
  // new nodes inherit diaphragm membership when both ends belong to the same diaphragm
  for (const d of m.diaphragms ?? []) {
    if (d.nodes.includes(a.id) && d.nodes.includes(b.id)) for (const p of pts.slice(1, -1)) if (!d.nodes.includes(p.id)) d.nodes.push(p.id);
  }
  const pieces: MemberDef[] = [];
  const oi = mem.offset?.i ?? [0, 0, 0], oj = mem.offset?.j ?? [0, 0, 0];
  const offAt = (f: number): [number, number, number] => [oi[0] + (oj[0] - oi[0]) * f, oi[1] + (oj[1] - oi[1]) * f, oi[2] + (oj[2] - oi[2]) * f];
  for (let k = 0; k < cuts.length - 1; k++) {
    pieces.push({
      ...mem,
      id: k === 0 ? mem.id : uniqueMemberId(m, `${mem.id}.${k + 1}`),
      i: pts[k].id,
      j: pts[k + 1].id,
      releases: { i: k === 0 ? { ...mem.releases?.i } : {}, j: k === cuts.length - 2 ? { ...mem.releases?.j } : {} },
      offset: mem.offset ? { i: offAt(cuts[k]), j: offAt(cuts[k + 1]) } : undefined,
    });
  }
  m.members.splice(idx, 1, ...pieces);
  // redistribute member loads
  const keep: MemberLoad[] = [];
  for (const l of m.memberLoads) {
    if (l.member !== memberId) { keep.push(l); continue; }
    const la = l.a ?? 0, lb = l.b ?? 1, w1 = l.w, w2 = l.w2 ?? l.w;
    const at = (f: number) => (lb > la ? w1 + ((w2 - w1) * (f - la)) / (lb - la) : w1);
    for (let k = 0; k < cuts.length - 1; k++) {
      const f0 = cuts[k], f1 = cuts[k + 1];
      const s0 = Math.max(la, f0), s1 = Math.min(lb, f1);
      if (s1 - s0 < 1e-9) continue;
      keep.push({ ...l, member: pieces[k].id, a: (s0 - f0) / (f1 - f0), b: (s1 - f0) / (f1 - f0), w: at(s0), w2: at(s1) });
    }
  }
  m.memberLoads = keep;
  for (const g of [...(m.groups ?? []), ...(m.designGroups ?? [])]) {
    const p = g.members.indexOf(memberId);
    if (p >= 0) g.members.splice(p, 1, ...pieces.map((x) => x.id));
  }
  return pieces.map((x) => x.id);
}

/** Projection along the infinite line, provided the point is on that line. */
function alongLine(a: Vec3, b: Vec3, point: Vec3): number | undefined {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const lengthSquared = dx * dx + dy * dy + dz * dz;
  if (lengthSquared < TOL * TOL) return;
  const x = point[0] - a[0], y = point[1] - a[1], z = point[2] - a[2];
  const t = (x * dx + y * dy + z * dz) / lengthSquared;
  if (Math.hypot(x - t * dx, y - t * dy, z - t * dz) < TOL) return t;
}

const coords = (node: NodeDef): Vec3 => [node.x, node.y, node.z];

/** Reuse a joint and split every member whose interior it touches. */
function connectPoint(m: Model, x: number, y: number, z: number, hint: string): NodeDef {
  const nodes = new Map(m.nodes.map((node) => [node.id, node]));
  const n = ensureNode(m, x, y, z, hint);
  for (const member of [...m.members]) {
    const t = alongLine(coords(nodes.get(member.i)!), coords(nodes.get(member.j)!), [x, y, z]);
    if (t != null && t > TOL && t < 1 - TOL) splitMember(m, member.id, [t]);
  }
  return n;
}

function mergeMembers(m: Model, aId: string, bId: string): string | null {
  const A = m.members.find((x) => x.id === aId), B = m.members.find((x) => x.id === bId);
  if (!A || !B || A.section !== B.section || A.material !== B.material) return null;
  const shared = [A.i, A.j].find((n) => n === B.i || n === B.j);
  if (!shared) return null;
  if (m.members.some((x) => x !== A && x !== B && (x.i === shared || x.j === shared))) return null;
  if (m.supports.some((s) => s.node === shared) || m.nodalLoads.some((l) => l.node === shared)) return null;
  const P = (id: string) => m.nodes.find((n) => n.id === id)!;
  const start = A.i === shared ? A.j : A.i, end = B.i === shared ? B.j : B.i;
  const s = P(start), e = P(end), c = P(shared);
  const d1 = [c.x - s.x, c.y - s.y, c.z - s.z], d2 = [e.x - c.x, e.y - c.y, e.z - c.z];
  const cr = Math.hypot(d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]);
  if (cr > 1e-6 * Math.hypot(...d1) * Math.hypot(...d2)) return null;
  const La = Math.hypot(...d1), Lb = Math.hypot(...d2), L = La + Lb;
  const merged: MemberDef = { ...A, i: start, j: end, releases: { i: A.i === start ? { ...A.releases?.i } : { ...A.releases?.j }, j: B.j === end ? { ...B.releases?.j } : { ...B.releases?.i } } };
  const loads: MemberLoad[] = [];
  for (const l of m.memberLoads) {
    if (l.member !== aId && l.member !== bId) { loads.push(l); continue; }
    const isA = l.member === aId;
    const mem = isA ? A : B;
    const reversed = isA ? A.i !== start : B.i !== shared;
    let a = l.a ?? 0, b = l.b ?? 1, w1 = l.w, w2 = l.w2 ?? l.w;
    if (reversed) { [a, b] = [1 - b, 1 - a]; [w1, w2] = [w2, w1]; }
    const flip = reversed && (l.dir === 'L1' || l.dir === 'L3' || l.dir === 'T') ? -1 : 1;
    const off = isA ? 0 : La, len = isA ? La : Lb;
    void mem;
    loads.push({ ...l, member: aId, a: (off + a * len) / L, b: (off + b * len) / L, w: w1 * flip, w2: w2 * flip });
  }
  m.memberLoads = loads;
  m.members = m.members.filter((x) => x !== B).map((x) => (x === A ? merged : x));
  m.nodes = m.nodes.filter((n) => n.id !== shared);
  for (const d of m.diaphragms ?? []) d.nodes = d.nodes.filter((n) => n !== shared);
  for (const g of m.groups ?? []) g.members = g.members.filter((x) => x !== bId);
  return aId;
}

function ensureSection(m: Model, b: number, h: number, prefix: string): string {
  const id = `R${Math.round(b * 1000)}x${Math.round(h * 1000)}`;
  if (!m.sections.some((s) => s.id === id)) m.sections.push(rectSection(id, sectionName(prefix, b, h), b, h));
  return id;
}

/** Applies edits in order. Edits that point at members that no longer exist are skipped with a warning. */
type MemberPlacement = Extract<Op, { op: 'addMember' }>;

function insertMember(m: Model, o: MemberPlacement, warnings: string[], copy?: { member: MemberDef; loads: MemberLoad[] }): boolean {
  const [x1, y1, z1] = o.p1, [x2, y2, z2] = o.p2;
  if (Math.hypot(x2 - x1, y2 - y1, z2 - z1) < 0.01) { warnings.push('วาดชิ้นส่วน: จุดเริ่มและจุดปลายซ้ำกัน'); return false; }
  const lo = z1 <= z2 ? o.p1 : o.p2, hi = z1 <= z2 ? o.p2 : o.p1;
  const [pA, pB] = o.kind === 'column' ? [lo, hi] : [o.p1, o.p2];
  const existingNodes = new Map(m.nodes.map((node) => [node.id, node]));
  const overlap = m.members.find((member) => {
    const i = alongLine(pA, pB, coords(existingNodes.get(member.i)!));
    const j = alongLine(pA, pB, coords(existingNodes.get(member.j)!));
    return i != null && j != null && Math.min(1, Math.max(i, j)) - Math.max(0, Math.min(i, j)) > TOL;
  });
  if (overlap) { warnings.push(`วาดชิ้นส่วน: แนวซ้อนกับ ${overlap.id}`); return false; }
  const a = connectPoint(m, pA[0], pA[1], pA[2], `N${m.nodes.length + 1}`);
  const b = connectPoint(m, pB[0], pB[1], pB[2], `N${m.nodes.length + 1}`);
  if (m.members.some((q) => (q.i === a.id && q.j === b.id) || (q.i === b.id && q.j === a.id))) { warnings.push(`วาดชิ้นส่วน: มีชิ้นส่วนระหว่าง ${a.id} กับ ${b.id} แล้ว`); return false; }
  const sec = copy?.member.section ?? ensureSection(m, o.size[0], o.size[1], o.kind === 'column' ? 'C' : 'B');
  const mat = copy?.member.material ?? m.materials[0]?.id ?? 'C';
  const newId = uniqueMemberId(m, `${o.kind === 'column' ? 'C' : 'B'}-${a.id}~${b.id}`);
  m.members.push({ ...copy?.member, id: newId, name: undefined, i: a.id, j: b.id, section: sec, material: mat, kind: o.kind });
  if (copy) m.memberLoads.push(...copy.loads.map((load) => ({ ...load, member: newId })));
  if (o.kind === 'beam' && Math.abs(a.z - b.z) < TOL) {
    // a beam drawn across other beams on the same level is connected to them where they cross
    const cuts = [...new Set(m.members.flatMap((member) => [member.i, member.j]))].flatMap((id) => {
      const node = existingNodes.get(id);
      const t = node && alongLine(pA, pB, coords(node));
      return t != null && t > TOL && t < 1 - TOL ? [t] : [];
    });
    for (const q of [...m.members]) {
      if (q.id === newId || q.kind === 'column') continue;
      const c = m.nodes.find((n) => n.id === q.i)!, d = m.nodes.find((n) => n.id === q.j)!;
      if (Math.abs(c.z - a.z) > TOL || Math.abs(d.z - a.z) > TOL) continue;
      const r = [b.x - a.x, b.y - a.y], s2 = [d.x - c.x, d.y - c.y];
      const den = r[0] * s2[1] - r[1] * s2[0];
      if (Math.abs(den) < 1e-9) continue;
      const t = ((c.x - a.x) * s2[1] - (c.y - a.y) * s2[0]) / den;
      const u = ((c.x - a.x) * r[1] - (c.y - a.y) * r[0]) / den;
      if (t <= TOL || t >= 1 - TOL || u <= TOL || u >= 1 - TOL) continue;
      splitMember(m, q.id, [u]);
      cuts.push(t);
    }
    if (cuts.length) splitMember(m, newId, cuts);
  }
  const zBase = m.meta?.stories?.[0]?.z ?? Math.min(...m.nodes.map((n) => n.z));
  for (const n of [a, b]) {
    const free = !m.supports.some((s) => s.node === n.id);
    if (free && o.kind === 'column' && Math.abs(n.z - zBase) < TOL) m.supports.push({ node: n.id, fix: [true, true, true, true, true, true] });
  }
  return true;
}

function markSlabContinuity(panel: SlabPanel, slabs: SlabPanel[]) {
  const touch = (a: number, b: number, c: number, d: number) => Math.min(b, d) - Math.max(a, c) > 0.05;
  for (const p of slabs) {
    if (Math.abs(p.z - panel.z) > TOL) continue;
    if (Math.abs(p.x1 - panel.x0) < TOL && touch(p.y0, p.y1, panel.y0, panel.y1)) { panel.continuous[0] = true; p.continuous[1] = true; }
    if (Math.abs(p.x0 - panel.x1) < TOL && touch(p.y0, p.y1, panel.y0, panel.y1)) { panel.continuous[1] = true; p.continuous[0] = true; }
    if (Math.abs(p.y1 - panel.y0) < TOL && touch(p.x0, p.x1, panel.x0, panel.x1)) { panel.continuous[2] = true; p.continuous[3] = true; }
    if (Math.abs(p.y0 - panel.y1) < TOL && touch(p.x0, p.x1, panel.x0, panel.x1)) { panel.continuous[3] = true; p.continuous[2] = true; }
  }
}

function replicateStory(model: Model, op: Extract<Op, { op: 'replicateStory' }>, warnings: string[]): Model | undefined {
  const stories = model.meta?.stories ?? [];
  const from = stories.findIndex((story) => story.z === op.from);
  const to = stories.findIndex((story) => story.z === op.to);
  const fail = (message: string) => { warnings.push(message); return undefined; };
  if (from < 1 || to < 1 || from === to) return fail('เลือกชั้นต้นทางและปลายทางคนละชั้นเหนือฐาน');
  const members = new Set(op.members);
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const frames = model.members.filter((item) => members.has(item.id));
  const panels = op.slabs ? (model.meta?.slabs ?? []).filter((p) => p.z === op.from && p.type !== 'post-tensioned' && p.type !== 'cantilever') : [];
  if ((!frames.length && !panels.length) || frames.length !== members.size) return fail('เลือกสมาชิกหรือพื้นต้นทางก่อนทำซ้ำ');
  const draft = clone(model);
  for (const member of frames) {
    const a = nodes.get(member.i), b = nodes.get(member.j);
    if (!a || !b || (member.kind !== 'beam' && member.kind !== 'column')) return fail(`${member.id}: คัดลอกได้เฉพาะคานในแปลนและเสาของชั้น`);
    const point = (n: NodeDef): Vec3 | undefined => {
      if (Math.abs(n.z - op.from) < TOL) return [n.x, n.y, op.to];
      if (member.kind === 'column' && Math.abs(n.z - stories[from - 1].z) < TOL) return [n.x, n.y, stories[to - 1].z];
      return undefined;
    };
    if (Math.abs(Math.max(a.z, b.z) - op.from) > TOL) return fail(`${member.id}: อยู่นอกชั้นต้นทาง`);
    const p1 = point(a), p2 = point(b);
    if (!p1 || !p2 || (member.kind === 'column' && a.z > b.z)) return fail(`${member.id}: ตรวจตำแหน่งและทิศปลายสมาชิก`);
    const loads = op.loads ? model.memberLoads.filter((load) => load.member === member.id && !load.src) : [];
    if (!insertMember(draft, { op: 'addMember', p1, p2, kind: member.kind, size: [0, 0] }, warnings, { member, loads })) return undefined;
  }
  for (const source of panels) {
    const story = stories[to];
    if (draft.meta?.slabs?.some((p) => Math.abs(p.z - story.z) < TOL && p.x0 < source.x1 - TOL && p.x1 > source.x0 + TOL && p.y0 < source.y1 - TOL && p.y1 > source.y0 + TOL)) {
      return fail(`${source.id}: มีพื้นซ้อนในชั้น ${story.name}`);
    }
    let id = `${source.id}/${story.name}`;
    for (let i = 2; draft.meta?.slabs?.some((p) => p.id === id); i++) id = `${source.id}/${story.name}.${i}`;
    const thicknessLoad = source.dead - (source.sdl ?? 0);
    const panel: SlabPanel = {
      ...source, id, story: story.name, z: story.z, continuous: [false, false, false, false],
      extraLoads: op.loads ? source.extraLoads : undefined,
      dead: op.loads ? source.dead : thicknessLoad, sdl: op.loads ? source.sdl : 0, live: op.loads ? source.live : 0,
    };
    const type = panel.type === 'plank'
      ? (panel.x1 - panel.x0 <= panel.y1 - panel.y0 ? 'one-way-x' : 'one-way-y')
      : panel.type;
    const cases = panel.cases ?? slabCases(draft, warnings);
    panel.cases = cases;
    const baseline = { ...panel, extraLoads: undefined };
    for (const [kind, ids] of [['baseline', Object.values(cases)], ['extra', Object.keys(panel.extraLoads ?? {})]] as const) {
      for (const caseId of new Set(ids)) {
        const q = kind === 'baseline' ? slabLoadForCase(baseline, caseId) : panel.extraLoads![caseId];
        if (!q) continue;
        const { loads, missing } = panelEdgeLoads(draft, { ...panel, type }, q, caseId, id);
        if (missing.length) return fail(`${source.id}: ชั้น ${story.name} ขาดคานขอบ ${missing.join(', ')}`);
        draft.memberLoads.push(...loads.map((load) => kind === 'extra' ? { ...load, assignment: 'slab' as const } : load));
      }
    }
    const existing = draft.meta?.slabs ?? [];
    markSlabContinuity(panel, existing);
    draft.meta = { ...draft.meta, slabs: [...existing, panel] };
  }
  return draft;
}

export function applyOps(base: Model, ops: Op[]): { model: Model; warnings: string[] } {
  let m = clone(base);
  const warnings: string[] = [];
  const has = (id: string) => m.members.some((x) => x.id === id);
  for (const o of ops) {
    switch (o.op) {
      case 'foundation': {
        const value = o.value;
        if (value && (!m.supports.some((support) => support.node === o.node && (support.fix[2] || (support.spring?.[2] ?? 0) > 0)) || value.node !== o.node
          || !Number.isInteger(value.count) || value.count < 1 || value.count > 9
          || [value.diameter, value.spacing, value.thickness, value.pileLength].some((number) => !Number.isFinite(number) || number <= 0)
          || !Number.isFinite(value.pileAxialStiffness ?? 0) || (value.pileAxialStiffness ?? 0) < 0
          || (value.count > 1 && value.spacing < value.diameter))) {
          warnings.push(`ฐาน ${o.node}: ตรวจจุดรองรับ จำนวน ขนาด และระยะเข็ม`);
          break;
        }
        const foundations = (m.meta?.foundations ?? []).filter((cap) => cap.node !== o.node);
        if (value) foundations.push({ ...value });
        m.meta = { ...m.meta, foundations };
        break;
      }
      case 'massSource': break;
      case 'ptLayout': {
        const slab = m.meta?.slabs?.find((panel) => panel.id === o.slab && panel.type === 'post-tensioned');
        if (!slab) warnings.push(`ไม่พบแผง PT ${o.slab}`);
        else if ([o.layout.x, o.layout.y].some((axis) => axis.profile && !validPtProfile(axis.profile, slab.thickness))) {
          warnings.push(`แผง ${o.slab}: Profile ลวดอยู่นอกขอบพื้นหรือตำแหน่งไม่เรียงกัน`);
        } else slab.pt = o.layout;
        break;
      }
      case 'divide':
        for (const id of o.members) {
          if (!has(id)) { warnings.push(`แบ่ง: ไม่พบ ${id}`); continue; }
          splitMember(m, id, Array.from({ length: o.n - 1 }, (_, k) => (k + 1) / o.n));
        }
        break;
      case 'merge':
        if (!mergeMembers(m, o.a, o.b)) warnings.push(`รวม ${o.a} กับ ${o.b} ไม่ได้ (ต้องต่อกันเป็นเส้นตรง หน้าตัดเดียวกัน และไม่มีชิ้นส่วนอื่นที่จุดต่อ)`);
        break;
      case 'release':
        for (const id of o.members) {
          const mem = m.members.find((x) => x.id === id);
          if (!mem) { warnings.push(`ปลดแรง: ไม่พบ ${id}`); continue; }
          mem.releases = mem.releases ?? { i: {}, j: {} };
          for (const e of o.end === 'both' ? (['i', 'j'] as const) : [o.end]) {
            mem.releases[e] = { ...mem.releases[e] };
            for (const d of o.dofs) mem.releases[e]![d] = o.on;
          }
        }
        break;
      case 'sectionRef': {
        const selected = new Set(o.members);
        if (!m.sections.some((section) => section.id === o.section) || [...selected].some((id) => !has(id))) {
          warnings.push('ไม่พบหน้าตัดหรือสมาชิกที่เลือก');
          break;
        }
        for (const member of m.members) if (selected.has(member.id)) member.section = o.section;
        break;
      }
      case 'section': {
        let tee: ReturnType<typeof teeSection> | undefined;
        if (o.flange) {
          const { width, thickness } = o.flange;
          const id = `T:${o.b}/${o.h}/${width}/${thickness}`;
          try { tee = teeSection(id, `T ${o.b}×${o.h} · ปีก ${width}×${thickness} m`, o.b, o.h, width, thickness); }
          catch (error) { warnings.push((error as Error).message); break; }
          if (!m.sections.some((section) => section.id === id)) m.sections.push(tee);
        }
        for (const id of o.members) {
          const mem = m.members.find((x) => x.id === id);
          if (!mem) { warnings.push(`หน้าตัด: ไม่พบ ${id}`); continue; }
          mem.section = tee?.id ?? ensureSection(m, o.b, o.h, mem.kind === 'column' ? 'C' : 'B');
        }
        break;
      }
      case 'upturn':
        for (const id of o.members) { const mem = m.members.find((x) => x.id === id); if (mem) mem.upturn = o.on; }
        break;
      case 'memberName': {
        const member = m.members.find((item) => item.id === o.member);
        if (member) member.name = o.name.trim() || undefined;
        else warnings.push(`ไม่พบชิ้นส่วน ${o.member}`);
        break;
      }
      case 'loadCase': {
        if (m.meta?.cfdWind?.[o.value.id]) { warnings.push(`กรณี ${o.value.id} จัดการได้จากแผง CFD`); break; }
        m.cases = [...m.cases.filter((item) => item.id !== o.value.id), { ...o.value }];
        break;
      }
      case 'cfdWind': {
        const id = cfdWindCaseId(o.direction);
        const cfdWind = { ...m.meta?.cfdWind };
        if (o.value) {
          if (o.direction !== o.value.input.direction || (!cfdWind[id] && m.cases.some((item) => item.id === id))) {
            warnings.push(`เพิ่ม ${id} ไม่ได้ · รหัสซ้ำหรือทิศลมไม่ตรง`);
            break;
          }
          if (!cfdWind[id]) m.cases.push({ id, kind: 'wind', name: `แรงลม CFD · ${o.direction}` });
          cfdWind[id] = { summary: o.value };
        } else {
          if (!cfdWind[id]) break;
          delete cfdWind[id];
          m.cases = m.cases.filter((item) => item.id !== id);
          m.combos = m.combos.filter((item) => !Object.hasOwn(item.factors, id));
          m.nodalLoads = m.nodalLoads.filter((item) => item.case !== id);
        }
        m.meta = { ...m.meta, cfdWind };
        break;
      }
      case 'loadCombo': {
        if (Object.hasOwn(o.value.factors, 'PT') && !m.cases.some((item) => item.id === 'PT')
          && (m.meta?.slabs ?? []).some((panel) => panel.type === 'post-tensioned' && panel.pt?.applyFrameLoads)) {
          m.cases.push({ id: 'PT', name: 'แรงสมมูลจากลวด PT · โครงคาน–เสา', kind: 'other' });
        }
        if (Object.keys(o.value.factors).some((id) => !m.cases.some((loadCase) => loadCase.id === id))) {
          warnings.push(`ชุดโหลด ${o.value.id} อ้างถึงกรณีโหลดที่ไม่มี`);
          break;
        }
        m.combos = [...m.combos.filter((item) => item.id !== o.value.id), { ...o.value, factors: { ...o.value.factors } }];
        break;
      }
      case 'group': {
        m.groups = m.groups ?? [];
        const g = m.groups.find((x) => x.name === o.name);
        const list = o.members.filter(has);
        if (g) g.members = list; else m.groups.push({ name: o.name, members: list });
        break;
      }
      case 'stair': {
        const s = stairLoads(o);
        for (const id of o.members) {
          const mem = m.members.find((x) => x.id === id);
          if (!mem || mem.kind === 'column') { warnings.push(`บันได: ${id} ไม่ใช่คาน`); continue; }
          m.memberLoads.push({ case: 'SDL', member: id, dir: 'GZ', w: -s.wD }, { case: 'LL', member: id, dir: 'GZ', w: -s.wL });
        }
        break;
      }
      case 'drop':
        for (const id of o.members) {
          const mem = m.members.find((x) => x.id === id);
          if (!mem) { warnings.push(`ลดระดับ: ไม่พบ ${id}`); continue; }
          if (mem.kind === 'column') { warnings.push(`ลดระดับ: ${id} เป็นเสา`); continue; }
          mem.offset = o.dz ? { i: [0, 0, -o.dz], j: [0, 0, -o.dz] } : undefined;
        }
        break;
      case 'color':
        for (const id of o.members) { const mem = m.members.find((x) => x.id === id); if (mem) mem.color = o.color ?? undefined; }
        break;
      case 'designGroup': {
        m.designGroups = (m.designGroups ?? []).map((g) => ({ ...g, members: g.members.filter((x) => !o.members.includes(x)) }));
        const list = o.members.filter(has);
        const g = m.designGroups.find((x) => x.name === o.name);
        if (g) g.members = list; else if (list.length) m.designGroups.push({ name: o.name, members: list });
        m.designGroups = m.designGroups.filter((x) => x.members.length);
        break;
      }
      case 'addMember':
        insertMember(m, o, warnings);
        break;
      case 'replicateStory': {
        const out = replicateStory(m, o, warnings);
        if (out) m = out;
        break;
      }
      case 'support': {
        const ids = new Set(o.nodes.filter((id) => m.nodes.some((n) => n.id === id)));
        if (ids.size < o.nodes.length) warnings.push(`ไม่พบ node ${o.nodes.length - ids.size} จุด`);
        const prior = new Map(m.supports.map((support) => [support.node, support]));
        m.supports = m.supports.filter((sp) => !ids.has(sp.node));
        if (o.fix?.some(Boolean)) for (const node of ids) {
          const fix = [...o.fix] as Fix6;
          const spring = prior.get(node)?.spring?.map((k, q) => fix[q] ? 0 : k) as DOF6 | undefined;
          m.supports.push({ node, fix, ...(spring?.some((k) => k > 0) ? { spring } : {}) });
        }
        break;
      }
      case 'jointSpring': {
        const stiffness = o.stiffness;
        if (!Array.isArray(stiffness) || stiffness.length !== 6 || stiffness.some((k) => !Number.isFinite(k) || k < 0)) {
          warnings.push('กำหนดค่าความแข็งสปริง 6 ทิศเป็นตัวเลขตั้งแต่ศูนย์ขึ้นไป');
          break;
        }
        const connected = new Set([
          ...m.members.flatMap((member) => [member.i, member.j]),
          ...(m.shells ?? []).flatMap((shell) => shell.nodes),
        ]);
        const targets = new Set(o.nodes.filter((id) => connected.has(id)));
        if (targets.size < new Set(o.nodes).size) warnings.push('ข้ามจุดต่อที่ไม่เชื่อมกับชิ้นส่วน');
        const prior = new Map(m.supports.map((support) => [support.node, support]));
        m.supports = m.supports.filter((support) => !targets.has(support.node));
        const hasSpring = stiffness.some((k) => k > 0);
        for (const node of targets) {
          const fix = stiffness.map((k, q) => !k && (prior.get(node)?.fix[q] ?? false)) as Fix6;
          if (hasSpring || fix.some(Boolean)) {
            m.supports.push({ node, fix, ...(hasSpring ? { spring: [...stiffness] as DOF6 } : {}) });
          }
        }
        break;
      }
      case 'slab': {
        const cs = slabCases(m, warnings);
        const previous = m.meta?.slabs?.find((panel) => panel.id === o.replaceId);
        if (o.replaceId && (!previous || previous.type === 'cantilever')) {
          warnings.push(`ไม่พบแผงพื้นที่แก้ไขได้ ${o.replaceId}`);
          break;
        }
        const geometry = previous ?? o;
        const story = m.meta?.stories?.find((st) => Math.abs(st.z - geometry.z) < TOL)?.name ?? `Z${geometry.z.toFixed(2)}`;
        const slabs = (m.meta?.slabs ?? []).filter((panel) => panel.id !== previous?.id);
        const onLevel = slabs.filter((p) => Math.abs(p.z - geometry.z) < TOL).length;
        let id = previous?.id ?? o.id ?? `S-${story}-${onLevel + 1}`;
        for (let k = 2; slabs.some((p) => p.id === id); k++) id = `S-${story}-${onLevel + k}`;
        const x0 = Math.min(geometry.x0, geometry.x1), x1 = Math.max(geometry.x0, geometry.x1), y0 = Math.min(geometry.y0, geometry.y1), y1 = Math.max(geometry.y0, geometry.y1);
        if (x1 - x0 < 0.1 || y1 - y0 < 0.1) { warnings.push('พื้นเล็กเกินไป'); break; }
        if (o.type === 'post-tensioned' && previous?.pt && [previous.pt.x, previous.pt.y].some((axis) => axis.profile && !validPtProfile(axis.profile, o.t))) {
          warnings.push(`พื้น ${id}: ความหนาใหม่ไม่ครอบคลุม Profile ลวดเดิม กรุณาแก้ระดับลวดก่อน`);
          break;
        }
        const panel: SlabPanel = { id, story, x0, y0, x1, y1, z: geometry.z, type: o.type, thickness: o.t, dead: 24 * o.t + o.sdl, live: o.ll, sdl: o.sdl, cases: cs, extraLoads: previous?.extraLoads, pt: o.type === 'post-tensioned' ? previous?.pt : undefined, continuous: [false, false, false, false], mesh: o.mesh ?? previous?.mesh };
        if (panel.mesh && !canMeshSlab(panel, panel.mesh.size)) {
          warnings.push(`พื้น ${id}: Shell รองรับพื้นสองทาง พื้น PT และพื้นยื่น`);
          break;
        }
        if (previous) m.memberLoads = m.memberLoads.filter((load) => load.src !== previous.id);
        const missing = new Set<string>();
        for (const [q, c] of [[24 * o.t, cs.dead], [o.sdl, cs.sdl], [o.ll, cs.live]] as [number, string][]) {
          if (!(q > 0)) continue;
          const r = panelEdgeLoads(m, panel, q, c, id);
          m.memberLoads.push(...r.loads);
          r.missing.forEach((e) => missing.add(e));
        }
        for (const [caseId, q] of Object.entries(panel.extraLoads ?? {})) {
          const entry = panelEdgeLoads(m, panel, q, caseId, id);
          m.memberLoads.push(...entry.loads.map((load) => ({ ...load, assignment: 'slab' as const })));
          entry.missing.forEach((edge) => missing.add(edge));
        }
        if (missing.size && !panel.mesh) warnings.push(`พื้น ${id}: ขอบ ${[...missing].join(', ')} ไม่มีคานรองรับครบ น้ำหนักส่วนนั้นไม่ถูกถ่ายลงโครงสร้าง`);
        markSlabContinuity(panel, slabs);
        m.meta = { ...m.meta, slabs: [...slabs, panel] };
        break;
      }
      case 'slabMesh': {
        const ids = new Set(o.ids);
        const slabs = m.meta?.slabs ?? [];
        const targets = slabs.filter((panel) => ids.has(panel.id));
        if (targets.length !== ids.size || (o.mesh && targets.some((panel) => !canMeshSlab(panel, o.mesh!.size)))) {
          warnings.push('ตรวจชนิดพื้นและระยะ Shell mesh (0.15–10 m)');
          break;
        }
        m.meta = { ...m.meta, slabs: slabs.map((panel) => ids.has(panel.id) ? { ...panel, mesh: o.mesh ?? undefined } : panel) };
        break;
      }
      case 'shellWall': {
        if (o.wall && (!validShellWall(o.wall) || o.wall.id !== o.id || !m.materials.some((material) => material.id === o.wall!.material))) {
          warnings.push(`ผนัง ${o.id}: ตรวจระยะและวัสดุ Shell`);
          break;
        }
        const shellWalls = (m.meta?.shellWalls ?? []).filter((wall) => wall.id !== o.id);
        if (o.wall) shellWalls.push(o.wall);
        m.meta = { ...m.meta, shellWalls };
        break;
      }
      case 'slabDelete': {
        const ids = new Set(o.ids);
        m.meta = { ...m.meta, slabs: (m.meta?.slabs ?? []).filter((p) => !ids.has(p.id)) };
        m.memberLoads = m.memberLoads.filter((l) => !l.src || !ids.has(l.src));
        break;
      }
      case 'diaphragm': {
        const nodes = new Map(m.nodes.map((node) => [node.id, node]));
        const joints = new Set(o.nodes);
        const id = o.id.trim();
        const existing = m.diaphragms?.find((entry) => entry.id === id);
        if (!joints.size || o.nodes.some((node) => !nodes.has(node)) || (o.on && !id)) {
          warnings.push('ตรวจชื่อ diaphragm และจุดต่อที่เลือก');
          break;
        }
        const first = nodes.get(o.nodes[0])!;
        if (o.on && [...joints, ...(existing?.nodes ?? [])].some((node) => {
          const n = nodes.get(node);
          return !n || Math.abs(n.z - first.z) > TOL;
        })) {
          warnings.push('จุดต่อใน diaphragm ต้องอยู่ระดับเดียวกัน');
          break;
        }
        m.diaphragms = (m.diaphragms ?? [])
          .map((entry) => ({ ...entry, nodes: entry.nodes.filter((node) => !joints.has(node)) }))
          .filter((entry) => entry.nodes.length || (o.on && entry.id === id));
        if (o.on) {
          const target = m.diaphragms.find((entry) => entry.id === id);
          if (target) target.nodes.push(...joints);
          else m.diaphragms.push({ id, nodes: [...joints] });
        }
        break;
      }
      case 'assignFrameLoad':
      case 'assignFrameLoads': {
        const members = new Set(o.op === 'assignFrameLoad' ? [o.member] : o.members);
        if (!members.size || [...members].some((id) => !has(id)) || !m.cases.some((item) => item.id === o.case) || !Number.isFinite(o.w)) {
          warnings.push('ไม่พบคานหรือ Load Case หรือค่าโหลดไม่ถูกต้อง');
          break;
        }
        m.memberLoads = m.memberLoads.filter((load) => !(load.assignment === 'frame' && members.has(load.member) && load.case === o.case));
        if (o.w !== 0) for (const id of members) m.memberLoads.push({ member: id, case: o.case, dir: 'GZ', w: o.w, assignment: 'frame' });
        break;
      }
      case 'assignSlabLoad': {
        const panel = m.meta?.slabs?.find((item) => item.id === o.slab);
        if (!panel || panel.type === 'cantilever' || !m.cases.some((item) => item.id === o.case) || !Number.isFinite(o.q) || o.q < 0) {
          warnings.push('ไม่พบพื้นหรือ Load Case ที่รองรับ หรือค่าโหลดพื้นไม่ถูกต้อง');
          break;
        }
        const type = panel.type === 'plank'
          ? (panel.x1 - panel.x0 <= panel.y1 - panel.y0 ? 'one-way-x' : 'one-way-y')
          : panel.type;
        const { loads, missing } = panelEdgeLoads(m, { ...panel, type }, o.q, o.case, panel.id);
        if (o.q && missing.length && !panel.mesh) {
          warnings.push(`พื้น ${panel.id}: ขอบ ${missing.join(', ')} ไม่มีคานรับครบ จึงยังไม่ได้เปลี่ยนโหลด`);
          break;
        }
        m.memberLoads = m.memberLoads.filter((load) => !(load.assignment === 'slab' && load.src === panel.id && load.case === o.case));
        m.memberLoads.push(...loads.map((load) => ({ ...load, assignment: 'slab' as const })));
        const extraLoads = { ...panel.extraLoads };
        if (o.q) extraLoads[o.case] = o.q;
        else delete extraLoads[o.case];
        panel.extraLoads = extraLoads;
        break;
      }
      case 'lineLoad':
        if (!m.cases.some((c) => c.id === o.case)) { warnings.push(`น้ำหนักแผ่: ไม่มี load case ${o.case}`); break; }
        for (const id of o.members) {
          if (!has(id)) { warnings.push(`น้ำหนักแผ่: ไม่พบ ${id}`); continue; }
          m.memberLoads.push({ case: o.case, member: id, dir: 'GZ', w: o.w });
        }
        break;
      case 'delete': {
        const del = new Set(o.members);
        m.members = m.members.filter((x) => !del.has(x.id));
        m.memberLoads = m.memberLoads.filter((l) => !del.has(l.member));
        for (const g of [...(m.groups ?? []), ...(m.designGroups ?? [])]) g.members = g.members.filter((x) => !del.has(x));
        break;
      }
      case 'columnOnBeam': {
        const mem = m.members.find((x) => x.id === o.member);
        if (!mem || mem.kind === 'column') { warnings.push(`เสาบนคาน: ไม่พบคาน ${o.member}`); break; }
        const a = m.nodes.find((n) => n.id === mem.i)!, b = m.nodes.find((n) => n.id === mem.j)!;
        const x = a.x + (b.x - a.x) * o.at, y = a.y + (b.y - a.y) * o.at, z = a.z;
        splitMember(m, mem.id, [o.at]);
        const levels = (m.meta?.stories ?? []).map((s) => s.z).filter((zz) => zz > z + TOL).sort((p, q) => p - q);
        let below = nodeAt(m, x, y, z)!;
        const sec = ensureSection(m, o.b, o.h, 'C');
        for (const zz of levels) {
          let top = nodeAt(m, x, y, zz);
          if (!top) {
            const host = m.members.find((q) => {
              if (q.kind === 'column') return false;
              const p1 = m.nodes.find((n) => n.id === q.i)!, p2 = m.nodes.find((n) => n.id === q.j)!;
              if (Math.abs(p1.z - zz) > TOL || Math.abs(p2.z - zz) > TOL) return false;
              const L = Math.hypot(p2.x - p1.x, p2.y - p1.y);
              const t = ((x - p1.x) * (p2.x - p1.x) + (y - p1.y) * (p2.y - p1.y)) / (L * L);
              const dx = p1.x + t * (p2.x - p1.x) - x, dy = p1.y + t * (p2.y - p1.y) - y;
              return t > 1e-6 && t < 1 - 1e-6 && Math.hypot(dx, dy) < TOL;
            });
            if (host) {
              const p1 = m.nodes.find((n) => n.id === host.i)!, p2 = m.nodes.find((n) => n.id === host.j)!;
              const L = Math.hypot(p2.x - p1.x, p2.y - p1.y);
              splitMember(m, host.id, [Math.hypot(x - p1.x, y - p1.y) / L]);
              top = nodeAt(m, x, y, zz)!;
            } else top = ensureNode(m, x, y, zz, `${o.member}-top`);
          }
          m.members.push({ id: uniqueMemberId(m, `CB-${o.member}`), i: below.id, j: top.id, section: sec, material: mem.material, kind: 'column' });
          below = top;
        }
        break;
      }
    }
  }
  const hasSlabMesh = m.meta?.slabs?.some((panel) => panel.mesh), hasWallMesh = m.meta?.shellWalls?.length;
  if (hasSlabMesh || hasWallMesh) {
    const compileMesh = (seeds?: NodeDef[]) => {
      const candidate = clone(m);
      const split = (id: string, cuts: number[]) => splitMember(candidate, id, cuts);
      const errors = meshShellWalls(candidate, 'seed', undefined, seeds ?? m.nodes);
      if (!errors.length) errors.push(...meshSlabs(candidate, split));
      if (!errors.length) errors.push(...meshShellWalls(candidate, 'elements', split));
      return { candidate, errors };
    };
    let { candidate, errors } = compileMesh();
    if (!errors.length && hasSlabMesh && hasWallMesh) ({ candidate, errors } = compileMesh(candidate.nodes));
    if (errors.length) {
      m.meta = { ...m.meta, meshErrors: errors };
      warnings.push(...errors);
    } else {
      // Carry a whole-floor rigid diaphragm onto the generated Shell joints at that elevation.
      const originalJoints = new Map(m.nodes.map((node) => [node.id, node]));
      const originalConnected = new Set([...m.members.flatMap((item) => [item.i, item.j]), ...(m.shells ?? []).flatMap((item) => item.nodes)]);
      const shellJoints = new Set((candidate.shells ?? []).flatMap((item) => item.nodes));
      const assignedJoints = new Set((candidate.diaphragms ?? []).flatMap((entry) => entry.nodes));
      const planLevel = (z: number) => Math.round(z / TOL);
      const connectedOnLevel = new Map<number, string[]>();
      for (const id of originalConnected) {
        const joint = originalJoints.get(id);
        if (!joint) continue;
        const key = planLevel(joint.z);
        const ids = connectedOnLevel.get(key) ?? [];
        ids.push(id); connectedOnLevel.set(key, ids);
      }
      for (const diaphragm of candidate.diaphragms ?? []) {
        const source = originalJoints.get(diaphragm.nodes[0]);
        if (!source) continue;
        const key = planLevel(source.z), current = connectedOnLevel.get(key) ?? [];
        const assigned = new Set(diaphragm.nodes);
        if (current.length < 2 || current.some((id) => !assigned.has(id))) continue;
        for (const joint of candidate.nodes) {
          if (planLevel(joint.z) === key && shellJoints.has(joint.id) && !originalConnected.has(joint.id) && !assignedJoints.has(joint.id)) {
            assigned.add(joint.id);
            assignedJoints.add(joint.id);
          }
        }
        diaphragm.nodes = [...assigned];
      }
      m = candidate;
    }
  }
  const pileGroups = new Map((m.meta?.foundations ?? []).filter((cap) => (cap.pileAxialStiffness ?? 0) > 0).map((cap) => [cap.node, cap]));
  if (pileGroups.size) m.supports = m.supports.map((support) => {
    const cap = pileGroups.get(support.node);
    if (!cap) return support;
    const stiffness = pileGroupAxialSprings(cap);
    const fix = [...support.fix] as Fix6;
    const spring = [...(support.spring ?? [0, 0, 0, 0, 0, 0])] as DOF6;
    for (const dof of [2, 3, 4]) { fix[dof] = false; spring[dof] = stiffness[dof]; }
    return { ...support, fix, spring };
  });
  const source = [...ops].reverse().find((item) => item.op === 'massSource');
  if (source) {
    m.meta = { ...m.meta, massFactors: source.factors ?? undefined };
    if (source.factors && m.meta.lateral?.seismic) {
      const error = applyMassSource(m, source.factors);
      if (error) warnings.push(error);
    }
  }
  const cfdRecords = m.meta?.cfdWind;
  if (cfdRecords) {
    const cfdCases = new Set(Object.keys(cfdRecords));
    m.nodalLoads = m.nodalLoads.filter((load) => !cfdCases.has(load.case));
    const updated = Object.fromEntries(Object.entries(cfdRecords).map(([id, record]) => {
      const loads = cfdWindLoads(m, record.summary);
      if (loads) m.nodalLoads.push(...loads);
      else warnings.push(`${id}: กรอบอาคารหรือระดับชั้นเปลี่ยน · คำนวณ CFD ใหม่ก่อน Run`);
      return [id, { ...record, stale: !loads }];
    }));
    m.meta = { ...m.meta, cfdWind: updated };
  }
  const ptErrors = applyPtFrameLoads(m);
  if (m.meta) m.meta = { ...m.meta, ptErrors: ptErrors.length ? ptErrors : undefined };
  warnings.push(...ptErrors);
  return { model: m, warnings };
}

/** Automatic groups by type, direction, story and section. */
export function autoGroups(m: Model): Group[] {
  const nodes = new Map(m.nodes.map((n) => [n.id, n]));
  const out: Group[] = [];
  const add = (name: string, f: (x: MemberDef) => boolean) => {
    const members = m.members.filter(f).map((x) => x.id);
    if (members.length) out.push({ name, members });
  };
  const dir = (x: MemberDef) => {
    const a = nodes.get(x.i)!, b = nodes.get(x.j)!;
    return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'X' : 'Y';
  };
  add('เสาทั้งหมด', (x) => x.kind === 'column');
  add('คานทั้งหมด', (x) => x.kind === 'beam');
  add('คานแนว X', (x) => x.kind === 'beam' && dir(x) === 'X');
  add('คานแนว Y', (x) => x.kind === 'beam' && dir(x) === 'Y');
  add('เสาตั้งบนคาน', (x) => x.id.startsWith('CB-'));
  add('คานหงาย', (x) => !!x.upturn);
  add('ชิ้นส่วนที่ปลดแรง', (x) => !!x.releases && Object.values(x.releases).some((r) => r && Object.values(r).some(Boolean)));
  for (const s of m.meta?.stories?.slice(1) ?? []) add(`ชั้น ${s.name}`, (x) => Math.abs(Math.max(nodes.get(x.i)!.z, nodes.get(x.j)!.z) - s.z) < TOL);
  for (const sec of m.sections) add(`หน้าตัด ${sec.name}`, (x) => x.section === sec.id);
  return out;
}

/** One floor as a beam grid (XY analysis) supported vertically at column locations. */
export function floorModel(full: Model, z: number): Model {
  const nodes = new Map(full.nodes.map((n) => [n.id, n]));
  const onLevel = (id: string) => Math.abs(nodes.get(id)!.z - z) < TOL;
  const beams = full.members.filter((x) => x.kind !== 'column' && onLevel(x.i) && onLevel(x.j));
  const used = new Set(beams.flatMap((b) => [b.i, b.j]));
  const colNodes = new Set(full.members.filter((x) => x.kind === 'column').flatMap((c) => [c.i, c.j]).filter((id) => used.has(id)));
  const ids = new Set(beams.map((b) => b.id));
  const story = full.meta?.stories?.find((s) => Math.abs(s.z - z) < TOL)?.name ?? `z=${z}`;
  const cases = full.cases.filter((c) => c.kind !== 'wind' && c.kind !== 'seismic');
  const caseIds = new Set(cases.map((c) => c.id));
  const supports = new Map<string, Model['supports'][number]>();
  for (const node of colNodes) supports.set(node, { node, fix: [true, true, true, false, false, true] });
  for (const support of full.supports) if (used.has(support.node)) supports.set(support.node, support);
  return {
    ...full,
    name: `${full.name} · พื้นชั้น ${story}`,
    nodes: full.nodes.filter((n) => used.has(n.id)),
    members: beams,
    shells: undefined,
    shellLoads: undefined,
    supports: [...supports.values()],
    nodalLoads: full.nodalLoads.filter((load) => used.has(load.node) && caseIds.has(load.case)),
    memberLoads: full.memberLoads.filter((l) => ids.has(l.member) && caseIds.has(l.case)),
    diaphragms: [],
    cases,
    combos: full.combos.filter((c) => Object.keys(c.factors).every((k) => caseIds.has(k))),
    analysis: { dim: 'XY' },
    meta: { ...full.meta, cfdWind: undefined,
      meshErrors: full.meta?.slabs?.some((slab) => slab.mesh && Math.abs(slab.z - z) < TOL) ? ['พื้น Shell ใช้การวิเคราะห์โครง 3D'] : undefined,
      slabs: full.meta?.slabs?.filter((slab) => Math.abs(slab.z - z) < TOL), stories: full.meta?.stories?.filter((s) => Math.abs(s.z - z) < TOL) },
  };
}

export function memberLength(m: Model, id: string): number {
  const mem = m.members.find((x) => x.id === id)!;
  const a = m.nodes.find((n) => n.id === mem.i)!, b = m.nodes.find((n) => n.id === mem.j)!;
  const [pi, pj] = memberEnds(a, b, mem.offset);
  return memberAxes(pi, pj).L;
}
