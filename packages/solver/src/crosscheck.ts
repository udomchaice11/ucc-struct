// Hand-calculation cross-checks of the finite-element (stiffness method) results:
// global equilibrium, member statics, classical moment bounds and tributary column loads.
import { memberStations } from './diagram';
import { memberAxes, memberEnds } from './frame';
import { lookup } from './lookup';
import type { AnalysisResult, LoadResult, Model } from './types';

export interface CheckRow {
  item: string;
  /** Hand-calculated value */
  hand: number;
  /** Finite-element value */
  fem: number;
  unit: string;
  /** Relative difference, % (or the band check result) */
  diff: number;
  ok: boolean;
  /** How the hand value was obtained */
  how: string;
}

const pct = (a: number, b: number) => (Math.abs(a) + Math.abs(b) < 1e-9 ? 0 : (100 * (b - a)) / Math.max(Math.abs(a), 1e-9));

/** Resultant of the applied loads (FX, FY, FZ) of one load case, from the load definitions. */
export function appliedTotals(model: Model, caseId: string): [number, number, number] {
  const lk = lookup(model);
  const out: [number, number, number] = [0, 0, 0];
  const lc = model.cases.find((c) => c.id === caseId);
  for (const l of model.nodalLoads) if (l.case === caseId) { out[0] += l.F[0]; out[1] += l.F[1]; out[2] += l.F[2]; }
  for (const l of model.memberLoads) {
    if (l.case !== caseId || l.dir === 'T') continue;
    const m = lk.member.get(l.member);
    if (!m) continue;
    const [pi, pj] = memberEnds(lk.node.get(m.i)!, lk.node.get(m.j)!, m.offset);
    const { L, R } = memberAxes(pi, pj, m.angle ?? 0);
    const F = (((l.w + (l.w2 ?? l.w)) / 2) * ((l.b ?? 1) - (l.a ?? 0))) * L;
    const dir = l.dir === 'GX' ? [1, 0, 0] : l.dir === 'GY' ? [0, 1, 0] : l.dir === 'GZ' ? [0, 0, 1] : l.dir === 'L1' ? [R[0], R[1], R[2]] : l.dir === 'L2' ? [R[3], R[4], R[5]] : [R[6], R[7], R[8]];
    for (let k = 0; k < 3; k++) out[k] += F * dir[k];
  }
  if (lc?.selfWeight) {
    for (const m of model.members) {
      const [pi, pj] = memberEnds(lk.node.get(m.i)!, lk.node.get(m.j)!, m.offset);
      const L = Math.hypot(pj[0] - pi[0], pj[1] - pi[1], pj[2] - pi[2]);
      out[2] -= lc.selfWeight * lk.material.get(m.material)!.gamma * lk.section.get(m.section)!.A * L;
    }
  }
  // Independent pressure takeoff by area vectors instead of FEM quadrature.
  const shellAreas = new Map<string, [number, number, number]>();
  for (const shell of model.shells ?? []) {
    const [a, b, c, d] = shell.nodes.map((id) => lk.node.get(id)!);
    const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z;
    const cx = c.x - a.x, cy = c.y - a.y, cz = c.z - a.z;
    const dx = d.x - a.x, dy = d.y - a.y, dz = d.z - a.z;
    const area: [number, number, number] = [
      ((by - dy) * cz - (bz - dz) * cy) / 2,
      ((bz - dz) * cx - (bx - dx) * cz) / 2,
      ((bx - dx) * cy - (by - dy) * cx) / 2,
    ];
    shellAreas.set(shell.id, area);
    if (lc?.selfWeight && shell.selfWeight !== false) out[2] -= lc.selfWeight * lk.material.get(shell.material)!.gamma * shell.thickness * Math.hypot(...area);
  }
  for (const load of model.shellLoads ?? []) {
    const area = shellAreas.get(load.shell);
    if (load.case !== caseId || !area) continue;
    if (load.dir === 'GZ') out[2] += load.pressure * Math.hypot(...area);
    else for (let k = 0; k < 3; k++) out[k] += load.pressure * area[k];
  }
  return out;
}

/** ΣF applied + ΣR = 0 for every load case. */
export function equilibriumChecks(model: Model, a: AnalysisResult): CheckRow[] {
  const rows: CheckRow[] = [];
  for (const c of model.cases) {
    const r = a.cases[c.id];
    if (!r) continue;
    const app = appliedTotals(model, c.id);
    const reac = [0, 0, 0];
    for (const v of Object.values(r.reactions)) for (let k = 0; k < 3; k++) reac[k] += v[k];
    for (const v of Object.values(r.groundReactions ?? {})) for (let k = 0; k < 3; k++) reac[k] += v[k];
    (['FX', 'FY', 'FZ'] as const).forEach((n, k) => {
      if (Math.abs(app[k]) < 1e-6 && Math.abs(reac[k]) < 1e-6) return;
      const d = pct(-app[k], reac[k]);
      rows.push({ item: `${c.id} · Σ${n}`, hand: -app[k], fem: reac[k], unit: 'kN', diff: d, ok: Math.abs(d) < 0.1, how: 'ผลรวมแรงกระทำทั้งหมด (น้ำหนักตัวเอง + แรงบนชิ้นส่วน + แรงที่จุด) ต้องเท่ากับผลรวมแรงปฏิกิริยา' });
    });
  }
  return rows;
}

/**
 * Statics of one member: the moment at mid-length from a simply supported beam under the same loads
 * plus the average of the end moments, compared with the stiffness-method value; and, for beams,
 * the classical bounds wL²/24 (fixed ends) ≤ M+ ≤ wL²/8 (simple span) for the equivalent uniform load.
 */
export function memberHandCheck(model: Model, res: LoadResult, id: string): { rows: CheckRow[]; steps: string[] } {
  const st = memberStations(model, res, id, 41, false);
  const L = st.L, mid = Math.floor(st.s.length / 2);
  const segs = res.segs[id] ?? [];
  // total load and simply supported moment at L/2 from the load segments (local 2 direction, kN/m)
  const n = 400;
  let W = 0, Ri = 0;
  const q = (x: number) => segs.reduce((acc, s) => (x >= s.a - 1e-12 && x <= s.b + 1e-12 ? acc + s.wa[1] + ((s.wb[1] - s.wa[1]) * (x - s.a)) / Math.max(s.b - s.a, 1e-12) : acc), 0);
  const dx = L / n;
  for (let k = 0; k < n; k++) { const x = (k + 0.5) * dx; const w = q(x); W += w * dx; Ri += (w * (L - x) * dx) / L; }
  let M0 = Ri * (L / 2);
  for (let k = 0; k < n / 2; k++) { const x = (k + 0.5) * dx; M0 -= q(x) * (L / 2 - x) * dx; }
  // local load acts in +2 (up); sagging positive moment from a downward load is −M0
  const Mss = -M0;
  const Mi = st.M3[0], Mj = st.M3[st.M3.length - 1];
  const hand = Mss + (Mi + Mj) / 2;
  const fem = st.M3[mid];
  const rows: CheckRow[] = [{
    item: `M3 กลางช่วง ${id}`, hand, fem, unit: 'kN·m', diff: pct(hand, fem), ok: Math.abs(hand - fem) <= 0.01 * Math.max(Math.abs(hand), Math.abs(Mss), 1),
    how: 'M(L/2) = M₀(L/2) + (Mi + Mj)/2 · M₀ จากคานช่วงเดียวรับน้ำหนักเดียวกัน',
  }];
  const steps = [
    `L = ${L.toFixed(3)} m · น้ำหนักรวมบนชิ้นส่วน W = ${(-W).toFixed(2)} kN (ทิศลง)`,
    `คานช่วงเดียว: Ri = ${(-Ri).toFixed(2)} kN, M₀(L/2) = ${Mss.toFixed(2)} kN·m`,
    `โมเมนต์ปลายจากการวิเคราะห์ Mi = ${Mi.toFixed(2)}, Mj = ${Mj.toFixed(2)} kN·m`,
    `M(L/2) = ${Mss.toFixed(2)} + (${Mi.toFixed(2)} + ${Mj.toFixed(2)})/2 = ${hand.toFixed(2)} kN·m · FEM = ${fem.toFixed(2)} kN·m`,
  ];
  const mem = lookup(model).member.get(id);
  if (mem?.kind !== 'column' && W < -1e-6) {
    const w = -W / L;
    const lo = (w * L * L) / 24, hi = (w * L * L) / 8;
    rows.push({ item: `M+ อยู่ในช่วง wL²/24 – wL²/8`, hand: hi, fem: Math.max(...st.M3), unit: 'kN·m', diff: pct(hi, Math.max(...st.M3)), ok: Math.max(...st.M3) <= hi * 1.05 && Math.max(...st.M3) >= lo * 0.6, how: `w เฉลี่ย ${w.toFixed(2)} kN/m · ปลายยึดแน่น ${lo.toFixed(1)} · ช่วงเดียว ${hi.toFixed(1)} kN·m` });
    const Mneg = -Math.min(Mi, Mj, 0);
    if (Mneg > 0) rows.push({ item: `M− ปลาย ≤ wL²/12 × 1.3`, hand: (w * L * L) / 12, fem: Mneg, unit: 'kN·m', diff: pct((w * L * L) / 12, Mneg), ok: Mneg <= 1.3 * (w * L * L) / 12, how: 'ปลายยึดแน่น wL²/12 · คานต่อเนื่องจริงมักน้อยกว่านี้ ยกเว้นช่วงริมหรือรับแรงด้านข้าง' });
    steps.push(`ขอบเขตแบบคำนวณมือ: ${lo.toFixed(1)} ≤ M+ ≤ ${hi.toFixed(1)} kN·m · FEM M+ = ${Math.max(...st.M3).toFixed(1)} kN·m`);
  }
  return { rows, steps };
}

/**
 * Tributary-area check of column loads at the base: the total gravity load of each level is spread
 * uniformly over the floor and given to each column by its tributary area (grid models).
 */
export function tributaryChecks(model: Model, a: AnalysisResult, comboId?: string): CheckRow[] {
  const gx = model.meta?.gridX?.map((g) => g.x), gy = model.meta?.gridY?.map((g) => g.y);
  if (!gx || !gy || gx.length < 2 || gy.length < 2) return [];
  const combo = model.combos.find((c) => c.id === comboId) ?? model.combos.find((c) => c.kind === 'service') ?? model.combos[0];
  const r = combo && a.combos[combo.id];
  if (!r) return [];
  let total = 0;
  for (const [cid, f] of Object.entries(combo.factors)) total += -appliedTotals(model, cid)[2] * f;
  const xs = [...gx].sort((p, q) => p - q), ys = [...gy].sort((p, q) => p - q);
  // floor outline: the grid, widened to the slab edges (cantilevers)
  const sl = model.meta?.slabs ?? [];
  const X0 = Math.min(xs[0], ...sl.map((p) => p.x0)), X1 = Math.max(xs[xs.length - 1], ...sl.map((p) => p.x1));
  const Y0 = Math.min(ys[0], ...sl.map((p) => p.y0)), Y1 = Math.max(ys[ys.length - 1], ...sl.map((p) => p.y1));
  const A = (X1 - X0) * (Y1 - Y0);
  const trib = (v: number, list: number[], lo: number, hi: number) => {
    const k = list.findIndex((t) => Math.abs(t - v) < 1e-6);
    if (k < 0) return 0;
    return (k > 0 ? (list[k] - list[k - 1]) / 2 : list[k] - lo) + (k < list.length - 1 ? (list[k + 1] - list[k]) / 2 : hi - list[k]);
  };
  const lk = lookup(model);
  const rows: CheckRow[] = [];
  for (const s of model.supports) {
    const n = lk.node.get(s.node);
    const R = r.reactions[s.node];
    if (!n || !R) continue;
    const At = trib(n.x, xs, X0, X1) * trib(n.y, ys, Y0, Y1);
    if (At <= 0) continue;
    const hand = (total * At) / A;
    const d = pct(hand, R[2]);
    rows.push({ item: `${s.node} · P ฐานเสา`, hand, fem: R[2], unit: 'kN', diff: d, ok: Math.abs(d) <= 30, how: `พื้นที่รับน้ำหนัก ${At.toFixed(2)} m² × น้ำหนักเฉลี่ย ${(total / A).toFixed(2)} kN/m² (${combo.id}) · ต่างได้ราว ±30% จากความต่อเนื่องของคานและผนังที่ลงขอบอาคาร` });
  }
  return rows;
}

/** All checks for the model. */
export function crossCheck(model: Model, a: AnalysisResult) {
  return { equilibrium: equilibriumChecks(model, a), tributary: tributaryChecks(model, a) };
}
