// Precast load-bearing wall panels (panel cutting, axial/out-of-plane, joints, sleeves, lifting) and stair flights.
// ACI 318-19 strength design: simplified wall method §11.5.3, shear friction §22.9, bearing §22.8.
import { flexureAs, phiMn, type Status } from './design';

const area = (d: number) => (Math.PI * d * d) / 4;
const floor25 = (v: number) => Math.max(75, Math.floor(v / 25) * 25);

export interface Opening { x: number; w: number; sill: number; h: number }

export interface PrecastWallInput {
  name: string;
  /** Wall length along its line, m */
  length: number;
  /** Story heights bottom → top, m */
  storyHeights: number[];
  /** Panel thickness, m */
  t: number;
  /** Largest panel width for transport and crane, m */
  maxPanelWidth: number;
  /** Narrowest pier allowed beside an opening or panel edge, m */
  minPier: number;
  /** Vertical joint width and horizontal grout bed, m */
  jointV: number;
  jointH: number;
  /** Openings repeated on every story (x from the wall start), m */
  openings: Opening[];
  fc: number; fy: number; fcGrout: number;
  /** Floor and roof line loads on the wall, kN/m */
  floorDL: number; floorLL: number; roofDL: number; roofLL: number;
  /** Out-of-plane pressure (ultimate), kN/m² */
  windP: number;
  /** Factored in-plane story shear carried by this wall, kN, bottom → top */
  storyShear: number[];
  /** Safe working load of one lifting insert, kN; crane limit, tonnes */
  liftSWL: number;
  craneT: number;
  /** Roughened joint faces (μ = 1.0) or as-cast (μ = 0.6) */
  roughened: boolean;
  /** Splice sleeve bar diameter, mm */
  sleeveBar: number;
}

export const defaultPrecastWall: PrecastWallInput = {
  name: 'W1', length: 8.4, storyHeights: [3.0, 3.0, 3.0, 3.0], t: 0.16, maxPanelWidth: 3.0, minPier: 0.4, jointV: 0.02, jointH: 0.02,
  openings: [{ x: 1.2, w: 0.9, sill: 0, h: 2.1 }, { x: 5.4, w: 1.2, sill: 0.9, h: 1.2 }],
  fc: 35, fy: 390, fcGrout: 45, floorDL: 12, floorLL: 6, roofDL: 9, roofLL: 3, windP: 1.2, storyShear: [180, 140, 90, 40],
  liftSWL: 25, craneT: 8, roughened: false, sleeveBar: 16,
};

export interface PanelResult {
  id: string; story: number; x0: number; x1: number; width: number; height: number;
  openings: Opening[];
  netWidth: number;
  weight: number; tonnes: number;
  Pu: number; phiPn: number;
  Mu: number; phiMn: number;
  ratio: number;
  vertBars: string; horzBars: string;
  Vu: number; sleeves: number; phiVnJoint: number;
  inserts: number;
  status: Status; notes: string[];
}

export interface PrecastWallResult {
  input: PrecastWallInput;
  cuts: number[];
  panels: PanelResult[];
  /** Vertical joint: shear per joint height and loop bars */
  vJoint: { q: number; V: number; Avf: number; loops: string };
  /** Overturning tension at the wall ends (first story) and sleeves for it */
  overturning: { Mu: number; T: number; As: number; endSleeves: number };
  bearing: { Pu: number; phiBn: number; length: number };
  status: Status;
  notes: string[];
}

/** Cut positions along the wall: balanced panels, never through an opening or a pier narrower than minPier. */
export function cutPanels(L: number, maxW: number, openings: Opening[], minPier: number): { cuts: number[]; error?: string } {
  const bad = (x: number) => openings.some((o) => x > o.x - minPier - 1e-9 && x < o.x + o.w + minPier + 1e-9);
  const minPanel = Math.max(0.6, minPier * 2);
  for (let n = Math.max(1, Math.ceil(L / maxW)); n <= Math.ceil(L / minPanel); n++) {
    const cuts = [0];
    let ok = true;
    for (let k = 1; k < n; k++) {
      const ideal = (k * L) / n;
      let best: number | null = null;
      for (let d = 0; d <= maxW; d += 0.05) {
        for (const x of [ideal - d, ideal + d]) {
          const xr = Math.round(x * 20) / 20;
          if (xr <= cuts[cuts.length - 1] + minPanel - 1e-9 || xr >= L - minPanel + 1e-9 || bad(xr)) continue;
          if (xr - cuts[cuts.length - 1] > maxW + 1e-9) continue;
          best = xr;
          break;
        }
        if (best !== null) break;
      }
      if (best === null) { ok = false; break; }
      cuts.push(best);
    }
    cuts.push(L);
    if (ok && cuts.every((c, k) => k === 0 || c - cuts[k - 1] <= maxW + 1e-9)) return { cuts };
  }
  return { cuts: [0, L], error: 'ตัดแผ่นให้แคบกว่าความกว้างสูงสุดไม่ได้ เพราะช่องเปิดอยู่ชิดกันเกินไป ลดขนาดช่องเปิดหรือเพิ่มความกว้างแผ่น' };
}

export function designPrecastWall(inp: PrecastWallInput): PrecastWallResult {
  const notes: string[] = [];
  const { length: L, t, fc, fy } = inp;
  const ns = inp.storyHeights.length;
  const { cuts, error } = cutPanels(L, inp.maxPanelWidth, inp.openings, inp.minPier);
  if (error) notes.push(error);
  const mu = inp.roughened ? 1.0 : 0.6;
  const gamma = 24;
  const panels: PanelResult[] = [];
  // self weight per metre of wall per story (net of openings, averaged along the wall)
  const openArea = inp.openings.reduce((s, o) => s + o.w * o.h, 0);
  const selfLine = inp.storyHeights.map((h) => (gamma * t * (L * (h - inp.jointH) - openArea)) / L);
  const above = (k: number) => {
    // floors carried by the story-k panels: every level from k+1 up (the top one is the roof)
    let D = 0, Lv = 0;
    for (let j = k; j < ns; j++) {
      const roof = j === ns - 1;
      D += (roof ? inp.roofDL : inp.floorDL) + selfLine[j];
      Lv += roof ? inp.roofLL : inp.floorLL;
    }
    return { D, L: Lv };
  };
  const tmm = t * 1000;
  const db = tmm >= 180 ? 12 : 10;
  const layers = tmm >= 200 ? 2 : 1;
  const dEff = layers === 2 ? tmm - 30 - db / 2 : tmm / 2;
  // minimum reinforcement (ACI 318-19 11.6.1, bars ≤ DB16): ρl 0.0012, ρt 0.0020
  const asV = Math.max(0.0012 * 1000 * tmm, 0) / layers;
  const sV = floor25(Math.min((1000 * area(db)) / asV, 3 * tmm, 450));
  const asH = (0.002 * 1000 * tmm) / layers;
  const sH = floor25(Math.min((1000 * area(db)) / asH, 3 * tmm, 450));
  const vertBars = `${layers === 2 ? '2 ชั้น ' : ''}DB${db} @ ${sV} mm`;
  const horzBars = `${layers === 2 ? '2 ชั้น ' : ''}DB${db} @ ${sH} mm`;
  const AsV_perm = ((1000 * area(db)) / sV) * (layers === 2 ? 1 : 1); // tension face only
  let worst: Status = 'ok';
  for (let k = 0; k < ns; k++) {
    const h = inp.storyHeights[k] - inp.jointH;
    const lc = inp.storyHeights[k];
    const { D, L: Lv } = above(k);
    for (let p = 0; p < cuts.length - 1; p++) {
      const x0 = cuts[p] + (p > 0 ? inp.jointV / 2 : 0), x1 = cuts[p + 1] - (p < cuts.length - 2 ? inp.jointV / 2 : 0);
      const width = x1 - x0;
      const ops = inp.openings.filter((o) => o.x >= cuts[p] - 1e-9 && o.x + o.w <= cuts[p + 1] + 1e-9).map((o) => ({ ...o, x: o.x - x0 }));
      const net = width - ops.reduce((s, o) => s + o.w, 0);
      const pnotes: string[] = [];
      const Wkn = gamma * t * (width * h - ops.reduce((s, o) => s + o.w * Math.min(o.h, h - o.sill), 0));
      const tonnes = Wkn / 9.80665;
      const Pu = Math.max(1.4 * D, 1.2 * D + 1.6 * Lv) * width;
      const Ag = t * net * 1e6; // mm²
      const slender = 1 - ((1.0 * lc * 1000) / (32 * tmm)) ** 2;
      const phiPn = (0.65 * 0.55 * fc * Ag * Math.max(slender, 0)) / 1000;
      if (slender <= 0 || lc * 1000 / tmm > 30) pnotes.push(`ผนังชะลูด lc/t = ${((lc * 1000) / tmm).toFixed(0)} เกิน 30 ใช้วิธีอย่างง่ายไม่ได้`);
      // out of plane: wind on the full panel width carried by the net piers, plus floor eccentricity t/6
      const wu = inp.windP * width;
      const ecc = (t / 6) * ((inp.floorDL * 1.2 + inp.floorLL * 1.6) * width);
      const Mu = (wu * lc * lc) / 8 + ecc / 2;
      const bNet = net * 1000;
      const As = (AsV_perm * net);
      const phiMnV = phiMn(As, bNet, dEff, fc, fy);
      const need = flexureAs(Mu, bNet, dEff, fc, fy);
      let ratio = Pu / phiPn + (phiMnV > 0 ? Mu / phiMnV : 9);
      if (!need.ok) pnotes.push(need.msg);
      // horizontal joint: in-plane shear share by width, shear friction with grouted sleeves
      const Vu = (inp.storyShear[k] ?? 0) * (width / L);
      const Nmin = 0.9 * D * width;
      const Ab = area(inp.sleeveBar);
      const sleevesReq = Math.max(0, ((Vu / (0.75 * mu)) - Nmin) * 1000 / (Ab * fy));
      const sleeves = Math.max(2, Math.ceil(sleevesReq));
      const phiVnJoint = 0.75 * mu * (sleeves * Ab * fy / 1000 + Nmin);
      const vmax = 0.75 * Math.min(0.2 * Math.min(fc, inp.fcGrout), 3.3 + 0.08 * Math.min(fc, inp.fcGrout), 11) * tmm * net * 1000 / 1000;
      if (Vu > vmax) pnotes.push(`แรงเฉือนที่รอยต่อแนวนอน ${Vu.toFixed(0)} kN เกินขีดจำกัดของ shear friction ${vmax.toFixed(0)} kN`);
      ratio = Math.max(ratio, Vu / phiVnJoint);
      // lifting: inserts for 1.5 × weight (stripping and dynamic), at least 2
      const inserts = Math.max(2, Math.ceil((1.5 * Wkn) / inp.liftSWL));
      if (tonnes > inp.craneT) pnotes.push(`แผ่นหนัก ${tonnes.toFixed(1)} t เกินพิกัดเครน ${inp.craneT} t ลดความกว้างแผ่น`);
      if (net < inp.minPier) pnotes.push('ส่วนทึบของแผ่นแคบเกินไป');
      let status: Status = ratio > 1 || !need.ok || net < inp.minPier ? 'fail' : pnotes.length ? 'warn' : 'ok';
      if (slender <= 0) status = 'fail';
      if (status === 'fail') worst = 'fail'; else if (status === 'warn' && worst === 'ok') worst = 'warn';
      panels.push({
        id: `${inp.name}-${k + 1}${String.fromCharCode(65 + p)}`, story: k + 1, x0, x1, width, height: h, openings: ops, netWidth: net,
        weight: Wkn, tonnes, Pu, phiPn, Mu, phiMn: phiMnV, ratio, vertBars, horzBars, Vu, sleeves, phiVnJoint, inserts, status, notes: pnotes,
      });
    }
  }
  // vertical joint: complementary shear flow of the first story, q = V / L, carried by loop bars across the joint
  const V1 = inp.storyShear[0] ?? 0;
  const q = V1 / L;
  const Vj = q * inp.storyHeights[0];
  const loopBar = 12;
  const Avf = (Vj * 1000) / (0.75 * mu * fy);
  const nLoops = Math.max(4, Math.ceil(Avf / (2 * area(loopBar))));
  const loops = `ห่วง DB${loopBar} คู่ @ ${floor25(Math.min(600, (inp.storyHeights[0] * 1000) / nLoops))} mm + เหล็กแกน DB12 ในรอยต่อ`;
  // overturning of the whole wall at the base
  let Mu = 0, z = 0;
  const lv: number[] = [];
  inp.storyHeights.forEach((h) => { z += h; lv.push(z); });
  const Fs = inp.storyShear.map((v, k) => v - (inp.storyShear[k + 1] ?? 0));
  Fs.forEach((F, k) => { Mu += F * lv[k]; });
  const D0 = above(0).D * L;
  const T = Math.max(0, Mu / (0.8 * L) - 0.9 * D0 / 2);
  const AsT = (T * 1000) / (0.9 * fy);
  const endSleeves = Math.max(2, Math.ceil(AsT / area(inp.sleeveBar)));
  // floor bearing on the panel top (95 mm bearing strip)
  const bearingLen = 0.095;
  const PuB = 1.2 * inp.floorDL + 1.6 * inp.floorLL;
  const phiBn = (0.65 * 0.85 * fc * bearingLen * 1000 * 1000) / 1000;
  if (PuB > phiBn) { notes.push('แรงแบกทานของพื้นบนผนังเกินกำลัง'); worst = 'fail'; }
  notes.push('วิธีผนังอย่างง่าย ACI 318-19 §11.5.3 (k = 1.0, ปลายบนล่างยึดไม่ให้เคลื่อนที่) ใช้ได้เมื่อแรงลัพธ์อยู่ใน h/6 · รวมแรงอัดกับโมเมนต์แบบเส้นตรง (อนุรักษ์)');
  notes.push(`รอยต่อแนวนอน: shear friction μ = ${mu} (${inp.roughened ? 'ผิวทำหยาบ' : 'ผิวเรียบหล่อชิด'}) φ = 0.75 · grout f'c ${inp.fcGrout} MPa หนา ${inp.jointH * 1000} mm`);
  return { input: inp, cuts, panels, vJoint: { q, V: Vj, Avf, loops }, overturning: { Mu, T, As: AsT, endSleeves }, bearing: { Pu: PuB, phiBn, length: bearingLen }, status: worst, notes };
}

export interface StairInput {
  name: string;
  /** Horizontal span between supports, m */
  span: number;
  /** Flight width, m */
  width: number;
  riser: number; tread: number;
  /** Waist slab thickness (perpendicular), m */
  t: number;
  finish: number; ll: number;
  fc: number; fy: number;
  /** Both ends continuous into landings/beams (M = wL²/10) or simply supported (wL²/8) */
  continuous: boolean;
}

export const defaultStair: StairInput = { name: 'ST1', span: 3.6, width: 1.2, riser: 0.17, tread: 0.25, t: 0.15, finish: 1.0, ll: 3.0, fc: 24, fy: 390, continuous: false };

export interface StairResult {
  input: StairInput;
  cos: number; dl: number; wu: number; Mu: number; Vu: number; phiVc: number;
  main: string; dist: string; As: number; d: number;
  defl: { ratio: number; limit: number };
  reaction: { D: number; L: number };
  status: Status; notes: string[];
}

/** Stair flight designed as an inclined one-way slab per metre width. */
export function designStair(s: StairInput): StairResult {
  const cos = s.tread / Math.hypot(s.tread, s.riser);
  const dl = 24 * (s.t / cos + s.riser / 2) + s.finish;
  const wu = 1.2 * dl + 1.6 * s.ll;
  const Mu = (wu * s.span ** 2) / (s.continuous ? 10 : 8);
  const Vu = (wu * s.span) / 2;
  const tmm = s.t * 1000;
  const db = tmm >= 150 ? 12 : 10;
  const d = tmm - 20 - db / 2;
  const f = flexureAs(Mu, 1000, d, s.fc, s.fy);
  const As = Math.max(f.As || 0, 0.0018 * 1000 * tmm);
  const sp = floor25(Math.min((1000 * area(db)) / As, 3 * tmm, 450));
  const ds = 10;
  const sd = floor25(Math.min((1000 * area(ds)) / (0.0018 * 1000 * tmm), 5 * tmm, 450));
  const phiVc = (0.75 * 0.17 * Math.sqrt(s.fc) * 1000 * d) / 1000;
  const notes: string[] = [];
  let status: Status = 'ok';
  if (!f.ok) { status = 'fail'; notes.push(f.msg); }
  if (Vu > phiVc) { status = 'fail'; notes.push('แรงเฉือนเกินกำลังคอนกรีต เพิ่มความหนาท้องบันได'); }
  const limit = s.continuous ? 24 : 20;
  const ratio = (s.span / cos) / s.t;
  if (ratio > limit * (0.4 + s.fy / 700)) { if (status === 'ok') status = 'warn'; notes.push(`L/t = ${ratio.toFixed(1)} เกินค่าที่ไม่ต้องตรวจการแอ่นตัว (${(limit * (0.4 + s.fy / 700)).toFixed(1)})`); }
  return {
    input: s, cos, dl, wu, Mu, Vu, phiVc, As, d,
    main: `DB${db} @ ${sp} mm`, dist: `DB${ds} @ ${sd} mm`,
    defl: { ratio, limit: limit * (0.4 + s.fy / 700) },
    reaction: { D: (dl * s.span) / 2, L: (s.ll * s.span) / 2 },
    status, notes,
  };
}
