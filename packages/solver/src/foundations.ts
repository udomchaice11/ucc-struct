// Pile caps (rigid cap, ACI 318-19 shear and flexure) and mat foundations (rigid method).
// Inputs kN, kN·m, m, MPa. Moments Mx about global X (varies pile load along y), My about global Y (along x).
import { flexureAs } from './design';

const area = (d: number) => (Math.PI * d * d) / 4;
type Status = 'ok' | 'warn' | 'fail';

/** Bars at a spacing (mm) for As (mm² per width Bmm). */
function barsFor(As: number, Bmm: number, sizes = [16, 20, 25]) {
  for (const db of sizes) {
    const n = Math.max(2, Math.ceil(As / area(db)));
    const s = Math.floor((Bmm - 150) / Math.max(1, n - 1) / 25) * 25;
    if (s >= 100) return { n, db, s, As: n * area(db), label: `${n}-DB${db} @ ${Math.min(s, 300)} mm` };
  }
  const db = sizes[sizes.length - 1];
  const n = Math.max(2, Math.ceil(As / area(db)));
  return { n, db, s: 100, As: n * area(db), label: `${n}-DB${db} (เกินระยะห่างขั้นต่ำ ต้องเพิ่มชั้น)` };
}

// ───────────────────────── Pile cap ─────────────────────────
export interface PileCapInput {
  id: string;
  /** Service and factored column loads */
  P: number; Mx: number; My: number;
  Pu: number; Mux: number; Muy: number;
  /** Column size along x and y, m */
  cx: number; cy: number;
  n: number;
  /** Pile diameter or side, m */
  D: number;
  /** Pile spacing (default 3D) and edge distance from pile centre (default D), m */
  s?: number;
  edge?: number;
  /** Allowable load per pile (service), kN; allowable uplift (positive number, default 0) */
  Pa: number;
  Pt?: number;
  fc: number; fy: number;
  /** Cap thickness, m (0 = choose) */
  t?: number;
}

export const defaultPileCap: PileCapInput = { id: 'F1', P: 1800, Mx: 40, My: 30, Pu: 2500, Mux: 55, Muy: 40, cx: 0.4, cy: 0.4, n: 4, D: 0.3, Pa: 500, fc: 24, fy: 390, t: 0 };

export function pileLayout(n: number, s: number): [number, number][] {
  const h = s / 2;
  switch (n) {
    case 1: return [[0, 0]];
    case 2: return [[-h, 0], [h, 0]];
    case 3: return [[-h, -s / (2 * Math.sqrt(3))], [h, -s / (2 * Math.sqrt(3))], [0, s / Math.sqrt(3)]];
    case 4: return [[-h, -h], [h, -h], [-h, h], [h, h]];
    case 5: { const c = s / Math.SQRT2; return [[-c, -c], [c, -c], [-c, c], [c, c], [0, 0]]; }
    case 6: return [[-s, -h], [0, -h], [s, -h], [-s, h], [0, h], [s, h]];
    case 7: return [[0, 0], ...Array.from({ length: 6 }, (_, k) => [s * Math.cos((k * Math.PI) / 3), s * Math.sin((k * Math.PI) / 3)] as [number, number])];
    case 8: return [-1.5, -0.5, 0.5, 1.5].flatMap((x) => [[x * s, -h], [x * s, h]] as [number, number][]);
    default: return [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [x * s, y * s] as [number, number]));
  }
}

export interface PileCapResult {
  input: PileCapInput;
  piles: { x: number; y: number; R: number; Ru: number }[];
  Bx: number; By: number; t: number; d: number;
  Wcap: number;
  Rmax: number; Rmin: number;
  punch: { Vu: number; phiVc: number; b0: number };
  shearX: { Vu: number; phiVc: number };
  shearY: { Vu: number; phiVc: number };
  Mx: number; My: number;
  barsX: string; barsY: string;
  status: Status;
  notes: string[];
}

export function designPileCap(inp: PileCapInput): PileCapResult {
  const n = Math.max(1, Math.min(9, Math.round(inp.n)));
  const s = inp.s ?? 3 * inp.D;
  const e = inp.edge ?? Math.max(inp.D, 0.3);
  const xy = pileLayout(n, s);
  const xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]);
  const Bx = Math.max(...xs) - Math.min(...xs) + 2 * e;
  const By = Math.max(...ys) - Math.min(...ys) + 2 * e;
  const notes: string[] = [];
  const Sx2 = ys.reduce((a, y) => a + y * y, 0), Sy2 = xs.reduce((a, x) => a + x * x, 0);
  const fcN = inp.fc;
  let t = inp.t && inp.t > 0 ? inp.t : Math.max(0.5, 2 * inp.D);
  let result: PileCapResult | null = null;
  for (let iter = 0; iter < 60; iter++) {
    const d = t - 0.075 - 0.1; // pile embedment 0.075 + bar centre
    const Wcap = 24 * Bx * By * t;
    const piles = xy.map(([x, y]) => ({
      x, y,
      R: (inp.P + Wcap) / n + (Sx2 > 0 ? (inp.Mx * y) / Sx2 : 0) + (Sy2 > 0 ? (inp.My * x) / Sy2 : 0),
      Ru: (inp.Pu + 1.2 * Wcap) / n + (Sx2 > 0 ? (inp.Mux * y) / Sx2 : 0) + (Sy2 > 0 ? (inp.Muy * x) / Sy2 : 0),
    }));
    // punching around the column, d/2 from its faces
    // a pile whose centre lies within D/2 of a critical section counts in proportion (ACI 318-19 13.4.2.5)
    const outside = (dist: number) => Math.max(0, Math.min(1, 0.5 + dist / inp.D));
    const px = inp.cx / 2 + d / 2, py = inp.cy / 2 + d / 2;
    const b0 = 2 * (inp.cx + d + inp.cy + d);
    const VuP = Math.max(0, piles.reduce((a, p) => a + p.Ru * outside(Math.max(Math.abs(p.x) - px, Math.abs(p.y) - py)), 0));
    const beta = Math.max(inp.cx, inp.cy) / Math.min(inp.cx, inp.cy);
    const vc = Math.min(0.33, 0.17 * (1 + 2 / beta), 0.083 * ((40 * d) / b0 + 2)) * Math.sqrt(fcN);
    const phiVcP = (0.75 * vc * b0 * d) * 1000;
    // one-way shear at d from each column face: piles whose centres lie beyond the section
    const shear = (dir: 'x' | 'y') => {
      const c = dir === 'x' ? inp.cx : inp.cy;
      const B = dir === 'x' ? By : Bx;
      const at = c / 2 + d;
      const Vu = Math.max(
        piles.reduce((a, p) => a + p.Ru * outside((dir === 'x' ? p.x : p.y) - at), 0),
        piles.reduce((a, p) => a + p.Ru * outside(-(dir === 'x' ? p.x : p.y) - at), 0),
      );
      return { Vu, phiVc: 0.75 * 0.17 * Math.sqrt(fcN) * B * d * 1000 };
    };
    const shearX = shear('x'), shearY = shear('y');
    // flexure at the column faces
    const moment = (dir: 'x' | 'y') => {
      const c = (dir === 'x' ? inp.cx : inp.cy) / 2;
      const arm = (p: { x: number; y: number }) => (dir === 'x' ? p.x : p.y);
      const pos = piles.filter((p) => arm(p) > c).reduce((a, p) => a + p.Ru * (arm(p) - c), 0);
      const neg = piles.filter((p) => arm(p) < -c).reduce((a, p) => a + p.Ru * (-arm(p) - c), 0);
      return Math.max(pos, neg, 0);
    };
    const Mx = moment('x'), My = moment('y');
    const ok = (VuP <= phiVcP || n === 1) && shearX.Vu <= shearX.phiVc && shearY.Vu <= shearY.phiVc;
    const Rmax = Math.max(...piles.map((p) => p.R)), Rmin = Math.min(...piles.map((p) => p.R));
    const steel = (M: number, B: number) => {
      const f = flexureAs(M, B * 1000, d * 1000, inp.fc, inp.fy);
      return barsFor(Math.max(f.As || 0, 0.0018 * B * 1000 * t * 1000), B * 1000).label;
    };
    result = {
      input: inp, piles, Bx, By, t, d, Wcap, Rmax, Rmin,
      punch: { Vu: VuP, phiVc: phiVcP, b0 }, shearX, shearY, Mx, My,
      barsX: steel(Mx, By), barsY: steel(My, Bx), status: 'ok', notes,
    };
    if (ok || (inp.t && inp.t > 0)) break;
    t = Math.round((t + 0.05) * 100) / 100;
  }
  const r = result!;
  if (r.Rmax > inp.Pa) { r.status = 'fail'; notes.push(`เสาเข็มรับ ${r.Rmax.toFixed(0)} kN เกิน ${inp.Pa} kN ต่อต้น เพิ่มจำนวนเข็มหรือขนาด`); }
  if (r.Rmin < -(inp.Pt ?? 0)) { r.status = 'fail'; notes.push(`เสาเข็มถูกถอน ${(-r.Rmin).toFixed(0)} kN เกินแรงถอนที่ยอมให้`); }
  if (r.punch.Vu > r.punch.phiVc && n > 1) { r.status = 'fail'; notes.push('แรงเฉือนทะลุเกินกำลัง เพิ่มความหนา'); }
  if (r.shearX.Vu > r.shearX.phiVc || r.shearY.Vu > r.shearY.phiVc) { r.status = 'fail'; notes.push('แรงเฉือนทางเดียวเกินกำลัง เพิ่มความหนา'); }
  if (n >= 2 && r.punch.Vu < 0.05 * inp.Pu) notes.push('เข็มอยู่ภายในเส้นวิกฤตของแรงเฉือนทะลุ ฐานรากทำงานแบบ deep member ควรตรวจเพิ่มด้วย strut-and-tie');
  notes.push('สมมติฐานฐานรากแข็ง แรงในเข็มแปรผันเชิงเส้นตามระยะ');
  return r;
}

// ───────────────────────── Mat foundation ─────────────────────────
export interface MatColumn { id: string; x: number; y: number; P: number; Pu: number; c: number }
export interface MatInput {
  id: string;
  /** Mat extents, m (origin at the lower-left corner) */
  Lx: number; Ly: number;
  t: number;
  columns: MatColumn[];
  qa: number;
  fc: number; fy: number;
}

export const defaultMat: MatInput = {
  id: 'MAT1', Lx: 13, Ly: 11, t: 0.8, qa: 150, fc: 28, fy: 390,
  columns: [0.5, 6.5, 12.5].flatMap((x, i) => [0.5, 5.5, 10.5].map((y, j) => ({ id: `C${i + 1}${j + 1}`, x, y, P: i === 1 && j === 1 ? 2400 : (i === 1 || j === 1) ? 1600 : 1000, Pu: 0, c: 0.5 }))).map((c) => ({ ...c, Pu: c.P * 1.45 })),
};

export interface MatResult {
  input: MatInput;
  W: number; R: number; ex: number; ey: number;
  q: { corner: string; q: number }[];
  qmax: number; qmin: number;
  qu: number;
  punch: { id: string; Vu: number; phiVc: number; b0: number; where: string }[];
  Mx: number; My: number;
  barsX: string; barsY: string;
  status: Status;
  notes: string[];
}

/** Rigid mat: linear soil pressure from the load resultant; punching at each column; strip moments ≈ qu·l²/10. */
export function designMat(inp: MatInput): MatResult {
  const notes: string[] = [];
  const A = inp.Lx * inp.Ly;
  const W = 24 * A * inp.t;
  const P = inp.columns.reduce((a, c) => a + c.P, 0);
  const R = P + W;
  const xr = (inp.columns.reduce((a, c) => a + c.P * c.x, 0) + (W * inp.Lx) / 2) / R;
  const yr = (inp.columns.reduce((a, c) => a + c.P * c.y, 0) + (W * inp.Ly) / 2) / R;
  const ex = xr - inp.Lx / 2, ey = yr - inp.Ly / 2;
  const Iy = (inp.Ly * inp.Lx ** 3) / 12, Ix = (inp.Lx * inp.Ly ** 3) / 12;
  const qAt = (x: number, y: number) => R / A + (R * ex * (x - inp.Lx / 2)) / Iy + (R * ey * (y - inp.Ly / 2)) / Ix;
  const q = [['ซ้ายล่าง', 0, 0], ['ขวาล่าง', inp.Lx, 0], ['ซ้ายบน', 0, inp.Ly], ['ขวาบน', inp.Lx, inp.Ly]].map(([n, x, y]) => ({ corner: n as string, q: qAt(x as number, y as number) }));
  const qmax = Math.max(...q.map((v) => v.q)), qmin = Math.min(...q.map((v) => v.q));
  const Pu = inp.columns.reduce((a, c) => a + c.Pu, 0);
  const qu = (Pu + 1.2 * W) / A;
  const d = inp.t - 0.075 - 0.025;
  const punch = inp.columns.map((c) => {
    const hx = c.c / 2 + d / 2;
    const left = Math.min(hx, c.x), right = Math.min(hx, inp.Lx - c.x), bot = Math.min(hx, c.y), top = Math.min(hx, inp.Ly - c.y);
    const edges = [left < hx, right < hx, bot < hx, top < hx].filter(Boolean).length;
    const sides = [left + right, bot + top];
    const b0 = (left < hx ? 0 : sides[1]) + (right < hx ? 0 : sides[1]) + (bot < hx ? 0 : sides[0]) + (top < hx ? 0 : sides[0]);
    const Ain = sides[0] * sides[1];
    const alpha = edges === 0 ? 40 : edges === 1 ? 30 : 20;
    const vc = Math.min(0.33, 0.083 * ((alpha * d) / b0 + 2)) * Math.sqrt(inp.fc);
    return { id: c.id, Vu: c.Pu - qu * Ain, phiVc: 0.75 * vc * b0 * d * 1000, b0, where: edges === 0 ? 'ภายใน' : edges === 1 ? 'ริมขอบ' : 'มุม' };
  });
  // strip moments per metre: spans between column lines and the cantilever beyond the outer line
  const lines = (vals: number[], L: number) => {
    const u = [...new Set(vals.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
    let span = 0;
    for (let k = 1; k < u.length; k++) span = Math.max(span, u[k] - u[k - 1]);
    const cant = Math.max(u[0] ?? 0, L - (u[u.length - 1] ?? L));
    return Math.max((qu * span * span) / 10, (qu * cant * cant) / 2);
  };
  const Mx = lines(inp.columns.map((c) => c.x), inp.Lx);
  const My = lines(inp.columns.map((c) => c.y), inp.Ly);
  const steel = (M: number) => {
    const f = flexureAs(M, 1000, d * 1000, inp.fc, inp.fy);
    const As = Math.max(f.As || 0, 0.0018 * 1000 * inp.t * 1000);
    for (const db of [16, 20, 25, 28]) {
      const s = Math.floor(((1000 * area(db)) / As) / 25) * 25;
      if (s >= 100) return `DB${db} @ ${Math.min(s, 300)} mm บนและล่าง`;
    }
    return 'เหล็กเกิน DB28 @ 100 mm เพิ่มความหนา';
  };
  let status: Status = 'ok';
  if (qmax > inp.qa) { status = 'fail'; notes.push(`แรงดันดิน ${qmax.toFixed(0)} kPa เกิน ${inp.qa} kPa ขยายฐานรากหรือใช้เสาเข็ม`); }
  if (qmin < 0) { status = 'fail'; notes.push('มีแรงดันดินติดลบ (ฐานรากยก) ปรับตำแหน่งฐานรากให้ตรงกับแรงลัพธ์'); }
  if (punch.some((p) => p.Vu > p.phiVc)) { status = 'fail'; notes.push(`แรงเฉือนทะลุเกินที่ ${punch.filter((p) => p.Vu > p.phiVc).map((p) => p.id).join(', ')} เพิ่มความหนาหรือทำ drop panel`); }
  notes.push('วิธีฐานรากแข็ง (rigid method) แรงดันดินเชิงเส้น โมเมนต์แถบประมาณ quL²/10 ควรตรวจด้วยแผ่นบนฐานรากยืดหยุ่นเมื่อช่วงเสาไม่สม่ำเสมอ');
  return { input: inp, W, R, ex, ey, q, qmax, qmin, qu, punch, Mx, My, barsX: steel(Mx), barsY: steel(My), status, notes };
}
