// Thai loading rules: live loads and wind pressures of the Ministerial Regulation on structural design B.E. 2566 (2023),
// wind per DPT 1311-50, and equivalent static seismic forces per DPT 1301/1302-61.
// Units: kN, m, kPa. 1 kg/m² = 0.00980665 kPa.

const KG = 0.00980665;

export interface LiveLoadItem { id: string; group: string; name: string; kg: number }

/** Minimum live loads, Ministerial Regulation B.E. 2566 clause 11 (kg/m²). */
export const LIVE_LOADS: LiveLoadItem[] = [
  { id: 'res-room', group: 'ที่อยู่อาศัย', name: 'บ้าน ห้องพัก ห้องนอน', kg: 200 },
  { id: 'res-hall', group: 'ที่อยู่อาศัย', name: 'โรงแรม อาคารชุด หอพัก: โถง บันได ทางเดิน', kg: 400 },
  { id: 'res-service', group: 'ที่อยู่อาศัย', name: 'โรงแรม อาคารชุด: ห้องอาหาร ครัว ซักรีด สโมสร', kg: 400 },
  { id: 'office', group: 'สำนักงาน พาณิชย์', name: 'สำนักงาน', kg: 250 },
  { id: 'office-hall', group: 'สำนักงาน พาณิชย์', name: 'ธนาคาร สำนักงาน: โถง บันได ทางเดิน', kg: 300 },
  { id: 'retail', group: 'สำนักงาน พาณิชย์', name: 'พื้นที่ขายปลีก', kg: 400 },
  { id: 'wholesale', group: 'สำนักงาน พาณิชย์', name: 'พื้นที่ขายส่ง โถงพาณิชย์', kg: 500 },
  { id: 'shophouse', group: 'สำนักงาน พาณิชย์', name: 'ห้องแถว ตึกแถว ส่วนพาณิชย์', kg: 300 },
  { id: 'storage', group: 'สำนักงาน พาณิชย์', name: 'ห้องเก็บเอกสาร พัสดุ ห้องคอมพิวเตอร์หลัก', kg: 500 },
  { id: 'class', group: 'สถานศึกษา', name: 'ห้องเรียน', kg: 250 },
  { id: 'lecture', group: 'สถานศึกษา', name: 'ห้องเรียนรวม ห้องบรรยาย ห้องปฏิบัติการ', kg: 300 },
  { id: 'edu-hall', group: 'สถานศึกษา', name: 'โถง บันได ทางเดิน', kg: 400 },
  { id: 'hosp-private', group: 'โรงพยาบาล', name: 'ห้องคนไข้พิเศษ', kg: 200 },
  { id: 'hosp-ward', group: 'โรงพยาบาล', name: 'ห้องคนไข้รวม ห้องผ่าตัด ห้องเอกซเรย์', kg: 300 },
  { id: 'hosp-hall', group: 'โรงพยาบาล', name: 'โถง บันได ทางเดิน', kg: 400 },
  { id: 'assembly-fixed', group: 'ชุมนุมคน', name: 'ห้องประชุม หอประชุม ที่นั่งยึดตรึง', kg: 300 },
  { id: 'assembly', group: 'ชุมนุมคน', name: 'ห้องประชุม หอประชุม ที่นั่งไม่ยึดตรึง', kg: 400 },
  { id: 'assembly-hall', group: 'ชุมนุมคน', name: 'โถง บันได ทางเดิน เวที', kg: 500 },
  { id: 'library-read', group: 'ชุมนุมคน', name: 'ห้องอ่านหนังสือ', kg: 300 },
  { id: 'library-stack', group: 'ชุมนุมคน', name: 'ห้องเก็บหนังสือ', kg: 600 },
  { id: 'sport', group: 'กีฬา พิพิธภัณฑ์', name: 'โรงกีฬา พิพิธภัณฑ์ หอศิลป์ อัฒจันทร์', kg: 500 },
  { id: 'industry', group: 'อุตสาหกรรม', name: 'โรงงาน คลังสินค้า', kg: 500 },
  { id: 'park-car', group: 'อื่น ๆ', name: 'ที่จอดรถยนต์ไม่เกิน 7 ที่นั่ง จักรยานยนต์', kg: 300 },
  { id: 'park-truck', group: 'อื่น ๆ', name: 'ที่จอดรถบรรทุกเปล่า รถโดยสาร', kg: 800 },
  { id: 'fire-stair', group: 'อื่น ๆ', name: 'บันไดหนีไฟ', kg: 400 },
  { id: 'roof', group: 'หลังคา', name: 'หลังคา', kg: 50 },
  { id: 'canopy', group: 'หลังคา', name: 'กันสาด หลังคาคอนกรีต', kg: 100 },
  { id: 'roof-deck', group: 'หลังคา', name: 'ดาดฟ้า', kg: 200 },
];

export const kgToKpa = (kg: number) => kg * KG;

/** Live load reduction of clause 13: the roof is not reduced, the floors below 10 %, 20 % … 50 %. */
export function liveLoadReduction(floorsBelowRoof: number): number {
  return Math.min(0.5, Math.max(0, floorsBelowRoof) * 0.1);
}

export type Terrain = 'urban' | 'open';

/** Minimum wind pressure of clause 17 (buildings up to 40 m, height ≤ 3 × narrowest width), kPa. */
export function ministerialWind(z: number, terrain: Terrain, publicLarge = false): number {
  const t = terrain === 'urban' ? [0.6, 0.8, 1.2] : [1.0, 1.2, 1.6];
  const p = z <= 10 ? t[0] : z <= 20 ? t[1] : t[2];
  return p * (publicLarge ? 1.15 : 1);
}

export type WindZone = '1' | '2' | '3' | '4A' | '4B';
/** Reference wind speed V50 (m/s) and typhoon factor of DPT 1311-50 table 2.2. */
export const WIND_ZONES: Record<WindZone, { V50: number; TF: number; label: string }> = {
  '1': { V50: 25, TF: 1.0, label: 'กลุ่ม 1 · V50 25 m/s' },
  '2': { V50: 27, TF: 1.0, label: 'กลุ่ม 2 · V50 27 m/s' },
  '3': { V50: 29, TF: 1.0, label: 'กลุ่ม 3 · V50 29 m/s' },
  '4A': { V50: 25, TF: 1.2, label: 'กลุ่ม 4A · V50 25 m/s · TF 1.2' },
  '4B': { V50: 25, TF: 1.08, label: 'กลุ่ม 4B · V50 25 m/s · TF 1.08' },
};

export interface Dpt1311Input { zone: WindZone; exposure: 'A' | 'B'; Iw: number }

/** Exposure factor Ce of DPT 1311-50 (A: open terrain, B: suburban / urban). */
export function windCe(z: number, exposure: 'A' | 'B'): number {
  return exposure === 'A' ? Math.max(0.9, (z / 10) ** 0.2) : Math.max(0.7, 0.7 * (z / 12) ** 0.3);
}

/**
 * Static procedure of DPT 1311-50 for the main wind-force resisting system:
 * p = Iw q Ce Cg Cp, q = ½ρV50²·TF, Cg = 2.0, Cp = +0.8 windward (Ce at z) and −0.5 leeward (Ce at H/2).
 */
export function dpt1311Pressure(z: number, H: number, o: Dpt1311Input) {
  const zn = WIND_ZONES[o.zone];
  const q = (0.5 * 1.25 * zn.V50 ** 2 * zn.TF) / 1000; // kPa
  const Cg = 2.0;
  const windward = o.Iw * q * windCe(Math.max(z, 0.1), o.exposure) * Cg * 0.8;
  const leeward = o.Iw * q * windCe(H / 2, o.exposure) * Cg * 0.5;
  return { q, windward, leeward, total: windward + leeward };
}

export type SiteClass = 'A' | 'B' | 'C' | 'D' | 'E';

const FA: Record<SiteClass, number[]> = { A: [0.8, 0.8, 0.8, 0.8, 0.8], B: [1, 1, 1, 1, 1], C: [1.2, 1.2, 1.1, 1.0, 1.0], D: [1.6, 1.4, 1.2, 1.1, 1.0], E: [2.5, 1.7, 1.2, 0.9, 0.9] };
const FV: Record<SiteClass, number[]> = { A: [0.8, 0.8, 0.8, 0.8, 0.8], B: [1, 1, 1, 1, 1], C: [1.7, 1.6, 1.5, 1.4, 1.3], D: [2.4, 2.0, 1.8, 1.6, 1.5], E: [3.5, 3.2, 2.8, 2.4, 2.4] };
const interp = (xs: number[], ys: number[], x: number) => {
  if (x <= xs[0]) return ys[0];
  for (let k = 1; k < xs.length; k++) if (x <= xs[k]) return ys[k - 1] + ((ys[k] - ys[k - 1]) * (x - xs[k - 1])) / (xs[k] - xs[k - 1]);
  return ys[ys.length - 1];
};

export const SEISMIC_SYSTEMS = {
  'rc-omf': { label: 'โครงต้านแรงดัด คสล. ธรรมดา (OMF)', R: 3, Cd: 2.5, Ct: 0.02 },
  'rc-imf': { label: 'โครงต้านแรงดัด คสล. ความเหนียวปานกลาง (IMF)', R: 5, Cd: 4.5, Ct: 0.02 },
  'rc-smf': { label: 'โครงต้านแรงดัด คสล. ความเหนียวพิเศษ (SMF)', R: 8, Cd: 5.5, Ct: 0.02 },
  'steel-omf': { label: 'โครงต้านแรงดัดเหล็ก ธรรมดา', R: 3.5, Cd: 3, Ct: 0.03 },
} as const;
export type SeismicSystem = keyof typeof SEISMIC_SYSTEMS;

export interface ThaiSeismicInput {
  /** Mapped spectral accelerations (g), or SDS/SD1 directly (Bangkok basin tables) when sds/sd1 are given */
  Ss: number;
  S1: number;
  site: SiteClass;
  Ie: number;
  system: SeismicSystem;
  sds?: number;
  sd1?: number;
}

/** Equivalent static coefficients of DPT 1301/1302-61 for a building of height H (m). */
export function thaiSeismic(inp: ThaiSeismicInput, H: number) {
  const sys = SEISMIC_SYSTEMS[inp.system];
  const Fa = interp([0.25, 0.5, 0.75, 1.0, 1.25], FA[inp.site], inp.Ss);
  const Fv = interp([0.1, 0.2, 0.3, 0.4, 0.5], FV[inp.site], inp.S1);
  const SDS = inp.sds ?? (2 / 3) * Fa * inp.Ss;
  const SD1 = inp.sd1 ?? (2 / 3) * Fv * inp.S1;
  const T = sys.Ct * H;
  const Ts = SDS > 0 ? SD1 / SDS : 0;
  const Sa = T <= Ts ? SDS : Math.min(SDS, SD1 / Math.max(T, 1e-6));
  const Cs = Math.max((Sa * inp.Ie) / sys.R, 0.01);
  const k = T <= 0.5 ? 1 : T >= 2.5 ? 2 : 1 + (T - 0.5) / 2;
  return { Fa, Fv, SDS, SD1, T, Ts, Sa, Cs, k, R: sys.R, Cd: sys.Cd, Ie: inp.Ie };
}
