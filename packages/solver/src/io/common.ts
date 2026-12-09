import { memberEnds } from '../frame';
import { rectSection, sectionName } from '../generate';
import type { Combo, LoadCase, MemberDef, MemberLoad, Model, NodalLoad, NodeDef, Section, SupportDef } from '../types';

export interface ImportResult {
  model: Model;
  warnings: string[];
  /** What was read, for the import summary */
  summary: string;
}

const FORCE: Record<string, number> = { KN: 1, N: 0.001, KGF: 0.00980665, KG: 0.00980665, TONF: 9.80665, TON: 9.80665, TF: 9.80665, KIP: 4.448222, LB: 0.004448222, MN: 1000 };
const LENGTH: Record<string, number> = { M: 1, MM: 0.001, CM: 0.01, FT: 0.3048, IN: 0.0254, INCH: 0.0254 };

/** Factors to kN and m from unit names such as "Kgf", "mm". Unknown names fall back to kN / m. */
export function unitFactors(force: string, length: string): { f: number; l: number; known: boolean } {
  const F = FORCE[force.trim().toUpperCase()], L = LENGTH[length.trim().toUpperCase()];
  return { f: F ?? 1, l: L ?? 1, known: F !== undefined && L !== undefined };
}

export const num = (v: string | undefined, d = 0) => {
  if (v === undefined) return d;
  const x = parseFloat(v.replace(/,/g, ''));
  return Number.isFinite(x) ? x : d;
};

/** Collects nodes (merged by position), sections and members while reading a file. */
export class ModelBuilder {
  nodes: NodeDef[] = [];
  private byKey = new Map<string, string>();
  private ids = new Set<string>();
  members: MemberDef[] = [];
  sections: Section[] = [];
  supports: SupportDef[] = [];
  cases: LoadCase[] = [];
  nodalLoads: NodalLoad[] = [];
  memberLoads: MemberLoad[] = [];
  combos: Combo[] = [];
  groups: { name: string; members: string[] }[] = [];
  diaphragms: { id: string; nodes: string[] }[] = [];
  material = { id: 'C', name: "คอนกรีต f'c 24 MPa", E: 4700 * Math.sqrt(24) * 1000, G: (4700 * Math.sqrt(24) * 1000) / 2.4, gamma: 24, fc: 24, fy: 390, fys: 235 };
  stories: { name: string; z: number }[] | null = null;
  grids: { x: { label: string; x: number }[]; y: { label: string; y: number }[] } | null = null;
  warnings: string[] = [];
  constructor(public tol = 1e-4) {}

  key(x: number, y: number, z: number) {
    const r = (v: number) => Math.round(v / this.tol);
    return `${r(x)}|${r(y)}|${r(z)}`;
  }
  /** Returns the id of the node at (x, y, z), creating it with the preferred id when new. */
  node(x: number, y: number, z: number, prefer?: string): string {
    const k = this.key(x, y, z);
    const ex = this.byKey.get(k);
    if (ex) return ex;
    let id = prefer && !this.ids.has(prefer) ? prefer : `N${this.nodes.length + 1}`;
    while (this.ids.has(id)) id = `${id}'`;
    this.ids.add(id);
    this.byKey.set(k, id);
    this.nodes.push({ id, x, y, z });
    return id;
  }
  rect(b: number, h: number, name?: string, prefix = 'S'): string {
    const id = name ?? `R${Math.round(b * 1000)}x${Math.round(h * 1000)}`;
    if (!this.sections.some((s) => s.id === id)) this.sections.push(rectSection(id, name ?? sectionName(prefix, b, h), b, h));
    return id;
  }
  general(id: string, p: { A: number; I33: number; I22: number; J: number }) {
    if (!this.sections.some((s) => s.id === id)) this.sections.push({ id, name: id, ...p });
    return id;
  }
  member(m: Omit<MemberDef, 'material'> & { material?: string }) {
    let id = m.id;
    const used = new Set(this.members.map((x) => x.id));
    while (used.has(id)) id = `${id}'`;
    this.members.push({ ...m, id, material: m.material ?? this.material.id });
    return id;
  }
  support(node: string, fix: SupportDef['fix']) {
    if (!fix.some(Boolean)) return;
    const ex = this.supports.find((s) => s.node === node);
    if (ex) ex.fix = ex.fix.map((v, i) => v || fix[i]) as SupportDef['fix'];
    else this.supports.push({ node, fix });
  }
  addCase(c: LoadCase) {
    if (!this.cases.some((x) => x.id === c.id)) this.cases.push(c);
  }

  /** Splits members at nodes that lie on them, so crossing or touching lines become connected. */
  splitInterior(tol = 1e-3) {
    const pos = new Map(this.nodes.map((n) => [n.id, n]));
    const used = new Set(this.members.flatMap((m) => [m.i, m.j]));
    const cand = this.nodes.filter((n) => used.has(n.id));
    const out: MemberDef[] = [];
    let splits = 0;
    for (const m of this.members) {
      const a = pos.get(m.i)!, b = pos.get(m.j)!;
      const d = [b.x - a.x, b.y - a.y, b.z - a.z];
      const L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      const hits: { t: number; id: string }[] = [];
      for (const n of cand) {
        if (n.id === m.i || n.id === m.j) continue;
        const t = ((n.x - a.x) * d[0] + (n.y - a.y) * d[1] + (n.z - a.z) * d[2]) / L2;
        if (t <= 1e-6 || t >= 1 - 1e-6) continue;
        if (Math.hypot(a.x + t * d[0] - n.x, a.y + t * d[1] - n.y, a.z + t * d[2] - n.z) < tol) hits.push({ t, id: n.id });
      }
      if (!hits.length) { out.push(m); continue; }
      hits.sort((p, q) => p.t - q.t);
      const ids = [m.i, ...hits.map((h) => h.id), m.j];
      for (let k = 0; k < ids.length - 1; k++) out.push({ ...m, id: k === 0 ? m.id : `${m.id}.${k + 1}`, i: ids[k], j: ids[k + 1], releases: m.releases && { i: k === 0 ? m.releases.i : {}, j: k === ids.length - 2 ? m.releases.j : {} } });
      splits += hits.length;
    }
    this.members = out;
    if (splits) this.warnings.push(`แบ่งชิ้นส่วนที่จุดตัด ${splits} จุด เพื่อให้ต่อกัน`);
  }

  build(name: string, source: string): Model {
    const nodesUsed = new Set(this.members.flatMap((m) => [m.i, m.j]));
    const nodes = this.nodes.filter((n) => nodesUsed.has(n.id) || this.supports.some((s) => s.node === n.id));
    const posOf = new Map(nodes.map((n) => [n.id, n]));
    // member kind from geometry when the file does not say
    for (const m of this.members) {
      if (m.kind) continue;
      const a = posOf.get(m.i)!, b = posOf.get(m.j)!;
      const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      m.kind = L > 0 && Math.abs(b.z - a.z) / L > 0.98 ? 'column' : Math.abs(b.z - a.z) / Math.max(L, 1e-9) < 0.02 ? 'beam' : 'brace';
      if (m.kind === 'column' && a.z > b.z) [m.i, m.j] = [m.j, m.i];
    }
    if (!this.sections.length) this.rect(0.3, 0.6);
    if (!this.cases.length) this.addCase({ id: 'DL', name: 'น้ำหนักตัวเอง (DL)', kind: 'dead', selfWeight: 1 });
    const combos = this.combos.filter((c) => Object.keys(c.factors).every((k) => this.cases.some((x) => x.id === k)));
    if (combos.length < this.combos.length) this.warnings.push(`ข้าม ${this.combos.length - combos.length} load combination ที่อ้างถึง case ที่ไม่มี (เช่น combo ซ้อน combo)`);
    if (!combos.length) {
      const dead = this.cases.filter((c) => c.kind === 'dead' || c.kind === 'superdead').map((c) => c.id);
      const live = this.cases.filter((c) => c.kind === 'live').map((c) => c.id);
      const f = (ids: string[], v: number) => Object.fromEntries(ids.map((id) => [id, v]));
      if (dead.length) {
        combos.push({ id: 'U1', name: '1.4D', factors: f(dead, 1.4), kind: 'strength' });
        if (live.length) combos.push({ id: 'U2', name: '1.2D + 1.6L', factors: { ...f(dead, 1.2), ...f(live, 1.6) }, kind: 'strength' });
        combos.push({ id: 'S1', name: 'D + L (ใช้งาน)', factors: { ...f(dead, 1), ...f(live, 1) }, kind: 'service' });
        this.warnings.push('ไฟล์ไม่มี load combination จึงสร้าง 1.4D, 1.2D + 1.6L และ D + L ให้');
      }
    } else if (!combos.some((c) => c.kind === 'service')) {
      const dead = this.cases.filter((c) => c.kind === 'dead' || c.kind === 'superdead').map((c) => c.id);
      const live = this.cases.filter((c) => c.kind === 'live').map((c) => c.id);
      let id = 'S1';
      while (combos.some((c) => c.id === id)) id += "'";
      if (dead.length) combos.push({ id, name: 'D + L (ใช้งาน)', factors: Object.fromEntries([...dead, ...live].map((x) => [x, 1])), kind: 'service' });
    }
    const zs = [...new Set(nodes.map((n) => Math.round(n.z * 1000) / 1000))].sort((a, b) => a - b);
    const stories = this.stories ?? (zs.length <= 60 ? zs.map((z, k) => ({ name: k === 0 ? 'Base' : `Z${k}`, z })) : undefined);
    const model: Model = {
      version: 1, name, units: 'kN-m',
      nodes, members: this.members, materials: [this.material], sections: this.sections, supports: this.supports,
      cases: this.cases, nodalLoads: this.nodalLoads, memberLoads: this.memberLoads.filter((l) => this.members.some((m) => m.id === l.member)), combos,
      groups: this.groups.filter((g) => g.members.length),
      diaphragms: this.diaphragms.map((d) => ({ ...d, nodes: d.nodes.filter((n) => nodes.some((x) => x.id === n)) })).filter((d) => d.nodes.length > 1),
      analysis: { dim: '3D' },
      meta: { mode: 'building', stories, gridX: this.grids?.x, gridY: this.grids?.y, qa: 150, note: `นำเข้าจาก ${source}` },
    };
    return model;
  }
}

/** Plain-number ids for programs that need them, with the reverse lookup. */
export function numbering(model: Model) {
  const node = new Map(model.nodes.map((n, i) => [n.id, i + 1]));
  const member = new Map(model.members.map((m, i) => [m.id, i + 1]));
  return { node, member };
}

/** Service (unfactored) combinations are recognised by name: SERV…, …ใช้งาน, S1, S2 … */
export const isService = (name: string) => /serv|ใช้งาน/i.test(name) || /^S\d+$/i.test(name.trim());

export const caseKind = (k: string): LoadCase['kind'] => {
  const s = k.toLowerCase();
  if (s.includes('super')) return 'superdead';
  if (s.startsWith('dead') || s === 'd' || s === 'dl') return 'dead';
  if (s.includes('live') || s === 'l' || s === 'll' || s.includes('roof')) return 'live';
  if (s.includes('wind') || s === 'w') return 'wind';
  if (s.includes('quake') || s.includes('seis') || s === 'e') return 'seismic';
  return 'other';
};

/** Shape of a member's rectangular section (b, h in m), or null. */
export function rectOf(model: Model, sectionId: string): { b: number; h: number } | null {
  const s = model.sections.find((x) => x.id === sectionId);
  return s?.shape?.kind === 'rect' ? { b: s.shape.b, h: s.shape.h } : null;
}

export function endsOf(model: Model, m: MemberDef) {
  const a = model.nodes.find((n) => n.id === m.i)!, b = model.nodes.find((n) => n.id === m.j)!;
  return memberEnds(a, b, m.offset);
}

export const fmtN = (v: number, d = 9) => (Math.abs(v) < 1e-12 ? '0' : String(Math.round(v * 10 ** d) / 10 ** d));

/** CSI and midas programs read these files as ANSI text: keep names ASCII, with a fallback when nothing is left. */
export const ascii = (s: string, fallback: string) => s.replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim() || fallback;
export const matName = (m: { fc?: number }) => `C${Math.round(m.fc ?? 24)}`;
