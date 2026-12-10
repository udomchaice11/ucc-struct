import { globalStiffness, localStiffness, memberAxes, memberEnds, mulT, offsetT, toGlobal, toLocal, transformK, type Vec3 } from './frame';
import { segEquivalent } from './loads';
import { SingularError } from './skyline';
import { createLinearSystem, type LinearSystem, type LinearSolver, type SparseKernel, type SparseOrdering } from './linearSystem';
import { prepareShell } from './shell';
import { frameWithGeometricStiffness } from './geometric';
import { ModalConvergenceError, solveModes } from './modal';
import { eccentricMassMaps } from './modalEccentricity';
import type { AnalysisResult, LoadResult, Material, MemberDef, Model, NodeDef, Section, Seg, ShellForces } from './types';

const DOF_NAMES = ['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ'];

export type AnalysisLocation = { node: string; dof?: string } | { member: string } | { diaphragm: string; dof?: string };

export class ModelError extends Error {
  constructor(message: string, readonly location?: AnalysisLocation) {
    super(message);
    this.name = 'ModelError';
  }
}

interface Elem {
  id: string;
  ni: number;
  nj: number;
  L: number;
  R: Float64Array;
  /** Local stiffness after condensing released DOFs */
  k: Float64Array;
  /** Full local stiffness (for recovering released rotations) */
  kFull: Float64Array;
  kg: Float64Array;
  dofs: Int32Array;
  rel: number[];
  kccInv: Float64Array | null;
  /** Rigid-link transformation (node → member end), null without offsets */
  T: Float64Array | null;
}

type ShellElem = ReturnType<typeof prepareShell> & { id: string; joints: number[]; dofs: Int32Array };

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function invertSmall(A: Float64Array, n: number): Float64Array | null {
  const M = new Float64Array(n * 2 * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) M[r * 2 * n + c] = A[r * n + c];
    M[r * 2 * n + n + r] = 1;
  }
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * 2 * n + c]) > Math.abs(M[p * 2 * n + c])) p = r;
    const piv = M[p * 2 * n + c];
    if (Math.abs(piv) < 1e-12 * Math.max(1, Math.abs(A[c * n + c]))) return null;
    if (p !== c) for (let k = 0; k < 2 * n; k++) [M[c * 2 * n + k], M[p * 2 * n + k]] = [M[p * 2 * n + k], M[c * 2 * n + k]];
    for (let k = 0; k < 2 * n; k++) M[c * 2 * n + k] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r * 2 * n + c];
      if (f) for (let k = 0; k < 2 * n; k++) M[r * 2 * n + k] -= f * M[c * 2 * n + k];
    }
  }
  const out = new Float64Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out[r * n + c] = M[r * 2 * n + n + c];
  return out;
}

function releasedDofs(m: MemberDef): number[] {
  const out: number[] = [];
  const r = m.releases;
  if (!r) return out;
  if (r.i?.T) out.push(3);
  if (r.i?.M2) out.push(4);
  if (r.i?.M3) out.push(5);
  if (r.j?.T) out.push(9);
  if (r.j?.M2) out.push(10);
  if (r.j?.M3) out.push(11);
  return out;
}

/** Static condensation: k* = k − k[:,c] Kcc⁻¹ k[c,:] */
function condense(k: Float64Array, rel: number[], id: string): { k: Float64Array; inv: Float64Array | null } {
  if (!rel.length) return { k, inv: null };
  const m = rel.length;
  const Kcc = new Float64Array(m * m);
  for (let p = 0; p < m; p++) for (let q = 0; q < m; q++) Kcc[p * m + q] = k[rel[p] * 12 + rel[q]];
  const inv = invertSmall(Kcc, m);
  if (!inv) throw new ModelError(`ชิ้นส่วน ${id}: การปลดแรงทำให้ไม่เสถียร (เช่น ปลด torsion ทั้งสองปลาย)`, { member: id });
  const out = new Float64Array(k);
  for (let a = 0; a < 12; a++) {
    for (let b = 0; b < 12; b++) {
      let s = 0;
      for (let p = 0; p < m; p++) {
        const kap = k[a * 12 + rel[p]];
        if (!kap) continue;
        for (let q = 0; q < m; q++) s += kap * inv[p * m + q] * k[rel[q] * 12 + b];
      }
      out[a * 12 + b] -= s;
    }
  }
  for (const c of rel) for (let b = 0; b < 12; b++) { out[c * 12 + b] = 0; out[b * 12 + c] = 0; }
  return { k: out, inv };
}

function prepareFrame(m: MemberDef, a: NodeDef, b: NodeDef, mat: Material, sec: Section) {
  const [pi, pj] = memberEnds(a, b, m.offset);
  let L: number, R: Float64Array;
  try { ({ L, R } = memberAxes(pi, pj, m.angle ?? 0)); }
  catch { throw new ModelError(`ชิ้นส่วน ${m.id}: ความยาวเป็นศูนย์`, { member: m.id }); }
  const kFull = localStiffness(mat.E, mat.G, sec.A, sec.I33, sec.I22, sec.J, L);
  const rel = releasedDofs(m);
  const { k, inv } = condense(kFull, rel, m.id);
  const oi = m.offset?.i && m.offset.i.some((v) => v !== 0) ? m.offset.i : null;
  const oj = m.offset?.j && m.offset.j.some((v) => v !== 0) ? m.offset.j : null;
  return { L, R, kFull, rel, k, kccInv: inv, T: oi || oj ? offsetT(oi, oj) : null };
}

/** Recover local frame end forces from an imposed global displacement field and zero member loads. */
export function elasticFrameEndRecovery(model: Model, memberId: string) {
  const member = model.members.find((m) => m.id === memberId);
  if (!member) throw new ModelError(`ไม่พบชิ้นส่วน ${memberId}`, { member: memberId });
  const ni = model.nodes.findIndex((node) => node.id === member.i);
  const nj = model.nodes.findIndex((node) => node.id === member.j);
  const mat = model.materials.find((material) => material.id === member.material);
  const sec = model.sections.find((section) => section.id === member.section);
  if (ni < 0 || nj < 0 || !mat || !sec) throw new ModelError(`ตรวจชิ้นส่วน ${memberId}`, { member: memberId });
  const { R, T, k } = prepareFrame(member, model.nodes[ni], model.nodes[nj], mat, sec);
  return (displacement: Float64Array) => {
    if (displacement.length !== model.nodes.length * 6) throw new ModelError('ขนาดผลการเคลื่อนตัวไม่ตรงกับโมเดล');
    const ug = new Float64Array(12);
    ug.set(displacement.subarray(6 * ni, 6 * ni + 6), 0);
    ug.set(displacement.subarray(6 * nj, 6 * nj + 6), 6);
    const ul = toLocal(R, T ? mulT(T, ug, false) : ug);
    return Float64Array.from({ length: 12 }, (_, row) => ul.reduce((sum, u, i) => sum + k[row * 12 + i] * u, 0));
  };
}

function condenseLoad(e: Elem, f: Float64Array): Float64Array {
  if (!e.rel.length || !e.kccInv) return f;
  const m = e.rel.length;
  const out = new Float64Array(f);
  for (let a = 0; a < 12; a++) {
    let s = 0;
    for (let p = 0; p < m; p++) {
      const kap = e.kFull[a * 12 + e.rel[p]];
      if (!kap) continue;
      for (let q = 0; q < m; q++) s += kap * e.kccInv[p * m + q] * f[e.rel[q]];
    }
    out[a] -= s;
  }
  for (const c of e.rel) out[c] = 0;
  return out;
}

/** Builds the local load segments of every member for one load case. */
export function caseSegments(model: Model, caseId: string, selfWeight: number, axes: Map<string, { L: number; R: Float64Array }>): Record<string, Seg[]> {
  const secs = new Map(model.sections.map((s) => [s.id, s]));
  const mats = new Map(model.materials.map((m) => [m.id, m]));
  const segs: Record<string, Seg[]> = {};
  for (const m of model.members) segs[m.id] = [];
  const toLocalVec = (R: Float64Array, g: Vec3): [number, number, number] => [
    R[0] * g[0] + R[1] * g[1] + R[2] * g[2],
    R[3] * g[0] + R[4] * g[1] + R[5] * g[2],
    R[6] * g[0] + R[7] * g[1] + R[8] * g[2],
  ];
  if (selfWeight) {
    for (const m of model.members) {
      const ax = axes.get(m.id)!;
      const w = selfWeight * mats.get(m.material)!.gamma * secs.get(m.section)!.A;
      const l = toLocalVec(ax.R, [0, 0, -w]);
      segs[m.id].push({ a: 0, b: ax.L, wa: [l[0], l[1], l[2], 0], wb: [l[0], l[1], l[2], 0] });
    }
  }
  for (const ld of model.memberLoads) {
    if (ld.case !== caseId) continue;
    const ax = axes.get(ld.member);
    if (!ax) throw new ModelError(`member load: ไม่พบชิ้นส่วน ${ld.member}`);
    const a = Math.max(0, Math.min(1, ld.a ?? 0)) * ax.L;
    const b = Math.max(0, Math.min(1, ld.b ?? 1)) * ax.L;
    if (b <= a) continue;
    const w1 = ld.w, w2 = ld.w2 ?? ld.w;
    const vec = (w: number): [number, number, number, number] => {
      switch (ld.dir) {
        case 'GX': { const l = toLocalVec(ax.R, [w, 0, 0]); return [l[0], l[1], l[2], 0]; }
        case 'GY': { const l = toLocalVec(ax.R, [0, w, 0]); return [l[0], l[1], l[2], 0]; }
        case 'GZ': { const l = toLocalVec(ax.R, [0, 0, w]); return [l[0], l[1], l[2], 0]; }
        case 'L1': return [w, 0, 0, 0];
        case 'L2': return [0, w, 0, 0];
        case 'L3': return [0, 0, w, 0];
        default: return [0, 0, 0, w];
      }
    };
    segs[ld.member].push({ a, b, wa: vec(w1), wb: vec(w2) });
  }
  return segs;
}

/** Reverse Cuthill–McKee ordering of an undirected graph with n vertices (all components). */
export function rcmOrder(n: number, edges: (add: (a: number, b: number) => void) => void): number[] {
  const deg = new Int32Array(n);
  edges((a, b) => { if (a !== b) { deg[a]++; deg[b]++; } });
  const ptr = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) ptr[i + 1] = ptr[i] + deg[i];
  const adj = new Int32Array(ptr[n]);
  const fill = ptr.slice(0, n);
  edges((a, b) => { if (a !== b) { adj[fill[a]++] = b; adj[fill[b]++] = a; } });
  const seen = new Uint8Array(n);
  const order: number[] = [];
  /** Breadth-first levels from s inside its component; returns the vertices of the last level. */
  const lastLevel = (s: number): number[] => {
    const mark = new Uint8Array(n);
    let cur = [s];
    mark[s] = 1;
    for (;;) {
      const next: number[] = [];
      for (const v of cur) for (let p = ptr[v]; p < ptr[v + 1]; p++) { const w = adj[p]; if (!mark[w] && !seen[w]) { mark[w] = 1; next.push(w); } }
      if (!next.length) return cur;
      cur = next;
    }
  };
  const byDeg = Array.from({ length: n }, (_, i) => i).sort((a, b) => deg[a] - deg[b]);
  for (const s0 of byDeg) {
    if (seen[s0]) continue;
    // pseudo-peripheral start: lowest degree vertex of the farthest level, twice
    let s = s0;
    for (let k = 0; k < 2; k++) {
      const far = lastLevel(s);
      let best = far[0];
      for (const v of far) if (deg[v] < deg[best]) best = v;
      if (best === s) break;
      s = best;
    }
    const start = order.length;
    order.push(s);
    seen[s] = 1;
    for (let h = start; h < order.length; h++) {
      const v = order[h];
      const nb: number[] = [];
      for (let p = ptr[v]; p < ptr[v + 1]; p++) { const w = adj[p]; if (!seen[w]) { seen[w] = 1; nb.push(w); } }
      nb.sort((a, b) => deg[a] - deg[b]);
      for (const w of nb) order.push(w);
    }
  }
  return order.reverse();
}

export interface ModalOptions {
  count: number;
  /** Solve four independent rigid-diaphragm inertia shifts for DPT §4.2.5. */
  accidentalTorsion?: boolean;
  factors?: Record<string, number>;
  masses?: Record<string, number>;
  /** Full gravity loads when only a subset of static cases is scheduled. */
  loads?: Pick<Model, 'cases' | 'nodalLoads' | 'memberLoads' | 'shellLoads'>;
}

export type SecondOrderOptions = { source: 'case' | 'combo'; id: string };

export interface AnalysisOptions {
  solver?: LinearSolver;
  sparseKernel?: SparseKernel;
  sparseOrder?: SparseOrdering;
  modal?: ModalOptions;
  secondOrder?: SecondOrderOptions;
}

export function analyze(model: Model, progress?: (message: string) => void, { solver = 'skyline', sparseKernel, sparseOrder, modal, secondOrder }: AnalysisOptions = {}): AnalysisResult {
  if (model.meta?.meshErrors?.length) throw new ModelError(model.meta.meshErrors.join('\n'));
  const staleCfdWind = Object.entries(model.meta?.cfdWind ?? {}).find(([, item]) => item.stale);
  if (staleCfdWind) throw new ModelError(`${staleCfdWind[0]}: คำนวณ CFD ใหม่ให้ตรงกับกรอบอาคารและระดับชั้นก่อน Run`);
  if (model.meta?.lateral?.seismicInputError) throw new ModelError(model.meta.lateral.seismicInputError);
  const t0 = now();
  const warnings: string[] = [];
  const nodeIndex = new Map<string, number>();
  model.nodes.forEach((n, i) => {
    if (nodeIndex.has(n.id)) throw new ModelError(`node id ซ้ำ: ${n.id}`);
    nodeIndex.set(n.id, i);
  });
  const mats = new Map(model.materials.map((m) => [m.id, m]));
  const secs = new Map(model.sections.map((s) => [s.id, s]));
  const nn = model.nodes.length;
  const ndof = nn * 6;
  const shellCount = model.shells?.length ?? 0;
  if (model.members.length + shellCount === 0) throw new ModelError('ยังไม่มีชิ้นส่วนในโมเดล');
  const dim = model.analysis?.dim ?? '3D';
  if (shellCount && dim !== '3D') throw new ModelError('แผง Shell ใช้การวิเคราะห์โครง 3D');
  const elementCount = shellCount ? `${model.members.length} เฟรม · ${shellCount} แผง Shell` : `${model.members.length} ชิ้นส่วน`;
  progress?.(`เตรียมแบบจำลอง ${dim} · ${nn} จุดต่อ · ${elementCount}`);

  const connected = new Uint8Array(nn);
  const axes = new Map<string, { L: number; R: Float64Array }>();
  const elems: Elem[] = model.members.map((m) => {
    const ni = nodeIndex.get(m.i);
    const nj = nodeIndex.get(m.j);
    if (ni === undefined || nj === undefined) throw new ModelError(`ชิ้นส่วน ${m.id}: ไม่พบ node`, { member: m.id });
    const mat = mats.get(m.material);
    const sec = secs.get(m.section);
    if (!mat) throw new ModelError(`ชิ้นส่วน ${m.id}: ไม่พบวัสดุ ${m.material}`, { member: m.id });
    if (!sec) throw new ModelError(`ชิ้นส่วน ${m.id}: ไม่พบหน้าตัด ${m.section}`, { member: m.id });
    const frame = prepareFrame(m, model.nodes[ni], model.nodes[nj], mat, sec);
    const { L, R, T, k } = frame;
    axes.set(m.id, { L, R });
    const kg = T ? transformK(globalStiffness(k, R), T) : globalStiffness(k, R);
    const dofs = new Int32Array(12);
    for (let q = 0; q < 6; q++) {
      dofs[q] = ni * 6 + q;
      dofs[6 + q] = nj * 6 + q;
    }
    connected[ni] = 1;
    connected[nj] = 1;
    return { id: m.id, ni, nj, ...frame, kg, dofs };
  });

  const shellIds = new Set<string>();
  const shells: ShellElem[] = (model.shells ?? []).map((shell) => {
    const location = shell.nodes?.[0] ? { node: shell.nodes[0] } : undefined;
    const joints = Array.isArray(shell.nodes) ? shell.nodes.map((id) => nodeIndex.get(id)) : [];
    const material = mats.get(shell.material);
    if (shellIds.has(shell.id)) throw new ModelError(`Shell ${shell.id}: รหัสซ้ำ`, location);
    if (joints.length !== 4 || new Set(joints).size !== 4 || joints.some((i) => i === undefined)) {
      throw new ModelError(`Shell ${shell.id}: ต้องมีจุดต่อ 4 จุดตามแนวขอบ`, location);
    }
    if (!material) throw new ModelError(`Shell ${shell.id}: ไม่พบวัสดุ ${shell.material}`, location);
    const ids = joints as number[];
    try {
      const nodes = ids.map((i) => model.nodes[i]) as [NodeDef, NodeDef, NodeDef, NodeDef];
      const element = prepareShell(nodes, shell.selfWeight === false ? { ...material, gamma: 0 } : material, shell.thickness, shell.midOffset, shell.winkler);
      for (const i of ids) connected[i] = 1;
      shellIds.add(shell.id);
      return { id: shell.id, joints: ids, dofs: Int32Array.from({ length: 24 }, (_, i) => 6 * ids[Math.floor(i / 6)] + i % 6), ...element };
    } catch (error) {
      throw new ModelError(`Shell ${shell.id}: ${error instanceof Error ? error.message : String(error)}`, location);
    }
  });
  const loadsByCase = new Map<string, Map<string, Vec3>>();
  const caseIds = new Set(model.cases.map((c) => c.id));
  const shellsById = new Map(shells.map((shell) => [shell.id, shell]));
  for (const load of model.shellLoads ?? []) {
    const shell = shellsById.get(load.shell);
    if (!shell || !caseIds.has(load.case) || !Number.isFinite(load.pressure) || (load.dir !== undefined && load.dir !== 'normal' && load.dir !== 'GZ')) {
      throw new ModelError(`โหลด Shell ${load.shell} · ${load.case}: ตรวจแผง ทิศทาง และกรณีโหลด`);
    }
    const byPanel = loadsByCase.get(load.case) ?? new Map<string, Vec3>();
    if (!loadsByCase.has(load.case)) loadsByCase.set(load.case, byPanel);
    const q = byPanel.get(shell.id) ?? [0, 0, 0];
    const direction = load.dir === 'GZ' ? [0, 0, 1] : shell.normal;
    for (let k = 0; k < 3; k++) q[k] += load.pressure * direction[k];
    byPanel.set(shell.id, q);
  }

  // Restraints (supports, analysis dimension, unconnected nodes)
  const restrained = new Uint8Array(ndof);
  const springs = new Map<number, number>();
  for (const s of model.supports) {
    const n = nodeIndex.get(s.node);
    if (n === undefined) throw new ModelError(`จุดรองรับ: ไม่พบ node ${s.node}`, { node: s.node });
    s.fix.forEach((f, q) => { if (f) restrained[n * 6 + q] = 1; });
    if (!s.spring) continue;
    if (!Array.isArray(s.spring) || s.spring.length !== 6 || s.spring.some((k) => !Number.isFinite(k) || k < 0)) {
      throw new ModelError(`สปริง ${s.node}: กำหนดค่าความแข็งทั้ง 6 ทิศเป็นตัวเลขตั้งแต่ศูนย์ขึ้นไป`, { node: s.node });
    }
    if (!connected[n] && s.spring.some((k) => k > 0)) {
      throw new ModelError(`สปริง ${s.node}: จุดต่อไม่เชื่อมกับชิ้นส่วน`, { node: s.node });
    }
    s.spring.forEach((k, q) => {
      if (k > 0) {
        const d = 6 * n + q;
        springs.set(d, (springs.get(d) ?? 0) + k);
      }
    });
  }
  const planeFix = dim === 'XZ' ? [1, 3, 5] : dim === 'XY' ? [0, 1, 5] : [];
  for (let n = 0; n < nn; n++) {
    for (const q of planeFix) restrained[n * 6 + q] = 1;
    if (!connected[n]) for (let q = 0; q < 6; q++) restrained[n * 6 + q] = 1;
  }

  // Rigid diaphragms: the in-plane DOFs (UX, UY, RZ) of their nodes follow a master at the centroid
  const diaOf = new Int32Array(nn).fill(-1);
  const dias: { id: string; x: number; y: number; ids: number[] }[] = [];
  for (const d of model.diaphragms ?? []) {
    const ids = d.nodes.map((id) => nodeIndex.get(id)).filter((v): v is number => v !== undefined && connected[v] === 1 && diaOf[v] < 0);
    if (ids.length < 2) continue;
    const x = ids.reduce((s, i) => s + model.nodes[i].x, 0) / ids.length;
    const y = ids.reduce((s, i) => s + model.nodes[i].y, 0) / ids.length;
    for (const i of ids) diaOf[i] = dias.length;
    dias.push({ id: d.id, x, y, ids });
  }

  // Equation order: reverse Cuthill–McKee over nodes and diaphragm masters keeps the skyline profile small
  const order = rcmOrder(nn + dias.length, (add) => {
    for (const e of elems) add(e.ni, e.nj);
    for (const { joints } of shells) for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) add(joints[i], joints[j]);
    dias.forEach((d, k) => { for (const i of d.ids) add(i, nn + k); });
  });
  const isDiaDof = (n: number, q: number) => diaOf[n] >= 0 && (q === 0 || q === 1 || q === 5) && !restrained[n * 6 + q];
  const eqOf = new Int32Array(ndof).fill(-1);
  const masterEq: [number, number, number][] = dias.map(() => [0, 0, 0]);
  let neq = 0;
  for (const u of order) {
    if (u >= nn) { masterEq[u - nn] = [neq++, neq++, neq++]; continue; }
    for (let q = 0; q < 6; q++) if (!restrained[u * 6 + q] && !isDiaDof(u, q)) eqOf[u * 6 + q] = neq++;
  }
  const map: { eq: number; c: number }[][] = Array.from({ length: ndof }, (_, d) => (eqOf[d] >= 0 ? [{ eq: eqOf[d], c: 1 }] : []));
  const diaInfo = dias.map((d, k) => ({ id: d.id, x: d.x, y: d.y, eq: masterEq[k] }));
  dias.forEach((di, k) => {
    const eq = masterEq[k];
    for (const i of di.ids) {
      const { x, y } = model.nodes[i];
      const b = i * 6;
      if (isDiaDof(i, 0)) map[b] = [{ eq: eq[0], c: 1 }, { eq: eq[2], c: -(y - di.y) }];
      if (isDiaDof(i, 1)) map[b + 1] = [{ eq: eq[1], c: 1 }, { eq: eq[2], c: x - di.x }];
      if (isDiaDof(i, 5)) map[b + 5] = [{ eq: eq[2], c: 1 }];
    }
  });

  const skylineProfile = () => {
    const top = new Int32Array(neq);
    for (let j = 0; j < neq; j++) top[j] = j;
    const updateProfile = (dofs: Int32Array) => {
      let mn = Infinity;
      for (const d of dofs) for (const t of map[d]) mn = Math.min(mn, t.eq);
      for (const d of dofs) for (const t of map[d]) if (mn < top[t.eq]) top[t.eq] = mn;
    };
    for (const e of elems) updateProfile(e.dofs);
    for (const e of shells) updateProfile(e.dofs);
    for (const di of diaInfo) {
      const mn = Math.min(...di.eq);
      for (const q of di.eq) top[q] = Math.min(top[q], mn);
    }
    return top;
  };
  const assemble = (K: LinearSystem, dofs: Int32Array, stiffness: Float64Array) => {
    const size = dofs.length;
    for (let a = 0; a < size; a++) {
      const ma = map[dofs[a]];
      if (!ma.length) continue;
      for (let b = 0; b < size; b++) {
        const kab = stiffness[a * size + b];
        if (!kab) continue;
        for (const p of map[dofs[b]]) for (const q of ma) if (q.eq <= p.eq) K.add(q.eq, p.eq, q.c * p.c * kab);
      }
    }
  };
  const assembleSystem = (frames: Elem[], inactive?: ReadonlySet<number>) => {
    const K = createLinearSystem(solver, neq, skylineProfile, sparseKernel, sparseOrder);
    for (const e of frames) assemble(K, e.dofs, e.kg);
    for (const e of shells) assemble(K, e.dofs, e.stiffness);
    // Ground stiffness follows the constrained joint degrees of freedom.
    for (const [d, stiffness] of springs) for (const i of map[d]) for (const j of map[d]) {
      if (i.eq <= j.eq) K.add(i.eq, j.eq, i.c * j.c * stiffness);
    }
    let kmax = 0;
    for (let j = 0; j < neq; j++) kmax = Math.max(kmax, Math.abs(K.get(j, j)));
    const zeroEq = new Set<number>();
    for (let j = 0; j < neq; j++) {
      // Reuse the elastic inactive DOFs during P-Delta. A newly vanishing pivot indicates instability.
      if (inactive ? inactive.has(j) : Math.abs(K.get(j, j)) <= kmax * 1e-14) {
        K.add(j, j, kmax || 1);
        zeroEq.add(j);
      }
    }
    return { K, zeroEq };
  };
  progress?.(`ประกอบเมทริกซ์ความแข็ง K · ${neq} สมการ`);
  const elasticSystem = assembleSystem(elems);
  const { K, zeroEq } = elasticSystem;
  if (zeroEq.size) warnings.push(`ล็อก ${zeroEq.size} องศาอิสระที่ไม่มีความแข็ง (เช่น จุดต่อที่ปลดโมเมนต์ทุกชิ้นส่วน)`);
  const kernel = solver === 'sparse' && sparseKernel ? 'wasm' : 'js';
  const ordering = solver === 'sparse' && sparseOrder ? 'amd' : 'rcm';
  const solverLabel = solver === 'skyline' ? 'Skyline' : `Sparse LDLᵀ · ${kernel === 'wasm' ? 'WASM' : 'JS'} · ${ordering.toUpperCase()}`;
  progress?.(`แยกตัวประกอบเมทริกซ์ K · ${solverLabel}`);
  const factor = (system: LinearSystem, context = '') => {
    try {
      system.factor();
    } catch (err) {
      if (err instanceof SingularError) {
        const d = map.findIndex((ts) => ts.some((t) => t.eq === err.equation));
        const di = diaInfo.find((x) => x.eq.includes(err.equation));
        const node = d >= 0 ? model.nodes[Math.floor(d / 6)]?.id : undefined;
        const dof = di ? ['UX', 'UY', 'RZ'][di.eq.indexOf(err.equation)] : DOF_NAMES[d % 6];
        const where = di ? `diaphragm ${di.id}` : `จุดต่อ ${node ?? '?'}`;
        const location = di ? { diaphragm: di.id, dof } : node ? { node, dof } : undefined;
        throw new ModelError(`${context}โครงสร้างไม่เสถียรที่ ${where}${dof ? ` · ${dof}` : ''} — ตรวจจุดรองรับ การปลดแรง หรือการต่อชิ้นส่วน`, location);
      }
      throw err;
    }

  };
  factor(K);

  progress?.(`ตัวประกอบ K · ${K.size.toLocaleString('en-US')} ช่อง`);
  let eccentricModal: AnalysisResult['eccentricModal'];
  const modalResult = modal ? (() => {
    if (!Number.isInteger(modal.count) || modal.count < 1 || modal.count > 24) throw new ModelError('Modal รองรับการขอผลครั้งละ 1–24 โหมด');
    const masses = new Float64Array(nn);
    if (modal.masses) {
      for (const [id, value] of Object.entries(modal.masses)) {
        const node = nodeIndex.get(id);
        if (node === undefined || !Number.isFinite(value) || value < 0) throw new ModelError(`Modal: ตรวจมวลของจุดต่อ ${id}`, { node: id });
        masses[node] = value;
      }
    } else {
      const massModel = modal.loads ? { ...model, ...modal.loads } : model;
      const factors = modal.factors ?? model.meta?.massFactors ?? model.meta?.lateral?.seismic?.massSource
        ?? Object.fromEntries(massModel.cases.filter((c) => c.kind === 'dead' || c.kind === 'superdead').map((c) => [c.id, 1]));
      for (const [caseId, factor] of Object.entries(factors)) {
        if (factor === 0) continue;
        const loadCase = massModel.cases.find((c) => c.id === caseId);
        if (!loadCase || !Number.isFinite(factor) || factor < 0 || ['wind', 'seismic'].includes(loadCase.kind)) {
          throw new ModelError(`Modal: ตรวจ Load Case ${caseId} และตัวคูณ Mass Source`);
        }
        const scale = factor / 9.80665;
        for (const load of massModel.nodalLoads) {
          if (load.case !== caseId) continue;
          const node = nodeIndex.get(load.node);
          if (node === undefined) throw new ModelError(`Modal: ไม่พบจุดต่อ ${load.node}`, { node: load.node });
          masses[node] -= load.F[2] * scale;
        }
        const segs = caseSegments(massModel, caseId, loadCase.selfWeight ?? 0, axes);
        for (const e of elems) for (const s of segs[e.id]) {
          const w1 = -(s.wa[0] * e.R[2] + s.wa[1] * e.R[5] + s.wa[2] * e.R[8]) * scale;
          const w2 = -(s.wb[0] * e.R[2] + s.wb[1] * e.R[5] + s.wb[2] * e.R[8]) * scale;
          const length = s.b - s.a;
          const total = length * (w1 + w2) / 2;
          const endJ = (s.a * total + length * length * (w1 + 2 * w2) / 6) / e.L;
          masses[e.ni] += total - endJ;
          masses[e.nj] += endJ;
        }
        const normalLoads = new Map<string, number>();
        for (const load of massModel.shellLoads ?? []) {
          if (load.case !== caseId) continue;
          const e = shellsById.get(load.shell);
          if (!e || !Number.isFinite(load.pressure)) throw new ModelError(`Modal: ตรวจแรงบน Shell ${load.shell}`);
          normalLoads.set(e.id, (normalLoads.get(e.id) ?? 0) + load.pressure * (load.dir === 'GZ' ? 1 : e.normal[2]));
        }
        for (const e of shells) {
          const pressure = (loadCase.selfWeight ?? 0) * e.weightPerArea - (normalLoads.get(e.id) ?? 0);
          for (let k = 0; k < 4; k++) masses[e.joints[k]] += pressure * e.weights[k] * scale;
        }
      }
    }
    for (const [node, mass] of masses.entries()) {
      if (!Number.isFinite(mass) || mass < -1e-9) throw new ModelError(`Modal: มวลที่จุดต่อ ${model.nodes[node].id} ติดลบหรือไม่จำกัด`, { node: model.nodes[node].id });
      if (!(mass > 0)) continue;
      for (let q = 0; q < 3; q++) if (map[node * 6 + q].some((term) => zeroEq.has(term.eq))) {
        throw new ModelError(`Modal: จุดต่อ ${model.nodes[node].id} มีมวลและไม่มีความแข็งในทิศ ${DOF_NAMES[q]}`, { node: model.nodes[node].id, dof: DOF_NAMES[q] });
      }
    }
    progress?.(`Modal · คำนวณรูปโหมดจากเมทริกซ์มวลที่จุดต่อ · ขอ ${modal.count} โหมด`);
    let regular: NonNullable<AnalysisResult['modal']>;
    try {
      regular = solveModes(K, neq, map, masses, modal.count, progress);
    } catch (error) {
      if (!(error instanceof ModalConvergenceError)) throw error;
      warnings.push(error.message);
      return undefined;
    }
    if (modal.accidentalTorsion) {
      try {
        const groups = dias.map((dia, i) => ({ id: dia.id, ids: dia.ids, rotation: masterEq[i][2] }));
        const levels = model.meta?.stories?.slice(1).map((story) => story.z);
        const scenarios = eccentricMassMaps(model.nodes, masses, map, groups, levels);
        eccentricModal = Object.fromEntries(scenarios.map((scenario) => {
          progress?.(`Modal · แรงบิดโดยบังเอิญ ${scenario.id} · เลื่อนมวล 5%`);
          return [scenario.id, solveModes(K, neq, map, masses, modal.count, progress, scenario.map)];
        })) as NonNullable<AnalysisResult['eccentricModal']>;
      } catch (error) {
        const message = `แรงบิดโดยบังเอิญ: ${error instanceof Error ? error.message : String(error)}`;
        warnings.push(message); progress?.(message);
      }
    }
    return regular;
  })() : undefined;
  const solveCase = (
    caseId: string, name: string, selfWeight: number, system = elasticSystem, frames = elems,
    combination?: { factors: Record<string, number>; segments: LoadResult['segs'] },
  ): LoadResult => {
    const F = new Float64Array(ndof);
    const Pnode = new Float64Array(ndof);
    for (const l of model.nodalLoads) {
      const multiplier = combination ? combination.factors[l.case] ?? 0 : Number(l.case === caseId);
      if (!multiplier) continue;
      const n = nodeIndex.get(l.node);
      if (n === undefined) throw new ModelError(`แรงที่ node: ไม่พบ node ${l.node}`);
      for (let q = 0; q < 6; q++) { F[n * 6 + q] += multiplier * l.F[q]; Pnode[n * 6 + q] += multiplier * l.F[q]; }
    }
    const pressures = combination ? new Map<string, Vec3>() : loadsByCase.get(caseId);
    if (combination && pressures) for (const [id, scale] of Object.entries(combination.factors)) {
      if (!scale) continue;
      for (const [shell, load] of loadsByCase.get(id) ?? []) {
        const q = pressures.get(shell) ?? [0, 0, 0];
        for (let k = 0; k < 3; k++) q[k] += scale * load[k];
        pressures.set(shell, q);
      }
    }
    for (const e of shells) {
      const q = pressures?.get(e.id);
      const values: Vec3 = [q?.[0] ?? 0, q?.[1] ?? 0, (q?.[2] ?? 0) - selfWeight * e.weightPerArea];
      for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) {
        const dof = 6 * e.joints[i] + k;
        const nodalForce = e.weights[i] * values[k];
        F[dof] += nodalForce;
        Pnode[dof] += nodalForce;
      }
    }
    const segs = combination?.segments ?? caseSegments(model, caseId, selfWeight, axes);
    const feq: Record<string, Float64Array> = {};
    for (const e of frames) {
      const list = segs[e.id];
      if (!list.length) continue;
      const f = new Float64Array(12);
      for (const s of list) segEquivalent(s, e.L, f);
      const fc = condenseLoad(e, f);
      feq[e.id] = fc;
      const fg0 = toGlobal(e.R, fc);
      const fg = e.T ? mulT(e.T, fg0, true) : fg0;
      for (let a = 0; a < 12; a++) F[e.dofs[a]] += fg[a];
    }
    const b = new Float64Array(neq);
    for (let d = 0; d < ndof; d++) for (const t of map[d]) b[t.eq] += t.c * F[d];
    for (const z of system.zeroEq) b[z] = 0;
    system.K.solve(b);
    const disp = new Float64Array(ndof);
    for (let d = 0; d < ndof; d++) { let v = 0; for (const t of map[d]) v += t.c * b[t.eq]; disp[d] = v; }

    const end: Record<string, Float64Array> = {};
    const local: Record<string, Float64Array> = {};
    const Racc = new Float64Array(ndof);
    const ug0 = new Float64Array(12);
    const ends = new Float64Array(frames.length * 12);
    const localDisplacements = new Float64Array(frames.length * 12);
    for (const [index, e] of frames.entries()) {
      for (let a = 0; a < 12; a++) ug0[a] = disp[e.dofs[a]];
      const ug = e.T ? mulT(e.T, ug0, false) : ug0;
      const start = index * 12;
      const ul = toLocal(e.R, ug, localDisplacements.subarray(start, start + 12));
      const fe = feq[e.id];
      const f = ends.subarray(start, start + 12);
      for (let r = 0; r < 12; r++) {
        let s = 0;
        for (let c = 0; c < 12; c++) s += e.k[r * 12 + c] * ul[c];
        f[r] = s - (fe ? fe[r] : 0);
      }
      if (e.rel.length && e.kccInv) {
        // recover member rotations at released ends: u_c = Kcc⁻¹ (f_c − K_cr u_r)
        const fFull = new Float64Array(12);
        for (const s of segs[e.id]) segEquivalent(s, e.L, fFull);
        const m = e.rel.length;
        const rhs = e.rel.map((c) => {
          let s = fFull[c];
          for (let a = 0; a < 12; a++) if (!e.rel.includes(a)) s -= e.kFull[c * 12 + a] * ul[a];
          return s;
        });
        e.rel.forEach((c, p) => { let v = 0; for (let q = 0; q < m; q++) v += e.kccInv![p * m + q] * rhs[q]; ul[c] = v; });
      }
      end[e.id] = f;
      local[e.id] = ul;
      const fg0 = toGlobal(e.R, f);
      const fg = e.T ? mulT(e.T, fg0, true) : fg0;
      for (let a = 0; a < 12; a++) Racc[e.dofs[a]] += fg[a];
    }
    const shellForces: Record<string, ShellForces> = Object.create(null);
    const groundReactions: Record<string, number[]> = Object.create(null);
    for (const e of shells) {
      const displacements = Float64Array.from(e.dofs, (dof) => disp[dof]);
      shellForces[e.id] = e.forces(displacements);
      for (let i = 0; i < 24; i++) {
        for (let j = 0; j < 24; j++) Racc[e.dofs[i]] += e.stiffness[i * 24 + j] * displacements[j];
      }
      if (e.ground) {
        const u = e.joints.map((node) => e.normal.reduce((sum, n, k) => sum + n * disp[node * 6 + k], 0));
        for (let i = 0; i < 4; i++) {
          const id = model.nodes[e.joints[i]].id;
          const value = u.reduce((sum, v, j) => sum - e.ground![i * 4 + j] * v, 0);
          const force = groundReactions[id] ?? (groundReactions[id] = [0, 0, 0]);
          for (let k = 0; k < 3; k++) force[k] += value * e.normal[k];
        }
      }
    }
    const reactions: Record<string, number[]> = {};
    for (const s of model.supports) {
      const n = nodeIndex.get(s.node)!;
      if (!connected[n]) continue;
      const r = [0, 0, 0, 0, 0, 0];
      for (let q = 0; q < 6; q++) {
        const d = n * 6 + q;
        const stiffness = springs.get(d);
        if (s.fix[q]) r[q] = Racc[d] - Pnode[d];
        else if (stiffness && disp[d]) r[q] = -stiffness * disp[d];
      }
      reactions[s.node] = r;
    }
    const dia: LoadResult['dia'] = {};
    for (const di of diaInfo) dia[di.id] = { x: di.x, y: di.y, ux: b[di.eq[0]], uy: b[di.eq[1]], rz: b[di.eq[2]] };
    return { id: caseId, name, disp, reactions, end, local, segs, dia, ...(shellCount ? { shells: shellForces } : {}),
      ...(Object.keys(groundReactions).length ? { groundReactions } : {}) };
  };
  const cases: Record<string, LoadResult> = {};
  for (const c of model.cases) {
    progress?.(`แก้ K·u = F และหาแรงภายใน/แรงปฏิกิริยา · Load Case ${c.id}`);
    cases[c.id] = solveCase(c.id, c.name, c.selfWeight ?? 0);
  }
  const combos: Record<string, LoadResult> = {};
  const segmentCache: SegmentCache = new Map();
  for (const cb of model.combos) {
    if (!Object.keys(cb.factors).length) throw new ModelError(`combo ${cb.name}: ต้องมี Load Case อย่างน้อยหนึ่งรายการ`);
    for (const k of Object.keys(cb.factors)) if (!caseIds.has(k)) throw new ModelError(`combo ${cb.name}: ไม่พบ load case ${k}`);
    combos[cb.id] = combine(cb.id, cb.name, Object.entries(cb.factors).map(([k, f]) => [cases[k], f]), segmentCache);
  }
  if (model.combos.length) progress?.(`รวมผลเชิงเส้น ${model.combos.length} Load Combinations`);
  let secondOrderResult: AnalysisResult['secondOrder'];
  if (secondOrder) {
    const selected = secondOrder.source === 'case' ? cases : combos;
    const load = selected[secondOrder.id];
    if (!load) throw new ModelError(`ไม่พบกรณี P-Δ/P-δ ${secondOrder.id} ในรอบวิเคราะห์`);
    if (!elems.length) throw new ModelError('P-Δ/P-δ รุ่นนี้ใช้สมาชิกเฟรม');
    const factors = model.combos.find((item) => secondOrder.source === 'combo' && item.id === secondOrder.id)?.factors;
    const selfWeight = model.cases.reduce((sum, item) => sum + (item.selfWeight ?? 0) * (factors ? factors[item.id] ?? 0 : Number(item.id === load.id)), 0);
    let prior = load;
    for (let iteration = 1; iteration <= 25; iteration++) {
      const frames = elems.map((e) => {
        const forces = prior.end[e.id];
        const axial = (forces[6] - forces[0]) / 2;
        if (!axial) return e;
        const kFull = frameWithGeometricStiffness(e.kFull, e.L, axial);
        const { k, inv } = condense(kFull, e.rel, e.id);
        const global = globalStiffness(k, e.R);
        return { ...e, k, kFull, kccInv: inv, kg: e.T ? transformK(global, e.T) : global };
      });
      const system = assembleSystem(frames, zeroEq);
      factor(system.K, `P-Δ/P-δ ${load.id} · `);
      const next = solveCase(load.id, load.name, selfWeight, system, frames, factors ? { factors, segments: load.segs } : undefined);
      let maxChange = 0, maxDisp = 0;
      for (let i = 0; i < next.disp.length; i++) {
        maxChange = Math.max(maxChange, Math.abs(next.disp[i] - prior.disp[i]));
        maxDisp = Math.max(maxDisp, Math.abs(next.disp[i]));
      }
      const relativeChange = maxChange / Math.max(maxDisp, 1e-12);
      progress?.(`P-Δ/P-δ · ${load.id} · รอบ ${iteration} · คลาดเคลื่อน ${relativeChange.toExponential(2)}`);
      if (relativeChange <= 1e-6) {
        selected[load.id] = next;
        secondOrderResult = { ...secondOrder, iterations: iteration, relativeChange };
        break;
      }
      prior = next;
    }
    if (!secondOrderResult) throw new ModelError(`P-Δ/P-δ ${load.id} ไม่ลู่เข้าใน 25 รอบ`);
  }
  return { cases, combos, ...(secondOrderResult ? { secondOrder: secondOrderResult } : {}), ...(modalResult ? { modal: modalResult } : {}),
    ...(eccentricModal ? { eccentricModal } : {}), stats: { nodes: nn, members: elems.length, ...(shellCount ? { shells: shellCount } : {}), dof: ndof, equations: neq, profile: K.size, solver, kernel, ordering, ms: now() - t0, warnings } };
}

type SegmentCache = Map<number, WeakMap<Seg, Seg>>;

export function combine(id: string, name: string, parts: [LoadResult, number][], segmentCache?: SegmentCache): LoadResult {
  const first = parts[0][0];
  const disp = new Float64Array(first.disp.length);
  const end: Record<string, Float64Array> = {};
  const local: Record<string, Float64Array> = {};
  const segs: Record<string, Seg[]> = {};
  const reactions: Record<string, number[]> = {};
  const ground: Record<string, number[]> = Object.create(null);
  const dia: NonNullable<LoadResult['dia']> = {};
  const shells: Record<string, ShellForces> = Object.create(null);
  for (const key of Object.keys(first.shells ?? {})) shells[key] = [0, 0, 0, 0, 0, 0, 0, 0];
  const members = Object.keys(first.end);
  const ends = new Float64Array(members.length * 12);
  const localDisplacements = new Float64Array(members.length * 12);
  for (const [index, id] of members.entries()) {
    const offset = index * 12;
    end[id] = ends.subarray(offset, offset + 12);
    local[id] = localDisplacements.subarray(offset, offset + 12);
    segs[id] = [];
  }
  for (const k of Object.keys(first.reactions)) reactions[k] = [0, 0, 0, 0, 0, 0];
  for (const [k, v] of Object.entries(first.dia ?? {})) dia[k] = { x: v.x, y: v.y, ux: 0, uy: 0, rz: 0 };
  for (const [r, f] of parts) {
    if (f === 0) continue;
    const cache = segmentCache?.get(f) ?? new WeakMap<Seg, Seg>();
    segmentCache?.set(f, cache);
    for (let i = 0; i < disp.length; i++) disp[i] += f * r.disp[i];
    for (const k in r.end) {
      const a = end[k], b = r.end[k], la = local[k], lb = r.local[k];
      for (let i = 0; i < 12; i++) { a[i] += f * b[i]; la[i] += f * lb[i]; }
      const out = segs[k];
      for (const s of r.segs[k]) {
        let scaled = cache.get(s);
        if (!scaled) {
          const wa: Seg['wa'] = [s.wa[0] * f, s.wa[1] * f, s.wa[2] * f, s.wa[3] * f];
          const wb: Seg['wb'] = [s.wb[0] * f, s.wb[1] * f, s.wb[2] * f, s.wb[3] * f];
          scaled = { a: s.a, b: s.b, wa, wb };
          cache.set(s, scaled);
        }
        out.push(scaled);
      }
    }
    for (const [key, values] of Object.entries(r.shells ?? {})) {
      for (let i = 0; i < 8; i++) shells[key][i] += f * values[i];
    }
    for (const k in r.reactions) for (let i = 0; i < 6; i++) reactions[k][i] += f * r.reactions[k][i];
    for (const [key, force] of Object.entries(r.groundReactions ?? {})) {
      const row = ground[key] ?? (ground[key] = [0, 0, 0]);
      for (let i = 0; i < 3; i++) row[i] += f * force[i];
    }
    for (const k in r.dia ?? {}) { const d = r.dia![k]; dia[k].ux += f * d.ux; dia[k].uy += f * d.uy; dia[k].rz += f * d.rz; }
  }
  return { id, name, disp, reactions, end, local, segs, dia, ...(first.shells ? { shells } : {}),
    ...(Object.keys(ground).length ? { groundReactions: ground } : {}) };
}
