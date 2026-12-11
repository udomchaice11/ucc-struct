import { useMemo, useState, type ReactNode } from 'react';
import { Printer, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { checkBeamSeismic, checkColumnHoops, checkColumnJoint, checkColumnSeismicShear, checkPtService, checkPunching, checkSteelI, modelPunching,
  type AnalysisResult, type BeamSeismicInput, type ColumnHoopInput, type ColumnJointInput, type ColumnSeismicShearInput, type Model, type PtServiceInput, type PunchingInput, type SteelIInput } from '@udomstr/solver';
import FloatWin from './FloatWin';
import { SelectField } from './Fields';
import './EngineeringChecks.css';

type Lang = 'th' | 'en';
type Units = 'kN' | 'tf' | 'kgf';
type Kind = 'punching' | 'pt' | 'steel' | 'beam' | 'joint' | 'hoops' | 'columnShear';
type Dimension = 'mm' | 'm' | 'mm²' | 'mm³' | 'mm⁴' | 'mm⁶' | 'MPa' | 'kN' | 'kN·m' | '';
type Text = readonly [string, string];
type Field<T> = readonly [keyof T & string, Text, Dimension];
type Row = { label: Text | string; equation: string; substitution: string; result: string; limit: string; ratio?: number };
const tr = (t: Text, lang: Lang) => t[lang === 'th' ? 0 : 1];
const kinds: Record<Kind, Text> = {
  punching: ['แรงเฉือนทะลุ', 'Punching shear'], pt: ['พื้น PT ช่วงใช้งาน', 'PT service'], steel: ['โครงเหล็ก', 'Steel frame'],
  beam: ['เฉือนและปลอกคาน', 'Beam shear and hoops'], joint: ['เสาแข็ง–คานอ่อน', 'Strong column–weak beam'], hoops: ['ปลอกเสา', 'Column hoops'], columnShear: ['แรงเฉือนเสา SMF', 'SMF column shear'],
};
const codes: Record<Kind, string> = {
  punching: 'ACI 318-19 §§8.4.4, 22.6', pt: 'ACI 318-19 §§8.3.4, 24.5.2', steel: 'AISC 360-22 §§B4, D2, E3/E4, F2/F6, G2, H1',
  beam: 'มยผ. / DPT 1301/1302-61 §§5.2.7–5.2.8', joint: 'มยผ. / DPT 1301/1302-61 §5.2.9.2', hoops: 'มยผ. / DPT 1301/1302-61 §§5.2.7.4, 5.2.9.4', columnShear: 'มยผ. / DPT 1301/1302-61 §5.2.9.5',
};
const scopes: Record<Kind, Text> = {
  punching: ['เสาสี่เหลี่ยมคอนกรีตน้ำหนักปกติ พิจารณาแรงและโมเมนต์ที่กระทำร่วมกัน เสาริมหรือมุมให้ขอบพื้นชิดหน้าเสาด้าน −X หรือ −X และ −Y ตามลำดับ ใช้กำลังคอนกรีตล้วนและต้องมีเหล็กถ่ายโมเมนต์โดยการดัดตามสัดส่วน γf',
    'Normalweight concrete, rectangular supports, concurrent actions. A flush free edge is on −X for an edge column and on −X and −Y for a corner. Concrete-only resistance. Provide slab flexural transfer reinforcement for the γf share.'],
  pt: ['แถบพื้นสองทางสี่เหลี่ยม Class U หลังสูญเสียแรงอัด ใช้โมเมนต์ช่วงใช้งานรวมโมเมนต์รองจากแรงอัดแล้ว',
    'Rectangular Class U two-way slab strip after prestress losses. Use service moments that include secondary prestress moments.'],
  steel: ['เหล็กรีดร้อนรูปตัวไอสมมาตรสองแกน ปีกและเอวอยู่ในขอบเขตที่รองรับ หน้าตัดเต็มไม่มีรู โหลดผ่านศูนย์กลางหน้าตัด ตรวจแรงเฉือนแกนหลัก กรอกคุณสมบัติหน้าตัดจากแค็ตตาล็อก',
    'Doubly symmetric rolled I, compact flexural elements and non-slender compression web, gross section without holes, centroidal loading, major-axis shear. Enter section properties from the catalogue.'],
  beam: ['ตรวจทีละแนวและชุดโหลดที่กระทำร่วมกัน ป้อนค่ากำลังโมเมนต์ที่หน้าเสาเป็นขนาดบวกทุกค่า Mpr ใช้ 1.25 fy สำหรับ SMF และ Mn สำหรับ IMF φVn ต้องมาจากการตรวจหน้าตัดและเงื่อนไข Vc ที่ใช้ได้',
    'Check a single direction and concurrent load combination. Enter positive magnitudes for both flexural senses at each joint face. Use Mpr with 1.25 fy for SMF and Mn for IMF. Supply φVn from the section check with the applicable Vc provision.'],
  joint: ['ตรวจจุดต่อโครงคอนกรีตเหนียวพิเศษทีละแกน ใช้กำลังเสาร่วมกับ Pu ที่ทำให้กำลังต่ำสุด และรวมเหล็กพื้นในปีกคานเมื่อทำงานรับแรงดึง',
    'Special RC moment frame, one joint direction at a time. Use column nominal strengths at the adverse concurrent axial force and include effective tension slab reinforcement in beam strengths.'],
  columnShear: ['ตรวจเสาของโครงข้อแข็งเหนียวพิเศษทีละแกน ป้อนกำลัง Mpr ที่ใช้ 1.25fy พร้อม Pu ของชุดโหลดเดียวกัน ระบุ φVn และ φVs จากหน้าตัดที่จัดเหล็กไว้',
    'Special RC moment-frame column, one axis at a time. Supply Mpr based on 1.25fy and concurrent axial load, along with the detailed section’s φVn and φVs.'],
  hoops: ['ตรวจระยะปลอกเดี่ยวสำหรับ IMF และระยะปลอกโอบรัดสำหรับ SMF ที่ปลายเสาทั่วไป ตรวจพื้นที่เหล็กปลอก การฝัง และกรณีเสารับกำแพงไม่ต่อเนื่องแยกต่างหาก',
    'Checks spacing of single ties in IMF and confining hoops in SMF at typical column ends. Check transverse steel area, anchorage and columns supporting discontinuous stiff elements separately.'],
};

type PunchNumbers = Omit<PunchingInput, 'location' | 'demand' | 'drop'> & PunchingInput['demand'];
type DropNumbers = Omit<NonNullable<PunchingInput['drop']>, 'demand'> & PunchingInput['demand'];
const punchDefaults: PunchNumbers = { width: 400, length: 400, depth: 200, fc: 28, shear: 350, mx: 25, my: -15 };
const dropDefaults: DropNumbers = { width: 1600, length: 1600, slabDepth: 165, shear: 325, mx: 25, my: -15 };
const ptDefaults: PtServiceInput = { width: 1000, thickness: 220, fc: 35, effectiveForce: 320, eccentricity: 55, sustainedMoment: 18, totalMoment: 28 };
const steelDefaults: Omit<SteelIInput, 'method'> = { depth: 303, flange: 165, tf: 13.1, tw: 8, clearWeb: 256, area: 6910,
  ix: 1.125e8, iy: 9.86e6, zx: 831000, zy: 186000, j: 338000, cw: 2.07e11, fy: 345, fu: 450,
  kxL: 3000, kyL: 3000, kzL: 3000, lb: 3000, cb: 1, axial: 380, mx: 110, my: 7, shear: 65 };
const beamDefaults: Omit<BeamSeismicInput, 'system'> = { clearSpan: 5.5, depth: 600, effectiveDepth: 540, bar: 20, hoop: 10, hoopSpacing: 100,
  firstHoop: 50, midSpacing: 200, hoopLength: 1200, gravityLeft: 65, gravityRight: -65, leftPositive: 120, leftNegative: 190,
  rightPositive: 110, rightNegative: 175, analysisShear: 105, doubledSeismicShear: 150, designResistance: 170 };
const jointDefaults: ColumnJointInput = { columnAbove: 250, columnBelow: 275, beamPositive: 365, beamNegative: 380 };
const hoopsDefaults: Omit<ColumnHoopInput, 'system'> = { clearHeight: 3000, width: 420, depth: 500, bar: 20, hoop: 10, crossSpacing: 210,
  endSpacing: 100, firstHoop: 45, midSpacing: 120, confinedLength: 600 };
const punchFields: Field<PunchNumbers>[] = [['width', ['ด้านเสา X', 'Column width X'], 'mm'], ['length', ['ด้านเสา Y', 'Column length Y'], 'mm'],
  ['depth', ['ความลึกประสิทธิผล d', 'Effective depth d'], 'mm'], ['fc', ['กำลังคอนกรีต f′c', 'Concrete f′c'], 'MPa'],
  ['shear', ['แรงเฉือนสุทธิ Vu', 'Net shear Vu'], 'kN'], ['mx', ['โมเมนต์ที่กึ่งกลางเสา Mx', 'Moment at support centre Mx'], 'kN·m'], ['my', ['โมเมนต์ที่กึ่งกลางเสา My', 'Moment at support centre My'], 'kN·m']];
const dropFields: Field<DropNumbers>[] = [['width', ['ด้าน Drop X', 'Drop width X'], 'mm'], ['length', ['ด้าน Drop Y', 'Drop length Y'], 'mm'],
  ['slabDepth', ['d ของพื้นนอกรอบ Drop', 'Slab d outside drop'], 'mm'], ['shear', ['Vu สุทธิ รอบ Drop', 'Net shear Vu at drop'], 'kN'],
  ['mx', ['Mx รอบ Drop (อ้างกึ่งกลางเสา)', 'Drop Mx at support centre'], 'kN·m'], ['my', ['My รอบ Drop (อ้างกึ่งกลางเสา)', 'Drop My at support centre'], 'kN·m']];
const ptFields: Field<PtServiceInput>[] = [['width', ['ความกว้างแถบ', 'Strip width'], 'mm'], ['thickness', ['ความหนา', 'Thickness'], 'mm'],
  ['fc', ['กำลังคอนกรีต f′c', 'Concrete f′c'], 'MPa'], ['effectiveForce', ['แรงอัดหลังสูญเสีย Pe', 'Effective force Pe'], 'kN'],
  ['eccentricity', ['เยื้องศูนย์ e (+ ด้านล่าง)', 'Eccentricity e (+ below)'], 'mm'],
  ['sustainedMoment', ['โมเมนต์คงค้าง (+ แอ่นลง)', 'Sustained moment (+ sagging)'], 'kN·m'], ['totalMoment', ['โมเมนต์ใช้งานรวม (+ แอ่นลง)', 'Total service moment (+ sagging)'], 'kN·m']];
const steelFields: Field<typeof steelDefaults>[] = [
  ['depth', ['ความลึก h', 'Depth h'], 'mm'], ['flange', ['ความกว้างปีก bf', 'Flange width bf'], 'mm'],
  ['tf', ['ความหนาปีก tf', 'Flange thickness tf'], 'mm'], ['tw', ['ความหนาเอว tw', 'Web thickness tw'], 'mm'],
  ['clearWeb', ['ความสูงเอวช่วงตรง', 'Clear flat web'], 'mm'], ['area', ['พื้นที่ A', 'Area A'], 'mm²'],
  ['ix', ['Ix แกนหลัก', 'Major axis Ix'], 'mm⁴'], ['iy', ['Iy แกนรอง', 'Minor axis Iy'], 'mm⁴'],
  ['zx', ['Zx แกนหลัก', 'Major axis Zx'], 'mm³'], ['zy', ['Zy แกนรอง', 'Minor axis Zy'], 'mm³'],
  ['j', ['ค่าการบิด J', 'Torsional constant J'], 'mm⁴'], ['cw', ['ค่าการโก่งบิด Cw', 'Warping constant Cw'], 'mm⁶'],
  ['fy', ['กำลังคราก Fy', 'Yield stress Fy'], 'MPa'], ['fu', ['กำลังดึง Fu', 'Tensile strength Fu'], 'MPa'],
  ['kxL', ['ช่วงประสิทธิผล KxL', 'Effective length KxL'], 'mm'], ['kyL', ['ช่วงประสิทธิผล KyL', 'Effective length KyL'], 'mm'],
  ['kzL', ['ช่วงประสิทธิผล KzL', 'Effective length KzL'], 'mm'], ['lb', ['ช่วงไร้ค้ำปีก Lb', 'Unbraced length Lb'], 'mm'],
  ['cb', ['ตัวคูณ Cb', 'Moment gradient Cb'], ''], ['axial', ['แรงตามแกน (+ อัด)', 'Axial force (+ compression)'], 'kN'],
  ['mx', ['โมเมนต์แกนหลัก Mx', 'Major axis Mx'], 'kN·m'], ['my', ['โมเมนต์แกนรอง My', 'Minor axis My'], 'kN·m'], ['shear', ['แรงเฉือนแกนหลัก', 'Major axis shear'], 'kN'],
];
const beamFields: Field<typeof beamDefaults>[] = [
  ['clearSpan', ['ช่วงใส Ln', 'Clear span Ln'], 'm'], ['depth', ['ความลึกคาน h', 'Beam depth h'], 'mm'],
  ['effectiveDepth', ['ความลึกประสิทธิผล d', 'Effective depth d'], 'mm'], ['bar', ['ขนาดเหล็กยืนเล็กสุด', 'Minimum longitudinal bar diameter'], 'mm'],
  ['hoop', ['ขนาดเหล็กปลอก', 'Hoop diameter'], 'mm'], ['hoopSpacing', ['ระยะเรียงปลอกปลาย', 'End hoop spacing'], 'mm'],
  ['firstHoop', ['ระยะจากหน้าเสาถึงปลอกแรก', 'First hoop distance'], 'mm'], ['midSpacing', ['ระยะเรียงปลอกช่วงกลาง', 'Midspan hoop spacing'], 'mm'],
  ['hoopLength', ['ความยาวช่วงปลอกถี่ (แต่ละปลาย)', 'End confinement length (each end)'], 'mm'],
  ['gravityLeft', ['แรงเฉือนโน้มถ่วงซ้าย (+ ขึ้น)', 'Left gravity shear (+ up)'], 'kN'],
  ['gravityRight', ['แรงเฉือนโน้มถ่วงขวา (+ ลง)', 'Right gravity shear (+ down)'], 'kN'],
  ['leftPositive', ['กำลังดัดบวกซ้าย', 'Left positive strength'], 'kN·m'], ['leftNegative', ['กำลังดัดลบซ้าย', 'Left negative strength'], 'kN·m'],
  ['rightPositive', ['กำลังดัดบวกขวา', 'Right positive strength'], 'kN·m'], ['rightNegative', ['กำลังดัดลบขวา', 'Right negative strength'], 'kN·m'],
  ['analysisShear', ['แรงเฉือนจากผลวิเคราะห์', 'Analysis shear'], 'kN'], ['doubledSeismicShear', ['แรงเฉือนสำหรับ 2E (IMF)', '2E analysis shear (IMF)'], 'kN'],
  ['designResistance', ['กำลังเฉือนออกแบบ φVn', 'Design shear resistance φVn'], 'kN'],
];
const jointFields: Field<ColumnJointInput>[] = [
  ['columnAbove', ['Mnc เสาบน', 'Column Mnc above'], 'kN·m'], ['columnBelow', ['Mnc เสาล่าง', 'Column Mnc below'], 'kN·m'],
  ['beamPositive', ['ΣMnb ทิศแรก', 'ΣMnb in first sense'], 'kN·m'], ['beamNegative', ['ΣMnb ทิศกลับ', 'ΣMnb in reverse sense'], 'kN·m'],
];
const columnShearDefaults: ColumnSeismicShearInput = { clearHeight: 3, topPositive: 230, topNegative: 235, bottomPositive: 245, bottomNegative: 230,
  analysisShear: 120, axialCompression: 250, area: 220000, fc: 28, phiVn: 270, phiVs: 180 };
const columnShearFields: Field<ColumnSeismicShearInput>[] = [
  ['clearHeight', ['ความสูงช่วงใส', 'Column clear height'], 'm'],
  ['topPositive', ['Mpr บวกปลายบน', 'Positive top Mpr'], 'kN·m'], ['topNegative', ['Mpr ลบปลายบน', 'Negative top Mpr'], 'kN·m'],
  ['bottomPositive', ['Mpr บวกปลายล่าง', 'Positive bottom Mpr'], 'kN·m'], ['bottomNegative', ['Mpr ลบปลายล่าง', 'Negative bottom Mpr'], 'kN·m'],
  ['analysisShear', ['แรงเฉือนปรับค่าจากโมเดล', 'Factored analysis shear'], 'kN'],
  ['axialCompression', ['Pu พร้อมแผ่นดินไหว (+ อัด)', 'Concurrent axial Pu (+ compression)'], 'kN'],
  ['area', ['พื้นที่หน้าตัด Ag', 'Gross area Ag'], 'mm²'], ['fc', ['กำลังคอนกรีต f′c', 'Concrete f′c'], 'MPa'],
  ['phiVn', ['กำลังเฉือนรวม φVn', 'Design shear strength φVn'], 'kN'],
  ['phiVs', ['กำลังเฉือนของปลอก φVs', 'Transverse steel shear strength φVs'], 'kN'],
];
const hoopFields: Field<typeof hoopsDefaults>[] = [
  ['clearHeight', ['ความสูงช่วงใส', 'Column clear height'], 'mm'], ['width', ['ความกว้างเสา', 'Column width'], 'mm'], ['depth', ['ความลึกเสา', 'Column depth'], 'mm'],
  ['bar', ['ขนาดเหล็กยืนเล็กสุด', 'Minimum longitudinal bar diameter'], 'mm'], ['hoop', ['ขนาดเหล็กปลอก', 'Hoop diameter'], 'mm'],
  ['crossSpacing', ['ระยะขาเหล็กปลอก xi (SMF)', 'Max horizontal crosstie spacing xi (SMF)'], 'mm'],
  ['endSpacing', ['ระยะเรียงปลอกปลาย', 'End hoop spacing'], 'mm'], ['firstHoop', ['ระยะปลอกตัวแรก', 'First hoop distance'], 'mm'],
  ['midSpacing', ['ระยะเรียงปลอกช่วงกลาง (SMF)', 'Mid-height hoop spacing (SMF)'], 'mm'],
  ['confinedLength', ['ความยาวช่วงปลอกถี่', 'End confinement length'], 'mm'],
];

const F = (n: number, decimals = 3) => Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: decimals }) : '∞';
function unit(dimension: Dimension, units: Units): { name: string; factor: number } {
  if (units === 'tf' && dimension === 'kN') return { name: 'tf', factor: 1 / 9.80665 };
  if (units === 'tf' && dimension === 'kN·m') return { name: 'tf·m', factor: 1 / 9.80665 };
  if (units === 'kgf' && dimension === 'kN') return { name: 'kgf', factor: 1000 / 9.80665 };
  if (units === 'kgf' && dimension === 'kN·m') return { name: 'kgf·cm', factor: 1e5 / 9.80665 };
  if (units === 'kgf' && dimension === 'MPa') return { name: 'kgf/cm²', factor: 100 / 9.80665 };
  if (units === 'kgf' && dimension === 'm') return { name: 'cm', factor: 100 };
  const powers: Partial<Record<Dimension, number>> = { mm: 1, 'mm²': 2, 'mm³': 3, 'mm⁴': 4, 'mm⁶': 6 };
  const power = powers[dimension];
  if (units === 'kgf' && power) {
    return { name: dimension.replace('mm', 'cm'), factor: 0.1 ** power };
  }
  return { name: dimension, factor: 1 };
}
const shown = (n: number, d: Dimension, u: Units) => {
  const un = unit(d, u);
  return [F(n * un.factor), un.name].filter(Boolean).join(' ');
};
function stored<T>(key: string, baseline: T): T {
  try {
    const value = localStorage.getItem(key);
    if (value) return { ...baseline, ...JSON.parse(value) };
  } catch { /* storage unavailable */ }
  return baseline;
}
function numericFields<T>(fields: Field<T>[], value: T, set: (x: T) => void, lang: Lang, units: Units) {
  return fields.map(([key, label, dimension]) => {
    const u = unit(dimension, units);
    return <label className="field" key={key}>{tr(label, lang)} {u.name && <span className="dim">· {u.name}</span>}
      <input type="number" step="any" className="input num" value={Number.isFinite(value[key]) ? Number((Number(value[key]) * u.factor).toPrecision(12)) : ''}
        onChange={(e) => set({ ...value, [key]: (e.target.value === '' ? NaN : e.target.valueAsNumber / u.factor) })} /></label>;
  });
}
const listInputs = <T,>(fields: Field<T>[], v: T, l: Lang, u: Units) => fields.map(([key, label, dimension]) => [tr(label, l), shown(Number(v[key]), dimension, u)] as const);

interface Review { rows: Row[]; inputs: (readonly [string, string])[]; message?: Text }
const invalid: Text = ['กรอกข้อมูลให้ครบและตรวจช่วงค่าที่รองรับ', 'Complete the inputs and check the supported ranges.'];
const resultRow = (label: Row['label'], equation: string, substitution: string, result: string, limit: string, ratio?: number): Row =>
  ({ label, equation, substitution, result, limit, ratio });

function punchingRows(value: NonNullable<ReturnType<typeof checkPunching>>, u: Units): Row[] {
  const rows = (p: typeof value.column, label: Text) => [
    resultRow(label, 'b₀ = Σ ℓᵢ', `d = ${shown(p.depth, 'mm', u)}, β = ${F(p.beta)}, αs = ${p.alpha}`, shown(p.b0, 'mm', u), 'd/2'),
    resultRow(['โมเมนต์ที่เซนทรอยด์รอบวิกฤต', 'Moments at critical centroid'], 'Mx,c = Mx − Vu·ȳ, My,c = My + Vu·x̄',
      `(x̄, ȳ) = (${shown(p.center.x, 'mm', u)}, ${shown(p.center.y, 'mm', u)})`,
      `(${shown(p.mxAtCentroid, 'kN·m', u)}, ${shown(p.myAtCentroid, 'kN·m', u)})`, 'γv = 1 − γf'),
    resultRow(['แรงเฉือนรวมสูงสุด', 'Combined maximum shear'], 'vu = max |Vu/(b₀d) + gx·(x−x̄) + gy·(y−ȳ)|',
      `Vu/(b₀d) = ${shown(p.direct, 'MPa', u)}, γvx = ${F(p.gammaVx)}, γvy = ${F(p.gammaVy)}`,
      shown(p.stress, 'MPa', u), shown(p.phiVc, 'MPa', u), p.ratio),
    resultRow(['กำลังเฉือนของคอนกรีต', 'Concrete design shear resistance'], 'φvc = 0.75·λs·√f′c · min(0.33, 0.17 + 0.33/β, 0.17 + 0.083·αs·d/b₀)',
      `λs = ${F(p.sizeFactor)}, β = ${F(p.beta)}, αs = ${p.alpha}`, shown(p.phiVc, 'MPa', u), 'ACI §22.6.5.2'),
  ];
  return [...rows(value.column, ['รอบหน้าเสา', 'Column perimeter']), ...(value.outer ? rows(value.outer, ['รอบนอก Drop', 'Outer drop perimeter']) : [])];
}

interface ModelSource { model: Model; analysis: AnalysisResult; memberId: string; run: string }
const options = { imf: 'IMF · Intermediate', smf: 'SMF · Special' };
const defaultValues = {
  punch: punchDefaults, drop: dropDefaults, pt: ptDefaults, steel: steelDefaults, beam: beamDefaults, joint: jointDefaults, hoops: hoopsDefaults, columnShear: columnShearDefaults,
  location: 'interior' as PunchingInput['location'], includeDrop: false, method: 'LRFD' as SteelIInput['method'], system: 'smf' as BeamSeismicInput['system'],
};
type CheckMeta = { revision: string; author: string; license: string; combination: string; tag: string };
export interface EngineeringDraft { values: typeof defaultValues; meta: CheckMeta }
export default function EngineeringChecks({ onClose, source, initial, name, engineer = '', initialUnits = 'kN', storageKey, project }: {
  onClose: () => void; source?: ModelSource; initial: Kind; name: string; engineer?: string; initialUnits?: Units; storageKey: string;
  project?: { draft?: EngineeringDraft; onChange?: (next: EngineeringDraft) => void };
}) {
  const [kind, setKind] = useState(initial);
  const [lang, setLang] = useState<Lang>('th');
  const [units, setUnits] = useState(initialUnits);
  const [print, setPrint] = useState(false);
  const emptyMeta = { revision: 'A', author: engineer, license: '', combination: '', tag: '' };
  const [localDraft, setLocalDraft] = useState<EngineeringDraft>(() => ({
    values: project ? defaultValues : stored(storageKey, defaultValues),
    meta: project ? emptyMeta : stored(storageKey + '.meta', emptyMeta),
  }));
  const currentDraft = project ? project.draft ?? localDraft : localDraft;
  const values = { ...defaultValues, ...currentDraft.values };
  const { meta } = currentDraft;
  const { revision, author, license, combination, tag } = meta;
  const save = (next: EngineeringDraft) => {
    if (project) project.onChange?.(next);
    else {
      setLocalDraft(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next.values));
        localStorage.setItem(storageKey + '.meta', JSON.stringify(next.meta));
      } catch { /* storage unavailable */ }
    }
  };
  const editMeta = (key: keyof CheckMeta, value: string) => save({ ...currentDraft, meta: { ...meta, [key]: value } });
  const change = <K extends keyof typeof values,>(key: K, value: typeof values[K]) => save({ ...currentDraft, values: { ...values, [key]: value } });
  const [fromModel, setFromModel] = useState(Boolean(source));
  const text = (th: string, en: string) => tr([th, en], lang);
  const calc = useMemo(() => fromModel && source ? modelPunching(source.model, source.analysis, source.memberId, values.punch.depth) : undefined,
    [fromModel, source, values.punch.depth]);
  const modelMode = kind === 'punching' && fromModel;
  const runningCombo = modelMode && calc ? source?.model.combos.find((c) => c.id === calc.combo) : undefined;
  const sourceId = runningCombo ? `${runningCombo.id} · ${runningCombo.name}` : combination;
  const unitBasis = text('สมการใช้หน่วยฐาน MPa, mm หรือ m และ kN ตัวเลขในตารางแสดงตามชุดหน่วยที่เลือก',
    'Equations use MPa, mm or m, and kN as base units. Table values use the selected display units.');
  const sourceLabel = modelMode && calc ? `${text('รอบวิเคราะห์', 'Analysis run')} ${source?.run} · ${calc.joint} · ${source?.memberId}`
    : text('ข้อมูลป้อนโดยผู้ใช้', 'User-entered inputs');
  const q = (n: number, d: Dimension) => shown(n, d, units);
  const buildReview = (): Review => {
    const result: Review = { rows: [], inputs: [] };
    if (kind === 'punching') {
      const p = values.punch, d = values.drop;
      if (modelMode && !calc) return { ...result, message: ['ใช้ผลโมเดลได้กับเสากลางสี่เหลี่ยมที่รองรับ Shell แบบไม่มีคาน พื้นหนาคงที่รอบเสา และผลชุดกำลังครบทุกชุด ตรวจตำแหน่งและค่า d หรือเลือกป้อนแรงเอง',
        'Model import requires a rectangular interior column directly supporting a uniform flat shell and results for all strength combinations. Verify the joint and d, or enter actions manually.'] };
      const input = calc?.input ?? { ...p, location: values.location, demand: p, drop: values.includeDrop && values.location === 'interior' ? { ...d, demand: d } : undefined };
      const r = calc?.check ?? checkPunching(input);
      result.inputs = listInputs(punchFields, { ...input, ...input.demand }, lang, units);
      result.inputs.push([text('ตำแหน่งเสา', 'Support location'), ({ interior: text('กลาง', 'Interior'), edge: text('ริม', 'Edge'), corner: text('มุม', 'Corner') })[input.location]]);
      if (input.drop) result.inputs.push(...listInputs(dropFields, d, lang, units));
      if (runningCombo) result.inputs.push([text('ตัวคูณชุดโหลดที่ควบคุม', 'Governing combination factors'),
        Object.entries(runningCombo.factors).map(([id, factor]) => `${id} × ${F(factor)}`).join(' · ')]);
      if (calc) result.inputs.push([text('แรงจากเสาก่อนหักโหลดในรอบวิกฤต', 'Column force before deducting load inside the perimeter'), q(calc.fromColumns.shear, 'kN')]);
      return r ? { ...result, rows: punchingRows(r, units) } : { ...result, message: invalid };
    }
    if (kind === 'pt') {
      const p = values.pt, r = checkPtService(p);
      result.inputs = listInputs(ptFields, p, lang, units);
      if (!r) return { ...result, message: invalid };
      const a = (m: number) => `Pe = ${q(p.effectiveForce, 'kN')}; M = ${q(m, 'kN·m')}; e = ${q(p.eccentricity, 'mm')}`;
      const stress = (s: typeof r.sustained) => `${text('บน', 'Top')} ${q(s.top, 'MPa')} · ${text('ล่าง', 'bottom')} ${q(s.bottom, 'MPa')}`;
      return { ...result, rows: [
        resultRow(['หน่วยแรงคงค้าง (+ อัด)', 'Sustained stress (+ compression)'], 'σtop,bot = Pe/A ± (M−Pe·e)/S', a(p.sustainedMoment), stress(r.sustained), q(r.limits.sustainedCompression, 'MPa'),
          Math.max(0, r.sustained.top, r.sustained.bottom) / r.limits.sustainedCompression),
        resultRow(['หน่วยแรงใช้งานรวม (+ อัด)', 'Total service stress (+ compression)'], 'σtop,bot = Pe/A ± (M−Pe·e)/S', a(p.totalMoment), stress(r.total), q(r.limits.totalCompression, 'MPa'),
          Math.max(0, r.total.top, r.total.bottom) / r.limits.totalCompression),
        resultRow(['แรงดึง Class U', 'Class U tension'], 'ft ≤ 0.50√f′c (MPa)', `f′c = ${q(p.fc, 'MPa')}`,
          q(r.tension, 'MPa'), q(r.limits.tension, 'MPa'), r.tensionRatio),
      ] };
    }
    if (kind === 'steel') {
      const i = values.steel, r = checkSteelI({ ...i, method: values.method });
      result.inputs = [[text('วิธีออกแบบ', 'Design method'), values.method], ...listInputs(steelFields, i, lang, units)];
      if (!r) return { ...result, message: invalid };
      const limits: Row[] = [
        resultRow(['ความชะลูดปีก', 'Flange slenderness'], 'bf/(2tf) ≤ 0.38√(E/Fy)', `${q(i.flange, 'mm')}/(2 × ${q(i.tf, 'mm')})`, F(r.slenderFlange), F(r.flangeLimit), r.slenderFlange / r.flangeLimit),
        resultRow(['ความชะลูดเอว', 'Web slenderness'], 'h/tw ≤ λlimit', `${q(i.clearWeb, 'mm')}/${q(i.tw, 'mm')}`, F(r.slenderWeb),
          F(i.axial > 0 ? r.webAxialLimit : r.webLimit), r.slenderWeb / (i.axial > 0 ? r.webAxialLimit : r.webLimit)),
      ];
      if (r.scope !== 'checked') return { ...result, rows: limits, message: ['หน้าตัดอยู่นอกขอบเขตการตรวจการโก่งเดาะเฉพาะที่', 'Section requires local buckling checks outside this scope.'] };
      return { ...result, rows: [...limits,
        resultRow(['กำลังรับแรงตามแกน', 'Available axial strength'], 'Pn = Fcr·Ag (C) / min(Fy·Ag, Fu·Ae) (T)',
          `Fe = ${q(r.fe, 'MPa')}; Fcr = ${q(r.fcr, 'MPa')}`, q(Math.abs(i.axial), 'kN'), q(r.pc, 'kN'), r.axialRatio),
        resultRow(['กำลังดัดแกนหลัก', 'Major-axis bending'], 'Mnx = min(Mp, MLTB)',
          `Lb = ${q(i.lb, 'mm')}, Lp = ${q(r.lp, 'mm')}, Lr = ${q(r.lr, 'mm')}`, q(Math.abs(i.mx), 'kN·m'), q(r.mcx, 'kN·m'), Math.abs(i.mx) / r.mcx),
        resultRow(['กำลังดัดแกนรอง', 'Minor-axis bending'], 'Mny = min(Fy·Zy, 1.6·Fy·Sy)', `Zy = ${q(i.zy, 'mm³')}, Fy = ${q(i.fy, 'MPa')}`,
          q(Math.abs(i.my), 'kN·m'), q(r.mcy, 'kN·m'), Math.abs(i.my) / r.mcy),
        resultRow(['แรงตามแกนร่วมแรงดัด', 'Axial and flexure interaction'], 'H1.1 · p + (8/9)·m, or p/2 + m for p < 0.2',
          `p = ${F(r.axialRatio)}, m = ${F(r.bendingRatio)}`, F(r.interaction), '1.00', r.interaction),
        resultRow(['แรงเฉือนแกนหลัก', 'Major-axis shear'], 'Vn = 0.60·Fy·Aw·Cv1', `Cv1 = ${F(r.cv)}, Aw = ${q(i.depth * i.tw, 'mm²')}`,
          q(Math.abs(i.shear), 'kN'), q(r.vc, 'kN'), r.shearRatio),
      ] };
    }
    if (kind === 'beam') {
      const i = values.beam, r = checkBeamSeismic({ ...i, system: values.system });
      result.inputs = [[text('ระดับความเหนียว', 'Ductility'), options[values.system]], ...listInputs(beamFields, i, lang, units)];
      if (!r) return { ...result, message: invalid };
      return { ...result, rows: [
        resultRow(['แรงเฉือนตามกำลัง', 'Capacity design shear'], values.system === 'smf' ? 'Ve = max(|Vgravity ± ΣMpr/Ln|, |Vanalysis|)' : 'Ve = max(|Vanalysis|, min(Vcapacity, |V2E|))',
          `ΣM/Ln = +${q(r.rotatePositive, 'kN')} / −${q(r.rotateNegative, 'kN')}`, q(r.governingShear, 'kN'), q(i.designResistance, 'kN'), r.shearRatio),
        resultRow(['ระยะปลอกปลาย', 'End hoop spacing'], 's ≤ min(d/4, 8db, 24dt, 300 mm)',
          `d = ${q(i.effectiveDepth, 'mm')}, db = ${q(i.bar, 'mm')}, dt = ${q(i.hoop, 'mm')}`, q(i.hoopSpacing, 'mm'), q(r.endLimit, 'mm'), i.hoopSpacing / r.endLimit),
        resultRow(['ปลอกแรก', 'First hoop'], 's₁ ≤ 50 mm', `s₁ = ${q(i.firstHoop, 'mm')}`, q(i.firstHoop, 'mm'), q(50, 'mm'), i.firstHoop / 50),
        resultRow(['ช่วงปลอกถี่', 'Confinement length'], 'ℓhoops ≥ 2h', `h = ${q(i.depth, 'mm')}`, q(i.hoopLength, 'mm'), q(r.lengthRequired, 'mm'), r.lengthRequired / i.hoopLength),
        resultRow(['ระยะปลอกช่วงกลาง', 'Midspan hoop spacing'], 's ≤ d/2', `d = ${q(i.effectiveDepth, 'mm')}`, q(i.midSpacing, 'mm'), q(r.midLimit, 'mm'), i.midSpacing / r.midLimit),
      ] };
    }
    if (kind === 'joint') {
      const i = values.joint, r = checkColumnJoint(i);
      result.inputs = listInputs(jointFields, i, lang, units);
      return r ? { ...result, rows: [resultRow(['ผลรวมโมเมนต์ระบุ', 'Nominal flexural strengths'], 'ΣMnc ≥ (6/5)·max(ΣMnb,+, ΣMnb,−)',
        `ΣMnb = ${q(r.beams, 'kN·m')}, 6/5 × ${q(r.beams, 'kN·m')}`, q(r.columns, 'kN·m'), q(r.required, 'kN·m'), r.ratio)] } : { ...result, message: invalid };
    }
    if (kind === 'columnShear') {
      const i = values.columnShear, r = checkColumnSeismicShear(i);
      result.inputs = listInputs(columnShearFields, i, lang, units);
      if (!r) return { ...result, message: invalid };
      return { ...result, rows: [
        resultRow(['แรงเฉือนออกแบบ', 'Design shear'], 'Ve = max(ΣMpr,1 / Ln, ΣMpr,2 / Ln, |Vu|)',
          `Vpr,1 = ${q(r.sway1, 'kN')}, Vpr,2 = ${q(r.sway2, 'kN')}, |Vu| = ${q(Math.abs(i.analysisShear), 'kN')}`,
          q(r.shear, 'kN'), q(r.designStrength, 'kN'), r.ratio),
        resultRow(['ตัดกำลังเฉือนคอนกรีต', 'Omit concrete shear resistance'], 'Vc = 0 if Vpr ≥ Ve/2 and Pu < Ag·f′c/20',
          `Vpr = ${q(r.seismicShear, 'kN')}, Ve/2 = ${q(r.shear / 2, 'kN')}; Pu = ${q(i.axialCompression, 'kN')}`,
          r.omitConcrete ? 'φVs' : 'φVn', `Ag·f′c/20 = ${q(r.axialLimit, 'kN')}`),
      ] };
    }
    const i = values.hoops, r = checkColumnHoops({ ...i, system: values.system });
    result.inputs = [[text('ระดับความเหนียว', 'Ductility'), options[values.system]], ...listInputs(hoopFields, i, lang, units)];
    if (!r) return { ...result, message: invalid };
    return { ...result, rows: [
      resultRow(['ระยะเรียงปลอกปลายเสา', 'Column end hoop spacing'], values.system === 'smf' ? 's ≤ min(bmin/4, 6db, max(100, min(150, 100+(350−xi)/3))) (mm)' : 's ≤ min(bmin/2, 8db, 24dt, 300 mm)',
        `bmin = ${q(Math.min(i.width, i.depth), 'mm')}, db = ${q(i.bar, 'mm')}, xi = ${q(i.crossSpacing, 'mm')}`, q(i.endSpacing, 'mm'), q(r.limit, 'mm'), i.endSpacing / r.limit),
      resultRow(['ความยาวช่วงปลอกถี่', 'Confinement length'], 'ℓo ≥ max(Hclear/6, bmax, 500 mm)',
        `Hclear = ${q(i.clearHeight, 'mm')}, bmax = ${q(Math.max(i.width, i.depth), 'mm')}`, q(i.confinedLength, 'mm'), q(r.lengthRequired, 'mm'), r.lengthRequired / i.confinedLength),
      resultRow(['ปลอกตัวแรก', 'First hoop'], 's₁ ≤ slim/2', `slim = ${q(r.limit, 'mm')}`, q(i.firstHoop, 'mm'), q(r.limit / 2, 'mm'), i.firstHoop / (r.limit / 2)),
      ...(r.midLimit ? [
        resultRow(['ระยะปลอกกลางเสา', 'Mid-height hoop spacing'], 's ≤ min(6db, 150 mm)', `db = ${q(i.bar, 'mm')}`, q(i.midSpacing, 'mm'), q(r.midLimit, 'mm'), i.midSpacing / r.midLimit),
        resultRow(['ระยะขาเหล็กปลอก', 'Horizontal leg spacing'], 'xi ≤ 350 mm', `xi = ${q(i.crossSpacing, 'mm')}`, q(i.crossSpacing, 'mm'), q(350, 'mm'), i.crossSpacing / 350),
        resultRow(['ขนาดหน้าตัดเสา SMF', 'SMF column geometry'], 'bmin ≥ 300 mm; bmin / bmax ≥ 0.4', `b = ${q(i.width, 'mm')}, h = ${q(i.depth, 'mm')}`,
          F(r.sectionRatio), '1.00', r.sectionRatio),
      ] : []),
    ] };
  };
  const review = buildReview();
  const ratio = Math.max(...review.rows.flatMap((r) => r.ratio === undefined ? [] : [r.ratio]), 0);
  const rowTitle = (v: Row['label']) => typeof v === 'string' ? v : tr(v, lang);
  const renderRows = () => <table className="table eng-result"><thead><tr>
      <th>{text('รายการตรวจ / สมการ', 'Check / equation')}</th><th>{text('แทนค่า', 'Substitution')}</th>
      <th>{text('ผล', 'Result')}</th><th>{text('เกณฑ์', 'Limit')}</th><th>D/C</th>
    </tr></thead><tbody>{review.rows.map((r, i) => <tr key={i}><td>{rowTitle(r.label)}<div className="eng-equation">{r.equation}</div></td>
      <td>{r.substitution}</td><td>{r.result}</td><td>{r.limit}</td><td className={r.ratio === undefined ? '' : r.ratio <= 1 ? 'pass' : 'fail'}>{r.ratio === undefined ? '—' : F(r.ratio)}</td></tr>)}</tbody></table>;
  const resultSummary = review.message ? tr(review.message, lang) : `${ratio <= 1 ? text('ผ่านรายการตรวจ', 'Checks satisfied') : text('มีรายการไม่ผ่าน', 'Checks exceeded')} · D/C ${F(ratio)}`;
  const fields = (input: ReactNode) => <fieldset className="eng-fields" disabled={!!project && !project.onChange}>{input}</fieldset>;
  const edit = (label: string, value: string, set: (s: string) => void) => <label className="field">{label}<input className="input" value={value} onChange={(e) => set(e.target.value)} /></label>;

  if (print) return createPortal(<div className="report-back eng-print" role="dialog" aria-label={text('รายการคำนวณ', 'Calculation report')}>
    <div className="eng-printbar no-print"><button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} />{text('พิมพ์ / PDF', 'Print / PDF')}</button>
      <button className="btn" onClick={() => setPrint(false)}><X size={16} />{text('ปิด', 'Close')}</button></div>
    <section className="page"><h1>{text('รายการคำนวณโครงสร้าง', 'Structural calculation report')}</h1><h2>{name}</h2>
      <p><strong>{tr(kinds[kind], lang)}</strong> · {codes[kind]}</p>
      <table><tbody>
        <tr><th>Revision</th><td>{revision || '—'}</td></tr><tr><th>{text('อาคาร / ชิ้นส่วน', 'Object / location')}</th><td>{tag || '—'}</td></tr>
        <tr><th>{text('ชุดโหลดอ้างอิง', 'Reference load combination')}</th><td>{sourceId || '—'}</td></tr>
        <tr><th>{text('แหล่งข้อมูล', 'Input source')}</th><td>{sourceLabel}</td></tr>
        <tr><th>{text('ผู้ออกแบบ', 'Engineer')}</th><td>{author || '—'}</td></tr>
        <tr><th>{text('เลขใบอนุญาต', 'License No.')}</th><td>{license || '—'}</td></tr>
        <tr><th>{text('ลงนาม', 'Signature')}</th><td>_________________________________</td></tr>
      </tbody></table>
      <h2>{text('สารบัญ', 'Contents')}</h2><ol><li>{text('ข้อมูลและขอบเขต', 'Inputs and scope')} · 2</li><li>{text('สมการและผลตรวจ', 'Equations and results')} · 3</li></ol>
    </section>
    <section className="page"><h2>{text('ข้อมูลและขอบเขต', 'Inputs and scope')}</h2><p>{tr(scopes[kind], lang)}</p><p>{unitBasis}</p>
      <table><tbody>{review.inputs.map(([label, value], idx) => <tr key={idx}><th>{label}</th><td>{value}</td></tr>)}</tbody></table>
    </section>
    <section className="page"><h2>{text('สมการและผลตรวจ', 'Equations and results')}</h2>
      <p className={review.message ? 'warn' : ratio <= 1 ? 'pass' : 'fail'}>{resultSummary}</p>{review.rows.length > 0 && renderRows()}</section>
  </div>, document.body);

  return <FloatWin title={text('ตรวจออกแบบตามมาตรฐาน', 'Engineering code checks')} width={900} centered onClose={onClose}
    footer={<><span className="dim">{codes[kind]}</span><button className="btn btn-primary" disabled={!!review.message} onClick={() => setPrint(true)}>
      <Printer size={16} />{text('เปิดรายการคำนวณ', 'Open calculation report')}</button></>}>
    <div className="eng-tabs" aria-label={text('ประเภทการตรวจ', 'Check type')}>
      {(Object.keys(kinds) as Kind[]).map((k) => <button type="button" key={k} className="btn" onClick={() => setKind(k)} aria-pressed={kind === k}>{tr(kinds[k], lang)}</button>)}
    </div>
    {<div className="eng-fields">
      <SelectField label={text('ภาษา / Language', 'Language / ภาษา')} value={lang} options={[{ v: 'th', l: 'ไทย' }, { v: 'en', l: 'English' }]} onChange={setLang} />
      <SelectField label={text('หน่วย', 'Units')} value={units} options={[{ v: 'kN', l: 'kN–m' }, { v: 'tf', l: 'tf–m' }, { v: 'kgf', l: 'kgf–cm' }]} onChange={setUnits} />
    </div>}
    <p className="eng-scope">{tr(scopes[kind], lang)}</p>
    {kind === 'punching' && <>
      {source && <label className="eng-check"><input type="checkbox" checked={fromModel} onChange={(e) => setFromModel(e.target.checked)} />{text('ดึงผลชุดกำลังจาก Shell ที่หัวเสาที่เลือก', 'Use shell strength combinations at the selected column top')}</label>}
      {modelMode ? fields(numericFields(punchFields.filter(([k]) => k === 'depth'), values.punch, (v) => change('punch', v), lang, units))
        : <>
          <SelectField label={text('ตำแหน่งเสา', 'Support location')} value={values.location} disabled={!!project && !project.onChange} options={[
            { v: 'interior', l: text('เสากลาง', 'Interior') }, { v: 'edge', l: text('เสาริม', 'Edge') }, { v: 'corner', l: text('เสามุม', 'Corner') }]}
          onChange={(v) => change('location', v)} />
          {fields(numericFields(punchFields, values.punch, (v) => change('punch', v), lang, units))}
          {values.location === 'interior' && <label className="eng-check"><input type="checkbox" checked={values.includeDrop} disabled={!!project && !project.onChange} onChange={(e) => change('includeDrop', e.target.checked)} />
            {text('ตรวจรอบนอก Drop Panel', 'Check outer drop panel perimeter')}</label>}
          {values.location === 'interior' && values.includeDrop && fields(numericFields(dropFields, values.drop, (v) => change('drop', v), lang, units))}
        </>}
    </>}
    {kind === 'pt' && fields(numericFields(ptFields, values.pt, (v) => change('pt', v), lang, units))}
    {kind === 'steel' && fields(<>
      <SelectField label={text('วิธีออกแบบ', 'Design method')} value={values.method} options={[{ v: 'LRFD', l: 'LRFD' }, { v: 'ASD', l: 'ASD' }]} onChange={(v) => change('method', v)} />
      {numericFields(steelFields, values.steel, (v) => change('steel', v), lang, units)}
    </>)}
    {(kind === 'beam' || kind === 'hoops') && <SelectField label={text('ระดับความเหนียว', 'Ductility')} value={values.system} disabled={!!project && !project.onChange}
      options={[{ v: 'imf', l: options.imf }, { v: 'smf', l: options.smf }]} onChange={(v) => change('system', v)} />}
    {kind === 'beam' && fields(numericFields(beamFields, values.beam, (v) => change('beam', v), lang, units))}
    {kind === 'joint' && fields(numericFields(jointFields, values.joint, (v) => change('joint', v), lang, units))}
    {kind === 'columnShear' && fields(numericFields(columnShearFields, values.columnShear, (v) => change('columnShear', v), lang, units))}
    {kind === 'hoops' && fields(numericFields(hoopFields, values.hoops, (v) => change('hoops', v), lang, units))}
    {modelMode && calc && <details><summary>{text('ข้อมูลจากโมเดล', 'Model inputs')} · {sourceId}</summary><dl className="eng-input-list">
      {review.inputs.map(([label, value], i) => <div key={i}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></details>}
    <div role="status" className={review.message ? 'eng-status warn' : ratio <= 1 ? 'eng-status ok' : 'eng-status bad'}>{resultSummary}</div>
    {!!review.rows.length && <div className="eng-table-scroll">{renderRows()}</div>}
    <details className="eng-report-fields"><summary>{text('ข้อมูลหน้าปกรายงาน', 'Report cover information')}</summary>
      {fields(<>{edit('Revision', revision, (v) => editMeta('revision', v))}{edit(text('ชื่อและตำแหน่งชิ้นส่วน', 'Object and location'), tag, (v) => editMeta('tag', v))}
        {!modelMode && edit(text('ชุดโหลดอ้างอิง', 'Reference load combination'), combination, (v) => editMeta('combination', v))}
        {edit(text('ชื่อวิศวกร', 'Engineer name'), author, (v) => editMeta('author', v))}{edit(text('เลขใบอนุญาต', 'License No.'), license, (v) => editMeta('license', v))}</>)}
    </details>
  </FloatWin>;
}
