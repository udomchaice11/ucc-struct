// Reinforced concrete design, strength method (ACI 318 basis, same flexure/shear basis as the EIT strength method).
// Units inside: N, mm, MPa. Inputs from analysis in kN, m.
import { memberStations, type Stations } from './diagram';
import { lookup } from './lookup';
import { slabLoadForCase } from './slabs';
import type { AnalysisResult, Model, SlabPanel } from './types';

export const ES = 200000;
const area = (d: number) => (Math.PI * d * d) / 4;
export const beta1 = (fc: number) => (fc <= 28 ? 0.85 : Math.max(0.65, 0.85 - (0.05 * (fc - 28)) / 7));
const floor25 = (v: number) => Math.floor(v / 25) * 25;

export interface Bars { n: number; d: number; layers: number; As: number; label: string }
export type Status = 'ok' | 'warn' | 'fail';
export const CONCRETE_DESIGN_CODES = { eit: 'วิธีกำลังเดิม (วสท.)', aci: 'ACI 318-19' } as const;
export type ConcreteDesignCode = keyof typeof CONCRETE_DESIGN_CODES;
export const CONCRETE_DESIGN_SCOPE: Record<ConcreteDesignCode, string> = {
  eit: 'สูตรเดิมสำหรับโปรเจกต์ที่ตั้งค่า วสท. อยู่ระหว่างยืนยันฉบับและตรวจข้อกำหนดรายข้อ',
  aci: 'ตรวจหน้าตัดตามขอบเขตที่แสดงในรายการคำนวณ รวมสูตรเฉือนทางเดียวของพื้นตามตาราง 22.5.5.1',
};

export function flexureAs(MukNm: number, b: number, d: number, fc: number, fy: number) {
  const Mu = Math.abs(MukNm) * 1e6;
  const phi = 0.9;
  const Rn = Mu / (phi * b * d * d);
  const disc = 1 - (2 * Rn) / (0.85 * fc);
  const rhoMin = Math.max((0.25 * Math.sqrt(fc)) / fy, 1.4 / fy);
  const rhoTC = ((0.85 * beta1(fc) * fc) / fy) * (0.003 / 0.008);
  if (disc < 0) return { As: NaN, rho: NaN, ok: false, msg: 'หน้าตัดรับโมเมนต์ไม่พอ ต้องเพิ่มความลึก' };
  const rho = ((0.85 * fc) / fy) * (1 - Math.sqrt(disc));
  if (rho > rhoTC) return { As: rho * b * d, rho, ok: false, msg: 'เหล็กเกินขีดควบคุมด้วยแรงดึง ต้องเพิ่มความลึกหรือใช้เหล็กรับแรงอัด' };
  const Asreq = rho * b * d;
  const As = Mu > 0 ? Math.max(Asreq, Math.min(rhoMin * b * d, (4 / 3) * Asreq)) : 0;
  return { As, rho, ok: true, msg: '' };
}

export function phiMn(As: number, b: number, d: number, fc: number, fy: number): number {
  const a = (As * fy) / (0.85 * fc * b);
  return (0.9 * As * fy * (d - a / 2)) / 1e6; // kN·m
}

export function chooseBars(As: number, width: number, cover: number, ds: number, sizes = [16, 20, 25]): Bars {
  const need = Math.max(As, 0);
  for (const db of sizes) {
    const n = Math.max(2, Math.ceil(need / area(db)));
    const room = width - 2 * (cover + ds);
    if (n * db + (n - 1) * Math.max(25, db) <= room) return { n, d: db, layers: 1, As: n * area(db), label: `${n}-DB${db}` };
  }
  const db = sizes[sizes.length - 1];
  const n = Math.max(2, Math.ceil(need / area(db)));
  return { n, d: db, layers: 2, As: n * area(db), label: `${n}-DB${db} (2 ชั้น)` };
}

const stirrupDia = (fys: number) => (fys <= 300 ? 9 : 10);
const stirrupName = (fys: number) => (fys <= 300 ? 'RB9' : 'DB10');

// ───────────────────────── Beams ─────────────────────────
export type BeamCheck = 'mTopI' | 'mTopMid' | 'mTopJ' | 'mBot' | 'Vu' | 'Tu' | 'defl';
export type BeamGoverning = Partial<Record<BeamCheck, { combo: string; member: string; station: number }>>;

export interface BeamDesign {
  governing?: BeamGoverning;
  designMaterial?: { fc: number; fy: number; fys: number };
  id: string;
  b: number; h: number; d: number; L: number;
  top: { i: number; j: number; mid: number };
  bot: number;
  barsTopI: Bars; barsTopJ: Bars; barsBot: Bars;
  Vu: number; phiVn: number; stirrup: string; s: number;
  Tu: number; Tth: number;
  defl: number; deflAllow: number;
  ratio: number; status: Status; notes: string[];
  /** Design group mark (B1, …) when designed together with other beams */
  mark?: string;
}

/** Section, materials and design forces of one beam (or of a design group's envelope). b, h mm; L m; moments kN·m; forces kN; defl m. */
export interface BeamInput {
  governing?: BeamGoverning;
  id: string;
  b: number; h: number; L: number;
  fc: number; fy: number; fys: number;
  mTopI: number; mTopJ: number; mTopMid: number; mBot: number;
  Vu: number; Tu: number; defl: number;
}

/** Collects the strength-combination envelope and service deflection of a beam from the analysis. */
export function beamDemands(model: Model, a: AnalysisResult, id: string): BeamInput {
  const lk = lookup(model);
  const mem = lk.member.get(id)!;
  const sec = lk.section.get(mem.section)!;
  const mat = lk.material.get(mem.material)!;
  const fc = mat.fc ?? 24, fy = mat.fy ?? 390, fys = mat.fys ?? 235;
  const b = (sec.shape?.b ?? 0.3) * 1000, h = (sec.shape?.h ?? 0.6) * 1000;
  const d = h - 40 - stirrupDia(fys) - 10;
  const values: Record<BeamCheck, number> = { mTopI: 0, mTopMid: 0, mTopJ: 0, mBot: 0, Vu: 0, Tu: 0, defl: 0 };
  const governing: BeamGoverning = {};
  const update = (key: BeamCheck, value: number, combo: string, station: number) => {
    if (value <= values[key]) return;
    values[key] = value;
    governing[key] = { combo, member: id, station };
  };
  let L = 0;
  for (const cb of model.combos) {
    if (cb.kind === 'service') continue;
    const r = a.combos[cb.id];
    if (!r) continue;
    const st = memberStations(model, r, id, 21, false, (length) => [d / 1000, length - d / 1000]);
    L = st.L;
    st.s.forEach((s, k) => {
      const moment = st.M3[k];
      if (moment < 0) update(s <= 0.25 * L ? 'mTopI' : s >= 0.75 * L ? 'mTopJ' : 'mTopMid', -moment, cb.id, s);
      else update('mBot', moment, cb.id, s);
      if (s >= d / 1000 - 1e-9 && s <= L - d / 1000 + 1e-9) update('Vu', Math.abs(st.V2[k]), cb.id, s);
      update('Tu', Math.abs(st.T[k]), cb.id, s);
    });
  }
  for (const cb of model.combos) {
    if (cb.kind !== 'service' || !a.combos[cb.id]) continue;
    const st = memberStations(model, a.combos[cb.id], id, 21, true);
    L = st.L;
    const z0 = st.defl[0][2], z1 = st.defl[st.defl.length - 1][2];
    st.defl.forEach((dd, k) => update('defl', Math.abs(dd[2] - (z0 + (z1 - z0) * st.s[k] / L)), cb.id, st.s[k]));
  }
  return { id, b, h, L, fc, fy, fys, ...values, governing };
}

/** Reinforcement of a rectangular beam from its design forces (ACI 318 strength design). */
export function designBeamSection(inp: BeamInput): BeamDesign {
  const { id, b, h, L, fc, fy, fys, mTopI, mTopJ, mTopMid, mBot, Vu, Tu, defl } = inp;
  const cover = 40, ds = stirrupDia(fys);
  const d = h - cover - ds - 10;
  const notes: string[] = [];
  const req = (M: number) => flexureAs(M, b, d, fc, fy);
  const fTi = req(Math.max(mTopI, mTopMid)), fTj = req(Math.max(mTopJ, mTopMid)), fB = req(mBot);
  let status: Status = 'ok';
  for (const f of [fTi, fTj, fB]) if (!f.ok) { status = 'fail'; notes.push(f.msg); }
  const asMin = Math.max((0.25 * Math.sqrt(fc)) / fy, 1.4 / fy) * b * d;
  const barsTopI = chooseBars(Math.max(fTi.As || 0, asMin * 0.5), b, cover, ds);
  const barsTopJ = chooseBars(Math.max(fTj.As || 0, asMin * 0.5), b, cover, ds);
  const barsBot = chooseBars(Math.max(fB.As || 0, asMin), b, cover, ds);
  // shear
  const Vc = 0.17 * Math.sqrt(fc) * b * d;
  const VuN = Vu * 1000;
  const Vs = Math.max(0, VuN / 0.75 - Vc);
  const Av = 2 * area(ds);
  let s = Math.min(Vs <= 0.33 * Math.sqrt(fc) * b * d ? Math.min(d / 2, 600) : Math.min(d / 4, 300));
  if (Vs > 0) s = Math.min(s, (Av * fys * d) / Vs);
  if (VuN > 0.5 * 0.75 * Vc) s = Math.min(s, Av / Math.max((0.062 * Math.sqrt(fc) * b) / fys, (0.35 * b) / fys));
  s = floor25(s);
  if (Vs > 0.66 * Math.sqrt(fc) * b * d) { status = 'fail'; notes.push('แรงเฉือนเกินกำลังหน้าตัด ต้องขยายหน้าตัด'); }
  if (s < 75) { status = 'fail'; notes.push('ระยะเหล็กปลอกน้อยกว่า 75 mm ต้องขยายหน้าตัด'); s = 75; }
  const phiVn = (0.75 * (Vc + (Av * fys * d) / s)) / 1000;
  // torsion threshold
  const Acp = b * h, pcp = 2 * (b + h);
  const Tth = (0.75 * 0.083 * Math.sqrt(fc) * (Acp * Acp) / pcp) / 1e6;
  if (Tu > Tth) { if (status === 'ok') status = 'warn'; notes.push(`แรงบิด ${Tu.toFixed(1)} kN·m เกินค่าที่ละเลยได้ ${Tth.toFixed(1)} kN·m ต้องเสริมเหล็กรับแรงบิด (ยังไม่ออกแบบอัตโนมัติ)`); }
  const deflAllow = L / 240;
  const ratio = Math.max(
    mTopI / phiMn(barsTopI.As, b, d, fc, fy),
    mTopJ / phiMn(barsTopJ.As, b, d, fc, fy),
    mTopMid / phiMn(Math.min(barsTopI.As, barsTopJ.As), b, d, fc, fy),
    mBot / phiMn(barsBot.As, b, d, fc, fy),
    Vu / phiVn,
    deflAllow > 0 ? defl / deflAllow : 0,
  );
  if (ratio > 1) status = 'fail';
  return { id, b, h, d, L, governing: inp.governing, designMaterial: { fc, fy, fys }, top: { i: mTopI, j: mTopJ, mid: mTopMid }, bot: mBot, barsTopI, barsTopJ, barsBot, Vu, phiVn, stirrup: stirrupName(fys), s, Tu, Tth, defl, deflAllow, ratio, status, notes };
}

export function designBeam(model: Model, a: AnalysisResult, id: string): BeamDesign {
  return designBeamSection(beamDemands(model, a, id));
}

// ───────────────────────── Columns ─────────────────────────
export interface PMPoint { P: number; M: number }
export interface ColumnDesign {
  id: string;
  b: number; h: number;
  Pu: number; Mu3: number; Mu2: number; Vu: number;
  bars: Bars; rho: number;
  tie: string; s: number;
  ratio: number; status: Status; notes: string[];
  curve3: PMPoint[]; curve2: PMPoint[];
  governing: string;
  critical?: ColumnDemand & { phiM3: number; phiM2: number; compressionLimit: number; tensionLimit: number };
  mark?: string;
}

function barLayout(b: number, h: number, nt: number, cc: number): [number, number][] {
  const per = nt / 4 + 1; // bars per face incl. corners
  const xs: [number, number][] = [];
  const x0 = b / 2 - cc, y0 = h / 2 - cc;
  for (let k = 0; k < per; k++) {
    const t = per === 1 ? 0 : k / (per - 1);
    xs.push([-x0 + 2 * x0 * t, -y0], [-x0 + 2 * x0 * t, y0]);
  }
  for (let k = 1; k < per - 1; k++) {
    const t = k / (per - 1);
    xs.push([-x0, -y0 + 2 * y0 * t], [x0, -y0 + 2 * y0 * t]);
  }
  return xs;
}

/** Interaction curve (φPn, φMn) in kN, kN·m for bending that compresses the +y face; depth along y = h. */
const pmCache = new Map<string, { pts: PMPoint[]; Pmax: number; Pt: number }>();
export function interaction(b: number, h: number, bars: [number, number][], Ab: number, fc: number, fy: number): { pts: PMPoint[]; Pmax: number; Pt: number } {
  const key = `${b}|${h}|${Ab}|${fc}|${fy}|${bars.map((p) => p.join(',')).join(';')}`;
  const hit = pmCache.get(key);
  if (hit) return hit;
  const r = interactionCurve(b, h, bars, Ab, fc, fy);
  if (pmCache.size > 2000) pmCache.clear();
  pmCache.set(key, r);
  return r;
}

function interactionCurve(b: number, h: number, bars: [number, number][], Ab: number, fc: number, fy: number): { pts: PMPoint[]; Pmax: number; Pt: number } {
  const b1 = beta1(fc);
  const Ast = bars.length * Ab;
  const P0 = 0.85 * fc * (b * h - Ast) + fy * Ast;
  const Pmax = 0.8 * 0.65 * P0;
  const Pt = -0.9 * fy * Ast;
  const ey = fy / ES;
  const pts: PMPoint[] = [{ P: Pt / 1000, M: 0 }];
  const dt = Math.max(...bars.map(([, y]) => h / 2 - y));
  for (let k = 1; k <= 80; k++) {
    const c = (k / 80) * 1.6 * h;
    const a = Math.min(b1 * c, h);
    let P = 0.85 * fc * a * b, M = 0.85 * fc * a * b * (h / 2 - a / 2);
    for (const [, y] of bars) {
      const di = h / 2 - y;
      const es = (0.003 * (c - di)) / c;
      let fs = Math.max(-fy, Math.min(fy, ES * es));
      if (di < a) fs -= 0.85 * fc;
      P += fs * Ab;
      M += fs * Ab * (h / 2 - di);
    }
    const et = (0.003 * (dt - c)) / c;
    const phi = et <= ey ? 0.65 : et >= ey + 0.003 ? 0.9 : 0.65 + (0.25 * (et - ey)) / 0.003;
    pts.push({ P: Math.min(phi * P, Pmax) / 1000, M: Math.max(0, (phi * M) / 1e6) });
  }
  pts.push({ P: Pmax / 1000, M: 0 });
  return { pts, Pmax: Pmax / 1000, Pt: Pt / 1000 };
}

/** φMn available at axial load Pu (kN) from an interaction curve. */
export function mCapacity(pts: PMPoint[], Pu: number): number {
  let best = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k], q = pts[k + 1];
    const lo = Math.min(p.P, q.P), hi = Math.max(p.P, q.P);
    if (Pu >= lo && Pu <= hi && hi > lo) best = Math.max(best, p.M + ((q.M - p.M) * (Pu - p.P)) / (q.P - p.P));
  }
  return best;
}

const COLUMN_OPTIONS: [number, number][] = [[4, 16], [4, 20], [8, 16], [4, 25], [8, 20], [12, 16], [8, 25], [12, 20], [16, 20], [12, 25], [16, 25], [20, 25], [16, 28], [20, 28], [24, 28]];

export interface ColumnDemand {
  Pu: number; M3: number; M2: number; name: string;
  source?: { combo: string; member: string; station: number; order: 1 | 2 };
}
/** Section, materials and demands of one column (or a design group's members together). b, h mm. */
export interface ColumnInput { id: string; b: number; h: number; fc: number; fy: number; fys: number; demands: ColumnDemand[]; Vu: number;
  momentsIncludeMagnification?: boolean }

export function columnDemands(model: Model, a: AnalysisResult, id: string): ColumnInput {
  const lk = lookup(model);
  const mem = lk.member.get(id)!;
  const sec = lk.section.get(mem.section)!;
  const mat = lk.material.get(mem.material)!;
  const fc = mat.fc ?? 24, fy = mat.fy ?? 390, fys = mat.fys ?? 235;
  const b = (sec.shape?.b ?? 0.4) * 1000, h = (sec.shape?.h ?? 0.4) * 1000;
  const demands: ColumnDemand[] = [];
  let Vu = 0;
  for (const cb of model.combos) {
    if (cb.kind === 'service') continue;
    const r = a.combos[cb.id];
    if (!r) continue;
    const st: Stations = memberStations(model, r, id, 5, false);
    const order = a.secondOrder?.source === 'combo' && a.secondOrder.id === cb.id ? 2 : 1;
    for (const k of [0, st.s.length - 1]) demands.push({ Pu: -st.N[k], M3: Math.abs(st.M3[k]), M2: Math.abs(st.M2[k]), name: cb.name,
      source: { combo: cb.id, member: id, station: st.s[k], order } });
    Vu = Math.max(Vu, ...st.V2.map(Math.abs), ...st.V3.map(Math.abs));
  }
  return { id, b, h, fc, fy, fys, demands, Vu };
}

export function designColumn(model: Model, a: AnalysisResult, id: string): ColumnDesign {
  return designColumnSection(columnDemands(model, a, id));
}

/** Longitudinal bars (P–M interaction, both axes) and ties of a rectangular column. */
export function designColumnSection(inp: ColumnInput): ColumnDesign {
  const { id, b, h, fc, fy, fys, demands, Vu } = inp;
  const notes: string[] = [];
  const tieD = stirrupDia(fys);
  type Choice = { bars: Bars; ratio: number; curve3: PMPoint[]; curve2: PMPoint[]; critical?: ColumnDesign['critical'] };
  let chosen: Choice | null = null;
  let last: Choice | null = null;
  for (const [nt, db] of COLUMN_OPTIONS) {
    const As = nt * area(db);
    const rho = As / (b * h);
    if (rho < 0.01 - 1e-9) continue;
    if (rho > 0.06) break;
    const cc = 40 + tieD + db / 2;
    const lay = barLayout(b, h, nt, cc);
    const c3 = interaction(b, h, lay, area(db), fc, fy);
    const c2 = interaction(h, b, lay.map(([x, y]) => [y, x]), area(db), fc, fy);
    let worst = 0;
    let critical: ColumnDesign['critical'];
    for (const dm of demands) {
      const phiM3 = mCapacity(c3.pts, dm.Pu), phiM2 = mCapacity(c2.pts, dm.Pu);
      let r: number;
      if (dm.Pu > c3.Pmax) r = dm.Pu / c3.Pmax;
      else if (dm.Pu < c3.Pt) r = dm.Pu / c3.Pt;
      else {
        r = (phiM3 > 0 ? dm.M3 / phiM3 : dm.M3 > 0 ? 9 : 0) + (phiM2 > 0 ? dm.M2 / phiM2 : dm.M2 > 0 ? 9 : 0);
        r = Math.max(r, dm.Pu / c3.Pmax);
      }
      if (!critical || r > worst) {
        worst = r;
        critical = { ...dm, phiM3, phiM2, compressionLimit: c3.Pmax, tensionLimit: c3.Pt };
      }
    }
    last = { bars: { n: nt, d: db, layers: 1, As, label: `${nt}-DB${db}` }, ratio: worst, curve3: c3.pts, curve2: c2.pts, critical };
    if (worst <= 1) { chosen = last; break; }
  }
  let status: Status = 'ok';
  if (!chosen) {
    chosen = last ?? { bars: { n: 4, d: 16, layers: 1, As: 4 * area(16), label: '4-DB16' }, ratio: 9, curve3: [], curve2: [] };
    status = 'fail';
    notes.push('เหล็กยืนเกิน 6% แล้วยังไม่พอ ต้องขยายหน้าตัดเสา');
  }
  const s = floor25(Math.min(16 * chosen.bars.d, 48 * tieD, Math.min(b, h)));
  const Pmin = Math.max(0, Math.min(...demands.map((d) => d.Pu)));
  const dcol = Math.min(b, h) - 40 - tieD - chosen.bars.d / 2;
  const Vc = 0.17 * (1 + (Pmin * 1000) / (14 * b * h)) * Math.sqrt(fc) * Math.min(b, h) * dcol;
  const phiVn = (0.75 * (Vc + (2 * area(tieD) * fys * dcol) / s)) / 1000;
  if (Vu > phiVn) { status = 'fail'; notes.push(`แรงเฉือน ${Vu.toFixed(1)} kN เกินกำลัง ${phiVn.toFixed(1)} kN ต้องลดระยะเหล็กปลอก`); }
  notes.push('ปฏิสัมพันธ์แรงแกนกับการดัดสองแกนใช้สมการแบบเส้นตรง (α = 1)');
  if (!inp.momentsIncludeMagnification && demands.some((demand) => demand.source?.order !== 2)) {
    notes.push('ผลจากชุดแรงอันดับหนึ่งยังต้องตรวจความชะลูดและเลือกวิธีพิจารณาผลอันดับสอง');
  }
  const worst = demands.reduce((p, q) => (q.Pu > p.Pu ? q : p), demands[0] ?? { Pu: 0, M3: 0, M2: 0, name: '' });
  if (status === 'ok' && chosen.ratio > 1) status = 'fail';
  return {
    id, b, h, Pu: worst.Pu, Mu3: Math.max(...demands.map((d) => d.M3)), Mu2: Math.max(...demands.map((d) => d.M2)), Vu,
    bars: chosen.bars, rho: chosen.bars.As / (b * h), tie: stirrupName(fys), s, ratio: chosen.ratio, status, notes,
    curve3: chosen.curve3, curve2: chosen.curve2, governing: chosen.critical?.name ?? '', critical: chosen.critical,
  };
}

// ───────────────────────── Slabs (approximate) ─────────────────────────
export interface SlabDesign {
  id: string; type: SlabPanel['type']; story: string;
  lx: number; ly: number; t: number; tmin: number;
  wu: number;
  loadCombo?: string;
  oneWayShear?: { Vu: number; phiVc: number };
  short: { neg: number; pos: number; bars: string; barsNeg: string };
  long: { neg: number; pos: number; bars: string; barsNeg: string };
  status: Status; notes: string[];
}

function slabBars(MkNm: number, t: number, fc: number, fy: number, maxS: number) {
  const tmm = t * 1000;
  const db = tmm <= 120 ? 10 : 12;
  const d = tmm - 20 - db / 2;
  const f = flexureAs(MkNm, 1000, d, fc, fy);
  const As = Math.max(f.As || 0, 0.0018 * 1000 * tmm);
  const s = Math.max(75, Math.min(floor25((1000 * area(db)) / As), floor25(maxS)));
  return { label: `DB${db} @ ${s} mm`, ok: f.ok && (1000 * area(db)) / s >= As - 1e-8, d, provided: (1000 * area(db)) / s };
}

export function designSlab(model: Model, p: SlabPanel, code: ConcreteDesignCode = 'eit'): SlabDesign {
  const mat = model.materials[0];
  const fc = mat.fc ?? 24, fy = mat.fy ?? 390;
  const lx = p.x1 - p.x0, ly = p.y1 - p.y0;
  const factors = model.combos.filter((combo) => combo.kind === 'strength');
  const governing = factors.reduce<{ id: string; q: number } | undefined>((best, combo) => {
    const q = Object.entries(combo.factors).reduce((sum, [id, factor]) => sum + factor * slabLoadForCase(p, id), 0);
    return !best || q > best.q ? { id: combo.id, q } : best;
  }, undefined);
  const wu = governing ? Math.max(0, governing.q) : 1.2 * p.dead + 1.6 * p.live;
  if (p.type === 'post-tensioned' || p.postTensioned) {
    const unchecked = { neg: 0, pos: 0, bars: '—', barsNeg: '—' };
    return {
      id: p.id, type: p.type, story: p.story, lx, ly, t: p.thickness, tmin: Number.NaN, wu,
      loadCombo: governing?.id, short: unchecked, long: { ...unchecked }, status: 'warn',
      notes: ['พื้นโพสเทนชัน: ยังไม่ได้ตรวจแรงอัดล่วงหน้า แนวลวด การสูญเสียแรง และ punching shear'],
    };
  }
  const notes: string[] = ['วิธีประมาณ: แบ่งน้ำหนักแบบ Grashoff และสัมประสิทธิ์โมเมนต์แบบทางเดียว ใช้ตรวจเบื้องต้น จะแทนด้วย FEM แผ่นพื้นในเฟสถัดไป'];
  const beamB = (model.sections.find((s) => s.id === 'BEAM')?.shape?.b ?? 0.3);
  const hasExtraLoads = Object.keys(p.extraLoads ?? {}).length > 0;
  const unusedLoads = hasExtraLoads ? Object.keys(p.extraLoads ?? {}).filter((id) => !factors.some((combo) => combo.factors[id])) : [];
  let status: Status = unusedLoads.length ? 'warn' : 'ok';
  if (unusedLoads.length) notes.unshift(`ชุดกำลังไม่ได้รวมน้ำหนักพื้นกรณี ${unusedLoads.join(', ')}`);
  const coef = (c0: boolean, c1: boolean) => ({ pos: c0 && c1 ? 1 / 16 : c0 || c1 ? 1 / 14 : 1 / 8, neg: c0 || c1 ? 1 / 10 : 1 / 24 });
  const [cx0, cx1, cy0, cy1] = p.continuous;
  let short = { neg: 0, pos: 0, bars: '', barsNeg: '' }, long = { neg: 0, pos: 0, bars: '', barsNeg: '' };
  let tmin = 0.09;
  if (p.type === 'cantilever') {
    const c = Math.min(lx, ly);
    short.neg = (wu * c * c) / 2;
    tmin = c / 10;
  } else {
    const xShort = lx <= ly;
    const Ls = Math.min(lx, ly), Ll = Math.max(lx, ly);
    let ws = wu, wl = 0;
    if (p.type === 'two-way') { ws = (wu * Ll ** 4) / (Ls ** 4 + Ll ** 4); wl = wu - ws; }
    const cs = xShort ? coef(cx0, cx1) : coef(cy0, cy1);
    const cl = xShort ? coef(cy0, cy1) : coef(cx0, cx1);
    const spanS = p.type === 'one-way-x' ? lx : p.type === 'one-way-y' ? ly : Ls;
    short = { neg: cs.neg * ws * spanS ** 2, pos: cs.pos * ws * spanS ** 2, bars: '', barsNeg: '' };
    long = { neg: cl.neg * wl * Ll ** 2, pos: cl.pos * wl * Ll ** 2, bars: '', barsNeg: '' };
    if (p.type === 'two-way') {
      const ln = (Ll - beamB) * 1000;
      tmin = Math.max(0.09, (ln * (0.8 + fy / 1400)) / (36 + (9 * (Ll - beamB)) / (Ls - beamB)) / 1000);
    } else {
      const both = (p.type === 'one-way-x' ? cx0 && cx1 : cy0 && cy1), one = (p.type === 'one-way-x' ? cx0 || cx1 : cy0 || cy1);
      tmin = (spanS / (both ? 28 : one ? 24 : 20)) * (0.4 + fy / 700);
    }
    if (p.type === 'plank') notes.push('แผ่นพื้นสำเร็จรูป: ตรวจแผ่นตามผู้ผลิต ส่วน topping ใช้เหล็กตะแกรง ρ = 0.0018');
  }
  const maxS = (p.type === 'two-way' ? 2 : 3) * p.thickness * 1000;
  const sb = slabBars(short.pos, p.thickness, fc, fy, maxS), sn = slabBars(short.neg, p.thickness, fc, fy, maxS);
  const lb = slabBars(long.pos, p.thickness, fc, fy, maxS), ln2 = slabBars(long.neg, p.thickness, fc, fy, maxS);
  short.bars = sb.label; short.barsNeg = sn.label; long.bars = lb.label; long.barsNeg = ln2.label;
  if (!sb.ok || !sn.ok || !lb.ok || !ln2.ok) { status = 'fail'; notes.push('ความหนาพื้นหรือปริมาณเหล็กรับโมเมนต์ไม่พอ'); }
  if (p.thickness + 1e-9 < tmin && p.type !== 'plank') { if (status === 'ok') status = 'warn'; notes.push(`ความหนา ${(p.thickness * 100).toFixed(0)} cm น้อยกว่าค่าต่ำสุดเพื่อควบคุมการแอ่นตัว ${(tmin * 100).toFixed(1)} cm`); }
  let oneWayShear: SlabDesign['oneWayShear'];
  if (p.type === 'one-way-x' || p.type === 'one-way-y' || p.type === 'cantilever') {
    const span = p.type === 'one-way-x' ? lx : p.type === 'one-way-y' ? ly : Math.min(lx, ly);
    const continuous = p.type === 'one-way-x' ? cx0 || cx1 : cy0 || cy1;
    const Vu = wu * span * (p.type === 'cantilever' ? 1 : continuous ? 0.625 : 0.5);
    const d = Math.max(0, sn.d), rho = d > 0 ? Math.min(sb.provided, sn.provided) / (1000 * d) : 0;
    // ACI 318-19 Table 22.5.5.1(c), normal-weight concrete without shear reinforcement and with Nu = 0.
    const sizeFactor = Math.min(1, Math.sqrt(2 / (1 + 0.004 * d)));
    const vcFactor = code === 'aci' ? Math.min(0.42, 0.66 * sizeFactor * Math.cbrt(rho)) : 0.17;
    const phiVc = 0.75 * vcFactor * Math.sqrt(fc) * d;
    oneWayShear = { Vu, phiVc };
    if (Vu > phiVc) { status = 'fail'; notes.unshift('แรงเฉือนประมาณที่แนวรองรับเกินกำลังเฉือนของแถบพื้น 1 ม.'); }
  }
  return { id: p.id, type: p.type, story: p.story, lx, ly, t: p.thickness, tmin, wu, loadCombo: governing?.id, oneWayShear, short, long, status, notes };
}

// ───────────────────────── Footings ─────────────────────────
export interface FootingDesign {
  node: string;
  Ps: number; Pu: number;
  B: number; h: number; d: number;
  qu: number;
  punch: { Vu: number; phiVc: number };
  oneWay: { Vu: number; phiVc: number };
  Mu: number; bars: string;
  status: Status; notes: string[];
}

export function designFooting(model: Model, a: AnalysisResult, node: string): FootingDesign | null {
  const col = model.members.find((m) => m.kind === 'column' && m.i === node);
  if (!col) return null;
  const sec = model.sections.find((s) => s.id === col.section)!;
  const mat = model.materials[0];
  const S = model.combos.find((c) => c.kind === 'service');
  const Ps = S && a.combos[S.id]?.reactions[node] ? a.combos[S.id].reactions[node][2] : 0;
  let Pu = 0;
  for (const cb of model.combos) if (cb.kind !== 'service' && a.combos[cb.id]?.reactions[node]) Pu = Math.max(Pu, a.combos[cb.id].reactions[node][2]);
  return designFootingSection({ node, Ps, Pu, c: Math.max(sec.shape?.b ?? 0.4, sec.shape?.h ?? 0.4) * 1000, fc: mat.fc ?? 24, fy: mat.fy ?? 390, qa: model.meta?.qa ?? 150 });
}

/** Square isolated footing from service and factored column loads (kN); column size c in mm. */
export function designFootingSection(inp: { node: string; Ps: number; Pu: number; c: number; fc: number; fy: number; qa: number }): FootingDesign {
  const { node, Ps, Pu, c, fc, fy, qa } = inp;
  const notes: string[] = ['คิดเฉพาะแรงตามแนวดิ่ง ยังไม่รวมโมเมนต์ที่ฐานเสา'];
  const B = Math.max(1, Math.ceil(Math.sqrt((Ps * 1.1) / qa) / 0.05 - 1e-9) / 20);
  const Bmm = B * 1000;
  const qu = Pu / (B * B); // kN/m²
  let h = 300, d = 0, punch = { Vu: 0, phiVc: 0 }, one = { Vu: 0, phiVc: 0 };
  for (; h <= 2000; h += 50) {
    d = h - 75 - 16;
    const b0 = 4 * (c + d);
    const VuP = (Pu - (qu * ((c + d) / 1000) ** 2)) * 1000;
    const phiVcP = 0.75 * 0.33 * Math.sqrt(fc) * b0 * d;
    const Vu1 = qu * B * Math.max(0, B / 2 - c / 2000 - d / 1000) * 1000;
    const phiVc1 = 0.75 * 0.17 * Math.sqrt(fc) * Bmm * d;
    punch = { Vu: VuP / 1000, phiVc: phiVcP / 1000 };
    one = { Vu: Vu1 / 1000, phiVc: phiVc1 / 1000 };
    if (VuP <= phiVcP && Vu1 <= phiVc1) break;
  }
  const arm = B / 2 - c / 2000;
  const Mu = (qu * B * arm * arm) / 2;
  const f = flexureAs(Mu, Bmm, d, fc, fy);
  const As = Math.max(f.As || 0, 0.0018 * Bmm * h);
  const db = 16;
  const n = Math.max(4, Math.ceil(As / area(db)));
  const sp = floor25((Bmm - 150) / (n - 1));
  let status: Status = 'ok';
  if (B > 4) { status = 'warn'; notes.push('ฐานรากกว้างเกิน 4 m ควรพิจารณาฐานรากเสาเข็ม'); }
  if (h > 2000) { status = 'fail'; notes.push('ความหนาเกิน 2 m'); }
  return { node, Ps, Pu, B, h: h / 1000, d, qu, punch, oneWay: one, Mu, bars: `${n}-DB${db} @ ${sp} mm ทั้งสองทาง`, status, notes };
}

// ───────────────────────── Whole model ─────────────────────────
export interface DesignGroupResult {
  name: string;
  kind: 'beam' | 'column';
  members: string[];
  beam?: BeamDesign;
  column?: ColumnDesign;
}

export interface DesignSummary {
  code: ConcreteDesignCode;
  beams: BeamDesign[];
  columns: ColumnDesign[];
  slabs: SlabDesign[];
  footings: FootingDesign[];
  groups: DesignGroupResult[];
  ms: number;
}

/** One layout for every member of a design group: envelope of the members' demands. */
function designGroups(model: Model, a: AnalysisResult, beams: Map<string, BeamDesign>, columns: Map<string, ColumnDesign>): DesignGroupResult[] {
  const out: DesignGroupResult[] = [];
  const tees = new Set(model.sections.filter((section) => section.shape?.kind === 'tee').map((section) => section.id));
  const kindOf = new Map(model.members.filter((m) => !tees.has(m.section)).map((m) => [m.id, m.kind === 'column' ? 'column' : 'beam'] as const));
  for (const g of model.designGroups ?? []) {
    const ids = g.members.filter((id) => kindOf.has(id));
    if (!ids.length) continue;
    const kind = kindOf.get(ids[0])!;
    const same = ids.filter((id) => kindOf.get(id) === kind);
    const notes: string[] = [];
    if (g.members.some((id) => !kindOf.has(id) && model.members.some((member) => member.id === id && tees.has(member.section)))) {
      notes.push('กลุ่มมีหน้าตัดตัว T กำลังประเมินเฉพาะสมาชิกที่ใช้หน้าตัดรองรับการออกแบบ');
    }
    if (same.length < ids.length) notes.push('กลุ่มมีทั้งคานและเสา ออกแบบเฉพาะชนิดแรก');
    if (kind === 'beam') {
      const ins = same.map((id) => beamDemands(model, a, id));
      if (new Set(ins.map((x) => `${x.b}x${x.h}`)).size > 1) notes.push('หน้าตัดในกลุ่มไม่เท่ากัน ใช้หน้าตัดเล็กสุดคำนวณเบื้องต้น');
      if (new Set(ins.map((x) => [x.fc, x.fy, x.fys].join('/'))).size > 1) notes.push('กำลังวัสดุในกลุ่มต่างกัน ควรแยกกลุ่มและตรวจสมาชิกตามวัสดุจริง');
      const sec = ins.reduce((p, q) => (q.b * q.h < p.b * p.h ? q : p));
      const peak = (key: BeamCheck) => ins.reduce((p, q) => q[key] > p[key] ? q : p);
      const i = peak('mTopI'), j = peak('mTopJ');
      const neg = Math.max(i.mTopI, j.mTopJ);
      const end = i.mTopI >= j.mTopJ ? i.governing?.mTopI : j.governing?.mTopJ;
      const drift = (item: BeamInput) => item.L > 0 ? item.defl / item.L : 0;
      const deflBeam = ins.reduce((p, q) => drift(q) > drift(p) ? q : p);
      const governing: BeamGoverning = {
        mTopI: end, mTopJ: end, mTopMid: peak('mTopMid').governing?.mTopMid, mBot: peak('mBot').governing?.mBot,
        Vu: peak('Vu').governing?.Vu, Tu: peak('Tu').governing?.Tu, defl: deflBeam.governing?.defl,
      };
      const env: BeamInput = {
        ...sec, id: g.name, governing,
        L: Math.max(...ins.map((x) => x.L)),
        mTopI: neg, mTopJ: neg,
        mTopMid: Math.max(...ins.map((x) => x.mTopMid)),
        mBot: Math.max(...ins.map((x) => x.mBot)),
        Vu: Math.max(...ins.map((x) => x.Vu)),
        Tu: Math.max(...ins.map((x) => x.Tu)),
        defl: drift(deflBeam) * Math.max(...ins.map((x) => x.L)),
      };
      const d = designBeamSection(env);
      d.notes.push(...notes, `ออกแบบร่วม ${same.length} ชิ้น ใช้ค่ามากสุดของทุกชิ้น`);
      if (notes.length && d.status === 'ok') d.status = 'warn';
      d.mark = g.name;
      for (const id of same) beams.set(id, { ...d, id, mark: g.name });
      out.push({ name: g.name, kind, members: same, beam: d });
    } else {
      const ins = same.map((id) => columnDemands(model, a, id));
      if (new Set(ins.map((x) => `${x.b}x${x.h}`)).size > 1) notes.push('หน้าตัดในกลุ่มไม่เท่ากัน ใช้หน้าตัดเล็กสุดออกแบบ');
      const sec = ins.reduce((p, q) => (q.b * q.h < p.b * p.h ? q : p));
      const d = designColumnSection({ ...sec, id: g.name, demands: ins.flatMap((x) => x.demands.map((dm) => ({ ...dm, name: `${x.id}: ${dm.name}` }))), Vu: Math.max(...ins.map((x) => x.Vu)) });
      d.notes.push(...notes, `ออกแบบร่วม ${same.length} ชิ้น ใช้ค่ามากสุดของทุกชิ้น`);
      if (notes.length && d.status === 'ok') d.status = 'warn';
      d.mark = g.name;
      for (const id of same) columns.set(id, { ...d, id, mark: g.name });
      out.push({ name: g.name, kind, members: same, column: d });
    }
  }
  return out;
}

export function designAll(model: Model, a: AnalysisResult, code: ConcreteDesignCode = 'eit'): DesignSummary {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const grouped = new Set((model.designGroups ?? []).flatMap((g) => g.members));
  const beams = new Map<string, BeamDesign>();
  const columns = new Map<string, ColumnDesign>();
  const rect = new Set(model.sections.filter((s) => s.shape?.kind === 'rect').map((s) => s.id));
  for (const m of model.members) {
    if (grouped.has(m.id) || !rect.has(m.section)) continue;
    if (m.kind === 'column') columns.set(m.id, designColumn(model, a, m.id));
    else if (m.kind === 'beam') beams.set(m.id, designBeam(model, a, m.id));
  }
  const groups = designGroups(model, a, beams, columns);
  const order = (kind: string) => model.members.filter((m) => m.kind === kind).map((m) => m.id);
  const slabs = (model.meta?.slabs ?? []).map((p) => designSlab(model, p, code));
  const footings = model.supports.map((s) => designFooting(model, a, s.node)).filter((x): x is FootingDesign => !!x);
  return {
    code,
    beams: order('beam').map((id) => beams.get(id)).filter((x): x is BeamDesign => !!x),
    columns: order('column').map((id) => columns.get(id)).filter((x): x is ColumnDesign => !!x),
    slabs, footings, groups,
    ms: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0,
  };
}
