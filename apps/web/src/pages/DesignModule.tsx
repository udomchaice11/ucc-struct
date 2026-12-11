import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, Columns3, Copy, FileText, Layers, Plus, Printer, RectangleHorizontal, Square, Trash2, X } from 'lucide-react';
import {
  CONCRETE_DESIGN_CODES, CONCRETE_DESIGN_SCOPE,
  defaultMat, defaultPileCap, designMat, designPileCap, type MatInput, type MatResult, type PileCapInput, type PileCapResult,
  defaultPrecastWall, defaultStair, designBeamSection, designColumnSection, designFootingSection, designPrecastWall, designSlab, designStair, nonswayColumnMagnification,
  type BeamDesign, type BeamInput, type ColumnDesign, type ConcreteDesignCode, type FootingDesign, type Model, type PrecastWallInput, type PrecastWallResult, type SlabDesign,
  type NonswayColumnLengths, type SlabPanel, type StairInput, type StairResult,
} from '@udomstr/solver';
import { Glyph, Logo } from '../components/Brand';
import { NumField, SelectField, STEEL_GRADES, Toggle } from '../components/Fields';
import { HorizontalJoint, StairSection, VerticalJoint, WallElevation } from '../components/PrecastViews';
import { BeamElevation, BeamSection, ColumnSection, FootingPlan, PMChart } from '../components/RebarViews';
import { BeamCalc, ColumnCalc, FootingCalc } from '../components/Report';
import { MatPlan, PileCapPlan } from '../components/FoundationViews';
import { fmt, ratioText } from '../lib/format';
import EngineeringChecks from '../components/EngineeringChecks';

type Kind = 'beam' | 'column' | 'slab' | 'footing' | 'pilecap' | 'mat' | 'stair' | 'wall';
interface ColIn { b: number; h: number; fc: number; fy: number; fys: number; Pu: number; Mu3: number; Mu2: number; Vu: number; nonsway?: NonswayColumnLengths }
interface FootIn { c: number; Ps: number; Pu: number; qa: number; fc: number; fy: number }
interface SlabIn { lx: number; ly: number; t: number; type: SlabPanel['type']; dead: number; live: number; cont: [boolean, boolean, boolean, boolean]; fc: number; fy: number }
type DM =
  | { id: string; kind: 'beam'; name: string; input: BeamInput }
  | { id: string; kind: 'column'; name: string; input: ColIn }
  | { id: string; kind: 'footing'; name: string; input: FootIn }
  | { id: string; kind: 'slab'; name: string; input: SlabIn }
  | { id: string; kind: 'stair'; name: string; input: StairInput }
  | { id: string; kind: 'wall'; name: string; input: PrecastWallInput }
  | { id: string; kind: 'pilecap'; name: string; input: PileCapInput }
  | { id: string; kind: 'mat'; name: string; input: MatInput };

const KIND_TH: Record<Kind, string> = { beam: 'คาน', column: 'เสา', slab: 'พื้น', footing: 'ฐานรากแผ่เดี่ยว', pilecap: 'ฐานรากเสาเข็ม', mat: 'ฐานรากแผ่ (Mat)', stair: 'บันได', wall: 'ผนังสำเร็จรูป' };
const LS = 'ucc.design.members';
const uid = () => Math.random().toString(36).slice(2, 9);

function blank(kind: Kind, name: string, d: { fc: number; fy: number; fys: number }): DM {
  switch (kind) {
    case 'beam': return { id: uid(), kind, name, input: { id: name, b: 300, h: 600, L: 6, fc: d.fc, fy: d.fy, fys: d.fys, mTopI: 120, mTopJ: 110, mTopMid: 0, mBot: 80, Vu: 110, Tu: 3, defl: 0.008 } };
    case 'column': return { id: uid(), kind, name, input: { b: 400, h: 400, fc: d.fc, fy: d.fy, fys: d.fys, Pu: 1500, Mu3: 60, Mu2: 30, Vu: 40 } };
    case 'footing': return { id: uid(), kind, name, input: { c: 400, Ps: 900, Pu: 1250, qa: 150, fc: d.fc, fy: d.fy } };
    case 'slab': return { id: uid(), kind, name, input: { lx: 4, ly: 5, t: 0.13, type: 'two-way', dead: 4.6, live: 2.5, cont: [true, false, true, false], fc: d.fc, fy: d.fy } };
    case 'stair': return { id: uid(), kind, name, input: { ...defaultStair, name, fc: d.fc, fy: d.fy } };
    case 'pilecap': return { id: uid(), kind, name, input: { ...defaultPileCap, id: name, fc: d.fc, fy: d.fy } };
    case 'mat': return { id: uid(), kind, name, input: { ...defaultMat, id: name, columns: defaultMat.columns.map((c) => ({ ...c })), fy: d.fy } };
    case 'wall': return { id: uid(), kind, name, input: { ...defaultPrecastWall, name, storyShear: [...defaultPrecastWall.storyShear], openings: defaultPrecastWall.openings.map((o) => ({ ...o })), storyHeights: [...defaultPrecastWall.storyHeights] } };
  }
}

type Out = { beam?: BeamDesign; column?: ColumnDesign; magnification?: ReturnType<typeof nonswayColumnMagnification>;
  footing?: FootingDesign; slab?: SlabDesign; stair?: StairResult; wall?: PrecastWallResult; pilecap?: PileCapResult; mat?: MatResult };
function compute(m: DM, code: ConcreteDesignCode): Out {
  switch (m.kind) {
    case 'beam': return { beam: designBeamSection({ ...m.input, id: m.name }) };
    case 'column': {
      const i = m.input;
      const magnification = i.nonsway ? nonswayColumnMagnification({ ...i, ...i.nonsway, Ec: 4700 * Math.sqrt(i.fc) }) : undefined;
      if (i.nonsway && (!magnification || [magnification.axis2, magnification.axis3].some((axis) => axis.status === 'unstable' || axis.status === 'above-limit'))) return { magnification };
      const column = designColumnSection({ id: m.name, b: i.b, h: i.h, fc: i.fc, fy: i.fy, fys: i.fys, Vu: i.Vu, momentsIncludeMagnification: !!magnification,
        demands: [{ Pu: i.Pu, M3: magnification?.axis3.moment ?? i.Mu3, M2: magnification?.axis2.moment ?? i.Mu2,
          name: magnification ? 'แรงที่ใช้หลังตรวจความชะลูดทั้งสองแกน' : 'ค่าที่ป้อน' }],
      });
      return { column, magnification };
    }
    case 'footing': return { footing: designFootingSection({ node: m.name, ...m.input }) };
    case 'slab': {
      const i = m.input;
      const fake = { materials: [{ fc: i.fc, fy: i.fy }], sections: [{ id: 'BEAM', shape: { kind: 'rect', b: 0.3, h: 0.6 } }] } as unknown as Model;
      return { slab: designSlab(fake, { id: m.name, story: '', x0: 0, y0: 0, x1: i.lx, y1: i.ly, z: 0, type: i.type, thickness: i.t, dead: i.dead, live: i.live, continuous: i.cont }, code) };
    }
    case 'stair': return { stair: designStair({ ...m.input, name: m.name }) };
    case 'wall': return { wall: designPrecastWall({ ...m.input, name: m.name }) };
    case 'pilecap': return { pilecap: designPileCap({ ...m.input, id: m.name }) };
    case 'mat': return { mat: designMat({ ...m.input, id: m.name }) };
  }
}
const statusOf = (o: Out) => (o.beam ?? o.column ?? o.footing ?? o.slab ?? o.stair ?? o.wall ?? o.pilecap ?? o.mat)?.status ?? 'fail';
const STC = { ok: 'ok', warn: 'warn', fail: 'bad' } as const;
const STT = { ok: 'ผ่าน', warn: 'ตรวจเพิ่ม', fail: 'ไม่ผ่าน' } as const;

function RibbonBtn({ icon, label, onClick, pressed }: { icon: ReactNode; label: string; onClick: () => void; pressed?: boolean }) {
  return <button className="tool" onClick={onClick} aria-pressed={pressed} style={{ minWidth: 64, height: 64 }}>{icon}<span>{label}</span></button>;
}

/** Inputs of one member */
function Inputs({ m, set }: { m: DM; set: (m: DM) => void }) {
  const up = <T extends DM>(patch: Partial<T['input']>) => set({ ...m, input: { ...m.input, ...patch } } as DM);
  const g2 = { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 } as const;
  const mat = (i: { fc: number; fy: number; fys?: number }) => (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${i.fys !== undefined ? 3 : 2},minmax(0,1fr))`, gap: 10 }}>
      <NumField label="f'c" unit="MPa" value={i.fc} min={15} max={80} onChange={(v) => up({ fc: v })} />
      <SelectField label="fy" value={i.fy} options={STEEL_GRADES} onChange={(v) => up({ fy: v })} />
      {i.fys !== undefined && <SelectField label="fys" value={i.fys} options={STEEL_GRADES} onChange={(v) => up({ fys: v })} />}
    </div>
  );
  switch (m.kind) {
    case 'beam': { const i = m.input; return (<>
      <div style={g2}><NumField label="b" unit="mm" value={i.b} min={100} max={2000} onChange={(v) => up({ b: v })} /><NumField label="h" unit="mm" value={i.h} min={150} max={3000} onChange={(v) => up({ h: v })} /></div>
      <NumField label="ช่วงคาน L" unit="m" value={i.L} min={0.5} max={30} onChange={(v) => up({ L: v })} />
      {mat(i)}
      <div style={g2}>
        <NumField label="Mu⁻ ปลาย i" unit="kN·m" value={i.mTopI} min={0} max={1e5} onChange={(v) => up({ mTopI: v })} />
        <NumField label="Mu⁻ ปลาย j" unit="kN·m" value={i.mTopJ} min={0} max={1e5} onChange={(v) => up({ mTopJ: v })} />
        <NumField label="Mu⁺ กลางช่วง" unit="kN·m" value={i.mBot} min={0} max={1e5} onChange={(v) => up({ mBot: v })} />
        <NumField label="Vu ที่ระยะ d" unit="kN" value={i.Vu} min={0} max={1e5} onChange={(v) => up({ Vu: v })} />
        <NumField label="Tu" unit="kN·m" value={i.Tu} min={0} max={1e4} onChange={(v) => up({ Tu: v })} />
        <NumField label="Δ ใช้งาน" unit="mm" value={Math.round(i.defl * 10000) / 10} min={0} max={500} onChange={(v) => up({ defl: v / 1000 })} />
      </div>
    </>); }
    case 'column': { const i = m.input; return (<>
      <div style={g2}><NumField label="b" unit="mm" value={i.b} min={150} max={3000} onChange={(v) => up({ b: v })} /><NumField label="h" unit="mm" value={i.h} min={150} max={3000} onChange={(v) => up({ h: v })} /></div>
      {mat(i)}
      <div style={g2}>
        <NumField label="Pu (อัด +)" unit="kN" value={i.Pu} min={-1e5} max={1e6} onChange={(v) => up({ Pu: v })} />
        <NumField label="Vu" unit="kN" value={i.Vu} min={0} max={1e5} onChange={(v) => up({ Vu: v })} />
        <NumField label="Mu3 (รอบแกนหลัก)" unit="kN·m" value={i.Mu3} min={0} max={1e5} onChange={(v) => up({ Mu3: v })} />
        <NumField label="Mu2 (รอบแกนรอง)" unit="kN·m" value={i.Mu2} min={0} max={1e5} onChange={(v) => up({ Mu2: v })} />
      </div>
      <Toggle label="ตรวจความชะลูดเสาในโครงข้อแข็งไร้การเคลื่อนข้าง · ACI 318-19" checked={!!i.nonsway}
        onChange={(enabled) => up({ nonsway: enabled ? { length2: 3, length3: 3, k2: 1, k3: 1, sustained: 1 } : undefined })} />
      {i.nonsway && <>
        <p className="dim">ใช้ Pu และโมเมนต์อันดับหนึ่งจากชุดโหลดเดียวกัน ระบุ k และความยาวไร้ค้ำยันของแต่ละแกน</p>
        <div style={g2}>
          <NumField label="ความยาวไร้ค้ำยัน ℓu2" unit="m" value={i.nonsway.length2} min={0.1} max={100} onChange={(length2) => up({ nonsway: { ...i.nonsway!, length2 } })} />
          <NumField label="ตัวคูณความยาว k2" value={i.nonsway.k2} min={0.1} max={10} onChange={(k2) => up({ nonsway: { ...i.nonsway!, k2 } })} />
          <NumField label="ความยาวไร้ค้ำยัน ℓu3" unit="m" value={i.nonsway.length3} min={0.1} max={100} onChange={(length3) => up({ nonsway: { ...i.nonsway!, length3 } })} />
          <NumField label="ตัวคูณความยาว k3" value={i.nonsway.k3} min={0.1} max={10} onChange={(k3) => up({ nonsway: { ...i.nonsway!, k3 } })} />
        </div>
        <NumField label="สัดส่วนแรงอัดค้าง βdns" value={i.nonsway.sustained} min={0} max={1}
          onChange={(sustained) => up({ nonsway: { ...i.nonsway!, sustained } })} />
      </>}
    </>); }
    case 'footing': { const i = m.input; return (<>
      <NumField label="ขนาดเสา c" unit="mm" value={i.c} min={150} max={2000} onChange={(v) => up({ c: v })} />
      <div style={g2}>
        <NumField label="Ps (D + L)" unit="kN" value={i.Ps} min={0} max={1e5} onChange={(v) => up({ Ps: v })} />
        <NumField label="Pu" unit="kN" value={i.Pu} min={0} max={1e5} onChange={(v) => up({ Pu: v })} />
      </div>
      <NumField label="qa" unit="kN/m²" value={i.qa} min={20} max={2000} onChange={(v) => up({ qa: v })} />
      {mat(i)}
    </>); }
    case 'slab': { const i = m.input; return (<>
      <SelectField<SlabPanel['type']> label="ชนิดพื้น" value={i.type} options={[{ v: 'two-way', l: 'สองทาง' }, { v: 'one-way-x', l: 'ทางเดียว (พาด lx)' }, { v: 'one-way-y', l: 'ทางเดียว (พาด ly)' }, { v: 'cantilever', l: 'พื้นยื่น' }, { v: 'plank', l: 'แผ่นสำเร็จ + topping' }]} onChange={(v) => up({ type: v })} />
      <div style={g2}>
        <NumField label="lx" unit="m" value={i.lx} min={0.5} max={15} onChange={(v) => up({ lx: v })} />
        <NumField label="ly" unit="m" value={i.ly} min={0.5} max={15} onChange={(v) => up({ ly: v })} />
        <NumField label="ความหนา" unit="m" value={i.t} min={0.06} max={0.6} onChange={(v) => up({ t: v })} />
        <span />
        <NumField label="DL รวมน้ำหนักพื้น" unit="kN/m²" value={i.dead} min={0} max={50} onChange={(v) => up({ dead: v })} />
        <NumField label="LL" unit="kN/m²" value={i.live} min={0} max={50} onChange={(v) => up({ live: v })} />
      </div>
      <span className="lbl">ขอบที่ต่อเนื่อง</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {(['x = 0', 'x = lx', 'y = 0', 'y = ly'] as const).map((l, k) => <Toggle key={l} label={l} checked={i.cont[k]} onChange={(v) => up({ cont: i.cont.map((c, q) => (q === k ? v : c)) as SlabIn['cont'] })} />)}
      </div>
      {mat(i)}
    </>); }
    case 'stair': { const i = m.input; return (<>
      <div style={g2}>
        <NumField label="ช่วงบันได (ราบ)" unit="m" value={i.span} min={0.5} max={10} onChange={(v) => up({ span: v })} />
        <NumField label="กว้าง" unit="m" value={i.width} min={0.6} max={5} onChange={(v) => up({ width: v })} />
        <NumField label="ลูกตั้ง" unit="m" value={i.riser} min={0.1} max={0.25} onChange={(v) => up({ riser: v })} />
        <NumField label="ลูกนอน" unit="m" value={i.tread} min={0.2} max={0.4} onChange={(v) => up({ tread: v })} />
        <NumField label="ท้องบันได" unit="m" value={i.t} min={0.08} max={0.4} onChange={(v) => up({ t: v })} />
        <NumField label="ผิว + ราว" unit="kN/m²" value={i.finish} min={0} max={10} onChange={(v) => up({ finish: v })} />
        <NumField label="LL" unit="kN/m²" value={i.ll} min={0} max={10} onChange={(v) => up({ ll: v })} />
      </div>
      <Toggle label="ต่อเนื่องเข้าชานพัก/คาน (wL²/10)" checked={i.continuous} onChange={(v) => up({ continuous: v })} />
      {mat(i)}
    </>); }
    case 'pilecap': { const i = m.input; return (<>
      <div style={g2}>
        <SelectField<number> label="จำนวนเสาเข็ม" value={i.n} options={[1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => ({ v, l: `${v} ต้น` }))} onChange={(v) => up({ n: v })} />
        <NumField label="ขนาดเข็ม D" unit="m" value={i.D} min={0.15} max={2} onChange={(v) => up({ D: v })} />
        <NumField label="ระยะห่างเข็ม (0 = 3D)" unit="m" value={i.s ?? 0} min={0} max={6} onChange={(v) => up({ s: v > 0 ? v : undefined })} />
        <NumField label="ระยะขอบจากศูนย์เข็ม (0 = D)" unit="m" value={i.edge ?? 0} min={0} max={2} onChange={(v) => up({ edge: v > 0 ? v : undefined })} />
        <NumField label="น้ำหนักปลอดภัย/ต้น" unit="kN" value={i.Pa} min={10} max={1e5} onChange={(v) => up({ Pa: v })} />
        <NumField label="แรงถอนที่ยอมให้/ต้น" unit="kN" value={i.Pt ?? 0} min={0} max={1e5} onChange={(v) => up({ Pt: v })} />
        <NumField label="เสา cx" unit="m" value={i.cx} min={0.15} max={3} onChange={(v) => up({ cx: v })} />
        <NumField label="เสา cy" unit="m" value={i.cy} min={0.15} max={3} onChange={(v) => up({ cy: v })} />
      </div>
      <span className="lbl">แรงใช้งาน (D + L)</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
        <NumField label="P" unit="kN" value={i.P} min={0} max={1e6} onChange={(v) => up({ P: v })} />
        <NumField label="Mx" unit="kN·m" value={i.Mx} min={-1e5} max={1e5} onChange={(v) => up({ Mx: v })} />
        <NumField label="My" unit="kN·m" value={i.My} min={-1e5} max={1e5} onChange={(v) => up({ My: v })} />
      </div>
      <span className="lbl">แรงประลัย</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
        <NumField label="Pu" unit="kN" value={i.Pu} min={0} max={1e6} onChange={(v) => up({ Pu: v })} />
        <NumField label="Mux" unit="kN·m" value={i.Mux} min={-1e5} max={1e5} onChange={(v) => up({ Mux: v })} />
        <NumField label="Muy" unit="kN·m" value={i.Muy} min={-1e5} max={1e5} onChange={(v) => up({ Muy: v })} />
      </div>
      <NumField label="ความหนาฐานราก (0 = เลือกให้)" unit="m" value={i.t ?? 0} min={0} max={4} onChange={(v) => up({ t: v })} />
      {mat(i)}
    </>); }
    case 'mat': { const i = m.input; return (<>
      <div style={g2}>
        <NumField label="Lx" unit="m" value={i.Lx} min={2} max={200} onChange={(v) => up({ Lx: v })} />
        <NumField label="Ly" unit="m" value={i.Ly} min={2} max={200} onChange={(v) => up({ Ly: v })} />
        <NumField label="ความหนา" unit="m" value={i.t} min={0.3} max={4} onChange={(v) => up({ t: v })} />
        <NumField label="qa" unit="kPa" value={i.qa} min={20} max={2000} onChange={(v) => up({ qa: v })} />
      </div>
      <div className="field">
        <label htmlFor="mat-cols">เสา: ชื่อ, x, y, P ใช้งาน, Pu, ขนาดเสา (m) · บรรทัดละต้น · จุดอ้างอิงมุมซ้ายล่าง</label>
        <textarea id="mat-cols" className="input num" rows={8} style={{ height: 'auto', fontFamily: 'var(--mono)', fontSize: 12.5 }} defaultValue={i.columns.map((c) => [c.id, c.x, c.y, c.P, c.Pu, c.c].join(', ')).join('\n')}
          onBlur={(e) => { const cols = e.target.value.split('\n').map((l) => l.split(',').map((x) => x.trim())).filter((r) => r.length >= 6 && r.slice(1).every((x) => Number.isFinite(parseFloat(x)))).map((r) => ({ id: r[0], x: +r[1], y: +r[2], P: +r[3], Pu: +r[4], c: +r[5] })); if (cols.length) up({ columns: cols }); }} />
      </div>
      {mat(i)}
    </>); }
    case 'wall': { const i = m.input; return (<>
      <div style={g2}>
        <NumField label="ความยาวผนัง" unit="m" value={i.length} min={1} max={60} onChange={(v) => up({ length: v })} />
        <NumField label="ความหนาแผ่น" unit="m" value={i.t} min={0.1} max={0.4} onChange={(v) => up({ t: v })} />
        <NumField label="แผ่นกว้างสุด (ขนส่ง/เครน)" unit="m" value={i.maxPanelWidth} min={0.8} max={8} onChange={(v) => up({ maxPanelWidth: v })} />
        <NumField label="ส่วนทึบน้อยสุดข้างช่องเปิด" unit="m" value={i.minPier} min={0.2} max={1.5} onChange={(v) => up({ minPier: v })} />
        <NumField label="รอยต่อแนวดิ่ง" unit="m" value={i.jointV} min={0.01} max={0.1} onChange={(v) => up({ jointV: v })} />
        <NumField label="grout แนวนอน" unit="m" value={i.jointH} min={0.01} max={0.05} onChange={(v) => up({ jointH: v })} />
      </div>
      <div className="field"><label htmlFor="w-st">ความสูงชั้น ล่างขึ้นบน (m)</label><input id="w-st" className="input num" defaultValue={i.storyHeights.join(', ')} onBlur={(e) => { const v = e.target.value.split(/[,\s]+/).map(Number).filter((x) => x > 0); if (v.length) up({ storyHeights: v, storyShear: v.map((_, k) => i.storyShear[k] ?? 0) }); }} /></div>
      <div className="field"><label htmlFor="w-v">แรงเฉือนในระนาบต่อชั้น Vu ล่างขึ้นบน (kN)</label><input id="w-v" className="input num" defaultValue={i.storyShear.join(', ')} onBlur={(e) => { const v = e.target.value.split(/[,\s]+/).map(Number).filter((x) => x >= 0); up({ storyShear: i.storyHeights.map((_, k) => v[k] ?? 0) }); }} /></div>
      <span className="lbl">ช่องเปิด (ซ้ำทุกชั้น) · x จากต้นผนัง, กว้าง, ระดับขอบล่าง, สูง (m)</span>
      {i.openings.map((o, k) => (
        <div key={k} style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr)) auto', gap: 6, alignItems: 'center' }}>
          {(['x', 'w', 'sill', 'h'] as const).map((f) => <input key={f} className="input num" aria-label={`ช่องเปิด ${k + 1} ${f}`} defaultValue={o[f]} onBlur={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v) && v >= 0) up({ openings: i.openings.map((x, q) => (q === k ? { ...x, [f]: v } : x)) }); }} style={{ height: 34 }} />)}
          <button className="icon-btn" style={{ width: 32, height: 32 }} aria-label={`ลบช่องเปิด ${k + 1}`} onClick={() => up({ openings: i.openings.filter((_, q) => q !== k) })}><Trash2 size={14} /></button>
        </div>
      ))}
      <button className="btn" onClick={() => up({ openings: [...i.openings, { x: 0.5, w: 0.9, sill: 0, h: 2.1 }] })}><Plus size={14} />เพิ่มช่องเปิด</button>
      <div style={g2}>
        <NumField label="พื้นแต่ละชั้น DL" unit="kN/m" value={i.floorDL} min={0} max={500} onChange={(v) => up({ floorDL: v })} />
        <NumField label="พื้นแต่ละชั้น LL" unit="kN/m" value={i.floorLL} min={0} max={500} onChange={(v) => up({ floorLL: v })} />
        <NumField label="หลังคา DL" unit="kN/m" value={i.roofDL} min={0} max={500} onChange={(v) => up({ roofDL: v })} />
        <NumField label="หลังคา LL" unit="kN/m" value={i.roofLL} min={0} max={500} onChange={(v) => up({ roofLL: v })} />
        <NumField label="แรงดันลมตั้งฉากผนัง" unit="kN/m²" value={i.windP} min={0} max={10} onChange={(v) => up({ windP: v })} />
        <SelectField label="เหล็กในปลอกต่อ" value={i.sleeveBar} options={[{ v: 16, l: 'DB16' }, { v: 20, l: 'DB20' }, { v: 25, l: 'DB25' }]} onChange={(v) => up({ sleeveBar: v })} />
        <NumField label="SWL หูยก/ตัว" unit="kN" value={i.liftSWL} min={5} max={200} onChange={(v) => up({ liftSWL: v })} />
        <NumField label="พิกัดเครน" unit="t" value={i.craneT} min={1} max={100} onChange={(v) => up({ craneT: v })} />
        <NumField label="f'c แผ่น" unit="MPa" value={i.fc} min={20} max={80} onChange={(v) => up({ fc: v })} />
        <NumField label="f'c grout" unit="MPa" value={i.fcGrout} min={20} max={100} onChange={(v) => up({ fcGrout: v })} />
      </div>
      <SelectField label="fy" value={i.fy} options={STEEL_GRADES} onChange={(v) => up({ fy: v })} />
      <Toggle label="ผิวรอยต่อทำหยาบ 6 mm (μ = 1.0)" checked={i.roughened} onChange={(v) => up({ roughened: v })} />
    </>); }
  }
}

function ColumnMagnificationTable({ input, result }: { input: ColIn; result: Out['magnification'] }) {
  if (!result) return <p role="alert" className="err">ตรวจขนาดหน้าตัด ความยาวไร้ค้ำยัน k และสัดส่วนแรงอัดค้าง</p>;
  const status = { waived: input.Pu <= 0 ? 'Pu ≤ 0' : 'kℓu/r ≤ 22', magnified: 'ใช้โมเมนต์ออกแบบ',
    unstable: 'Pu ≥ 0.75Pc', 'above-limit': 'δ > 1.40 · ต้องปรับแบบ' };
  const value = (number?: number) => number === undefined ? '–' : fmt(number, 2);
  return <section>
    <h3>การขยายโมเมนต์เสา · ACI 318-19</h3>
    <p className="dim">Ec = 4,700√f'c · EIeff = 0.4 EcIg/(1 + βdns) · Pc = π²EIeff/(kℓu)² · δ = max(1, Cm/(1 − Pu/(0.75Pc))) ใช้ Cm = 1</p>
    <p className="dim">Pu {fmt(input.Pu, 2)} kN · βdns {fmt(input.nonsway?.sustained ?? 1, 2)} · Mmin = Pu(15 + 0.03d) เมื่อ d เป็นความลึกเต็มหน้าตัดในทิศที่ตรวจ หน่วย mm</p>
    <table className="table" aria-label="ขยายโมเมนต์เสาทั้งสองแกน">
      <thead><tr><th>แกน</th><th>kℓu/r</th><th>EIeff (kN·m²)</th><th>Pc (kN)</th><th>Mu (kN·m)</th><th>Mmin (kN·m)</th><th>δ</th><th>โมเมนต์หลังขยาย (kN·m)</th><th>ผลตรวจ</th></tr></thead>
      <tbody>{([['2', result.axis2], ['3', result.axis3]] as const).map(([name, axis]) => <tr key={name}>
        <th scope="row">{name}</th><td>{value(axis.slenderness)}</td><td>{value(axis.EI / 1e9)}</td><td>{value(axis.Pc)}</td>
        <td>{value(axis.firstOrderMoment)}</td><td>{value(axis.minimum)}</td><td>{value(axis.factor)}</td><td>{value(axis.moment)}</td>
        <td className={axis.status === 'unstable' || axis.status === 'above-limit' ? 'err' : undefined}>{status[axis.status]}</td>
      </tr>)}</tbody>
    </table>
  </section>;
}

function Results({ m, o, panel, setPanel }: { m: DM; o: Out; panel: string | null; setPanel: (id: string | null) => void }) {
  if (o.beam) { const d = o.beam, i = (m as Extract<DM, { kind: 'beam' }>).input; return (<>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 8, alignItems: 'center' }}><BeamSection d={d} at="support" /><BeamSection d={d} at="mid" /><BeamElevation d={d} /></div>
    <div className="page" style={{ width: '100%', minHeight: 0, margin: 0, padding: 16, boxShadow: 'none', border: '1px solid var(--line)' }}><BeamCalc d={d} fc={i.fc} fy={i.fy} fys={i.fys} /></div>
  </>); }
  if (m.kind === 'column') {
    const c = o.column;
    return <>
      {m.input.nonsway && <ColumnMagnificationTable input={m.input} result={o.magnification} />}
      {c && <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8, alignItems: 'center' }}><ColumnSection c={c} /><PMChart c={c} /></div>
        <div className="page" style={{ width: '100%', minHeight: 0, margin: 0, padding: 16, boxShadow: 'none', border: '1px solid var(--line)' }}><ColumnCalc c={c} /></div>
      </>}
    </>;
  }
  if (o.footing) { const f = o.footing, i = (m as Extract<DM, { kind: 'footing' }>).input; return (<>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8, alignItems: 'center' }}><FootingPlan f={f} />
      <div className="page" style={{ width: '100%', minHeight: 0, margin: 0, padding: 16, boxShadow: 'none', border: '1px solid var(--line)' }}><FootingCalc f={f} qa={i.qa} /></div></div>
  </>); }
  if (o.pilecap) { const r = o.pilecap; const i = r.input; return (<>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px,1fr) 1.3fr', gap: 10, alignItems: 'start' }}>
      <PileCapPlan r={r} />
      <table className="table"><tbody>
        {[
          ['ขนาดฐานราก', `${fmt(r.Bx, 2)} × ${fmt(r.By, 2)} × ${fmt(r.t, 2)} m · d = ${fmt(r.d * 1000, 0)} mm · น้ำหนัก ${fmt(r.Wcap, 0)} kN`],
          ['แรงในเข็มสูงสุด/ต่ำสุด', `${fmt(r.Rmax, 0)} / ${fmt(r.Rmin, 0)} kN (ยอมให้ ${i.Pa} kN)`],
          ['เฉือนทะลุรอบเสา', `Vu ${fmt(r.punch.Vu, 0)} / φVc ${fmt(r.punch.phiVc, 0)} kN · b0 ${fmt(r.punch.b0, 2)} m`],
          ['เฉือนทางเดียว X / Y', `${fmt(r.shearX.Vu, 0)} / ${fmt(r.shearX.phiVc, 0)} · ${fmt(r.shearY.Vu, 0)} / ${fmt(r.shearY.phiVc, 0)} kN`],
          ['โมเมนต์ที่ผิวเสา', `Mu,x ${fmt(r.Mx, 1)} · Mu,y ${fmt(r.My, 1)} kN·m`],
          ['เหล็กล่างแนว X', r.barsX],
          ['เหล็กล่างแนว Y', r.barsY],
        ].map(([k, v]) => <tr key={k}><td className="mute">{k}</td><td>{v}</td></tr>)}
      </tbody></table>
    </div>
    <div className="page" style={{ width: '100%', minHeight: 0, margin: 0, padding: 16, boxShadow: 'none', border: '1px solid var(--line)' }}>
      <div className="eq">{`Ri = (P + Wcap)/n ± Mx·yi/Σy² ± My·xi/Σx²  (ฐานรากแข็ง)
เฉือนทะลุที่ d/2 จากผิวเสา: Vu = Pu − ΣRu(เข็มภายในเส้นวิกฤต) ; φVc = 0.75 · min(0.33, 0.17(1+2/β), 0.083(αs d/b0 + 2)) √f'c · b0 · d
เฉือนทางเดียวที่ d จากผิวเสา: Vu = ΣRu(เข็มนอกหน้าตัด) ; φVc = 0.75 · 0.17 √f'c · B · d
Mu = ΣRu · (ระยะจากศูนย์เข็มถึงผิวเสา) ; As ≥ 0.0018 B t`}</div>
      {r.notes.map((n) => <p key={n} className={r.status === 'ok' ? '' : 'warn'} style={{ margin: '6px 0 0' }}>{n}</p>)}
    </div>
  </>); }
  if (o.mat) { const r = o.mat; return (<>
    <MatPlan r={r} />
    <table className="table"><tbody>
      {[
        ['น้ำหนักรวม R', `${fmt(r.R, 0)} kN (ฐานราก ${fmt(r.W, 0)} kN) · เยื้องศูนย์ ex ${fmt(r.ex, 3)} ey ${fmt(r.ey, 3)} m`],
        ['แรงดันดิน', `สูงสุด ${fmt(r.qmax, 1)} · ต่ำสุด ${fmt(r.qmin, 1)} kPa (ยอมให้ ${r.input.qa})`],
        ['เหล็กแนว X', `${r.barsX} · Mu ${fmt(r.Mx, 1)} kN·m/m`],
        ['เหล็กแนว Y', `${r.barsY} · Mu ${fmt(r.My, 1)} kN·m/m`],
      ].map(([k, v]) => <tr key={k}><td className="mute">{k}</td><td>{v}</td></tr>)}
    </tbody></table>
    <table className="table">
      <thead><tr><th>เสา</th><th>ตำแหน่ง</th><th className="r">Vu</th><th className="r">φVc</th><th className="r">R</th></tr></thead>
      <tbody>{r.punch.map((p) => <tr key={p.id}><td>{p.id}</td><td>{p.where}</td><td className="r num">{fmt(p.Vu, 0)}</td><td className="r num">{fmt(p.phiVc, 0)}</td><td className="r"><span className={`chip ${p.Vu <= p.phiVc ? 'ok' : 'bad'}`}>{ratioText(p.Vu / p.phiVc)}</span></td></tr>)}</tbody>
    </table>
    {r.notes.map((n) => <p key={n} className="dim" style={{ margin: 0, fontSize: 12.5 }}>{n}</p>)}
  </>); }
  if (o.slab) { const s = o.slab; return (
    <table className="table"><tbody>
      {[['ช่วงสั้น', `ล่าง ${s.short.bars} · บน ${s.short.barsNeg} · M⁺ ${fmt(s.short.pos, 2)} / M⁻ ${fmt(s.short.neg, 2)} kN·m/m`], ['ช่วงยาว', `ล่าง ${s.long.bars} · บน ${s.long.barsNeg} · M⁺ ${fmt(s.long.pos, 2)} / M⁻ ${fmt(s.long.neg, 2)} kN·m/m`], ['wu', `${fmt(s.wu, 2)} kN/m²`], ['ความหนาต่ำสุด', `${fmt(s.tmin * 100, 1)} cm (ใช้ ${fmt(s.t * 100, 0)} cm)`]].map(([k, v]) => <tr key={k}><td className="mute">{k}</td><td>{v}</td></tr>)}
      {s.notes.map((n) => <tr key={n}><td colSpan={2} className="dim" style={{ fontSize: 12.5 }}>{n}</td></tr>)}
    </tbody></table>
  ); }
  if (o.stair) { const s = o.stair; return (<>
    <StairSection s={s} />
    <div className="page" style={{ width: '100%', minHeight: 0, margin: 0, padding: 16, boxShadow: 'none', border: '1px solid var(--line)' }}>
      <div className="eq">{`cos θ = ลูกนอน / √(ลูกนอน² + ลูกตั้ง²) = ${fmt(s.cos, 3)}
DL = 24 (t / cos θ + R / 2) + ผิว = ${fmt(s.dl, 2)} kN/m² ;  wu = 1.2 DL + 1.6 LL = ${fmt(s.wu, 2)} kN/m²
Mu = wu L² / ${s.input.continuous ? 10 : 8} = ${fmt(s.Mu, 2)} kN·m/m ;  d = ${fmt(s.d, 0)} mm  →  As = ${fmt(s.As, 0)} mm²/m  →  ${s.main}
Vu = wu L / 2 = ${fmt(s.Vu, 2)} kN/m ;  φVc = 0.75 × 0.17 √f'c b d = ${fmt(s.phiVc, 1)} kN/m  ${s.Vu <= s.phiVc ? '✓' : '✗'}
แรงลงคานรองรับ: D ${fmt(s.reaction.D, 2)} kN/m · L ${fmt(s.reaction.L, 2)} kN/m (ต่อความกว้าง 1 m)`}</div>
      {s.notes.map((n) => <p key={n} className="warn">{n}</p>)}
    </div>
  </>); }
  if (o.wall) { const r = o.wall; const sel = r.panels.find((p) => p.id === panel) ?? r.panels[0]; return (<>
    <WallElevation r={r} selected={sel?.id} onPick={setPanel} />
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <div className="glass" style={{ padding: 10, boxShadow: 'none' }}><strong style={{ fontSize: 13 }}>รอยต่อแนวนอน (ฐานแผ่น)</strong><HorizontalJoint r={r} /></div>
      <div className="glass" style={{ padding: 10, boxShadow: 'none' }}><strong style={{ fontSize: 13 }}>รอยต่อแนวดิ่ง (แปลน)</strong><VerticalJoint r={r} /></div>
    </div>
    {sel && (
      <table className="table">
        <thead><tr><th colSpan={2}>แผ่น {sel.id} · ชั้น {sel.story} · {fmt(sel.width, 2)} × {fmt(sel.height, 2)} m · <span className={`chip ${STC[sel.status]}`}>{STT[sel.status]} {ratioText(sel.ratio)}</span></th></tr></thead>
        <tbody>
          {[
            ['น้ำหนักแผ่น', `${fmt(sel.weight, 1)} kN = ${fmt(sel.tonnes, 2)} t · หูยก ${sel.inserts} ตัว`],
            ['แรงอัด Pu / φPn', `${fmt(sel.Pu, 0)} / ${fmt(sel.phiPn, 0)} kN (φ0.55f'cAg[1 − (klc/32h)²])`],
            ['โมเมนต์นอกระนาบ Mu / φMn', `${fmt(sel.Mu, 2)} / ${fmt(sel.phiMn, 2)} kN·m`],
            ['เหล็กแนวดิ่ง / แนวนอน', `${sel.vertBars} / ${sel.horzBars}`],
            ['รอยต่อแนวนอน Vu / φVn', `${fmt(sel.Vu, 1)} / ${fmt(sel.phiVnJoint, 1)} kN · ปลอกต่อเหล็ก ${sel.sleeves} × DB${r.input.sleeveBar}`],
          ].map(([k, v]) => <tr key={k}><td className="mute">{k}</td><td>{v}</td></tr>)}
          {sel.notes.map((n) => <tr key={n}><td colSpan={2} style={{ color: 'var(--warn)' }}>{n}</td></tr>)}
        </tbody>
      </table>
    )}
    <table className="table"><tbody>
      <tr><td className="mute">โมเมนต์พลิกคว่ำที่ฐานผนัง</td><td>Mu {fmt(r.overturning.Mu, 0)} kN·m → แรงดึงปลายผนัง {fmt(r.overturning.T, 0)} kN → ปลอกต่อเหล็กปลายผนัง {r.overturning.endSleeves} × DB{r.input.sleeveBar}</td></tr>
      <tr><td className="mute">แรงแบกทานพื้น</td><td>{fmt(r.bearing.Pu, 1)} / {fmt(r.bearing.phiBn, 0)} kN/m (ระยะวาง {Math.round(r.bearing.length * 1000)} mm)</td></tr>
      {r.notes.map((n) => <tr key={n}><td colSpan={2} className="dim" style={{ fontSize: 12.5 }}>{n}</td></tr>)}
    </tbody></table>
  </>); }
  return null;
}

export default function DesignModule({ onBack, start }: { onBack: () => void; start?: Kind }) {
  const [members, setMembers] = useState<DM[]>(() => { try { return JSON.parse(localStorage.getItem(LS) ?? '[]') as DM[]; } catch { return []; } });
  const [sel, setSel] = useState<string | null>(null);
  const [newKind, setNewKind] = useState<Kind>(start ?? 'beam');
  const [newName, setNewName] = useState('');
  const [opts, setOpts] = useState<{ code: ConcreteDesignCode; fc: number; fy: number; fys: number }>({ code: 'eit', fc: 24, fy: 390, fys: 235 });
  const [table, setTable] = useState<'beam' | 'column' | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [report, setReport] = useState(false);
  const [standards, setStandards] = useState(false);

  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify(members)); } catch { /* storage unavailable */ } }, [members]);
  useEffect(() => {
    // members sent from the model (Design › UCC Design): design groups and selected members
    try {
      const raw = sessionStorage.getItem('ucc.design.import');
      if (!raw) return;
      sessionStorage.removeItem('ucc.design.import');
      const list = JSON.parse(raw) as DM[];
      if (list.length) { setMembers((m) => [...m.filter((x) => !list.some((y) => y.name === x.name && y.kind === x.kind)), ...list]); setSel(list[0].id); }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (start && !members.some((m) => m.kind === start)) {
      const m = blank(start, start === 'wall' ? 'W1' : 'X1', opts);
      setMembers((x) => [...x, m]);
      setSel(m.id);
    } else if (start && !sel) setSel(members.find((m) => m.kind === start)?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const out = useMemo(() => new Map(members.map((m) => { try { return [m.id, compute(m, opts.code)] as const; } catch { return [m.id, {} as Out] as const; } })), [members, opts.code]);
  const cur = members.find((m) => m.id === sel) ?? null;
  const add = (kind: Kind) => {
    const prefix = { beam: 'B', column: 'C', slab: 'S', footing: 'F', pilecap: 'PC', mat: 'MAT', stair: 'ST', wall: 'W' }[kind];
    let k = 1;
    while (members.some((m) => m.name === `${prefix}${k}`)) k++;
    const m = blank(kind, newName.trim() || `${prefix}${k}`, opts);
    setMembers([...members, m]);
    setSel(m.id);
    setNewName('');
  };
  const setCur = (m: DM) => setMembers(members.map((x) => (x.id === m.id ? m : x)));

  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', gridTemplateRows: '34px 96px 1fr', background: 'var(--bg)', minWidth: 760 }}>
      <div className="titlebar">
        <button className="btn" style={{ height: 28 }} onClick={onBack}><ArrowLeft size={14} />กลับ</button>
        <Logo size={20} /><strong style={{ fontFamily: 'var(--display)' }}>UCC Design</strong><span className="mute">ออกแบบรายชิ้นส่วน · {CONCRETE_DESIGN_CODES[opts.code]}</span>
        <span style={{ flex: 1 }} />
        <span className="dim" style={{ fontSize: 12 }}>เก็บรายการในเบราว์เซอร์นี้</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, padding: '6px 8px', background: 'var(--panel-solid)', borderBottom: '1px solid var(--line)', overflowX: 'auto' }}>
        <div className="toolgroup"><div style={{ display: 'flex', gap: 2 }}>
          <RibbonBtn icon={<Square size={22} />} label="Slab" onClick={() => add('slab')} />
          <RibbonBtn icon={<RectangleHorizontal size={22} />} label="Beam" onClick={() => add('beam')} />
          <RibbonBtn icon={<Columns3 size={22} />} label="Column" onClick={() => add('column')} />
          <RibbonBtn icon={<Layers size={22} />} label="Footing" onClick={() => add('footing')} />
          <RibbonBtn icon={<Glyph name="pile" size={24} />} label="Pile Cap" onClick={() => add('pilecap')} />
          <RibbonBtn icon={<Square size={22} />} label="Mat" onClick={() => add('mat')} />
          <RibbonBtn icon={<Glyph name="stair" size={24} />} label="Stair" onClick={() => add('stair')} />
          <RibbonBtn icon={<Glyph name="detail" size={24} />} label="Precast Wall" onClick={() => add('wall')} />
        </div><span>Reinforced Concrete</span></div>
        <div className="toolgroup"><div style={{ display: 'flex', gap: 2 }}>
          <RibbonBtn icon={<FileText size={22} />} label="Beam Table" pressed={table === 'beam'} onClick={() => setTable(table === 'beam' ? null : 'beam')} />
          <RibbonBtn icon={<FileText size={22} />} label="Column Table" pressed={table === 'column'} onClick={() => setTable(table === 'column' ? null : 'column')} />
        </div><span>Table</span></div>
        <div className="toolgroup"><div style={{ display: 'flex', gap: 2 }}>
          <RibbonBtn icon={<FileText size={22} />} label="Code Checks" onClick={() => setStandards(true)} />
          <RibbonBtn icon={<Printer size={22} />} label="Report" onClick={() => setReport(true)} />
        </div><span>รายการคำนวณ</span></div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '270px 1fr', minHeight: 0 }}>
        <aside style={{ borderRight: '1px solid var(--line)', background: 'var(--panel-solid)', overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <fieldset style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <legend className="lbl" style={{ padding: '0 4px' }}>Add new member</legend>
            <SelectField<Kind> label="Type" value={newKind} options={(Object.keys(KIND_TH) as Kind[]).map((k) => ({ v: k, l: KIND_TH[k] }))} onChange={setNewKind} />
            <div className="field"><label htmlFor="nm">Name</label><input id="nm" className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="อัตโนมัติ" /></div>
            <button className="btn btn-primary" onClick={() => add(newKind)}><Plus size={14} />Add</button>
          </fieldset>
          <div style={{ fontSize: 13.5 }}>
            <strong>RC Design Procedure</strong>
            <details open style={{ marginTop: 6 }}>
              <summary style={{ cursor: 'pointer' }}>Option</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 0 4px 12px' }}>
                <SelectField<ConcreteDesignCode> label="Design Code" value={opts.code} options={[{ v: 'eit', l: CONCRETE_DESIGN_CODES.eit }, { v: 'aci', l: CONCRETE_DESIGN_CODES.aci }]}
                  onChange={(v) => setOpts({ ...opts, code: v })} />
                <span className="dim">{CONCRETE_DESIGN_SCOPE[opts.code]}</span>
                <NumField label="f'c เริ่มต้น" unit="MPa" value={opts.fc} min={15} max={80} onChange={(v) => setOpts({ ...opts, fc: v })} />
                <SelectField label="Rebar fy เริ่มต้น" value={opts.fy} options={STEEL_GRADES} onChange={(v) => setOpts({ ...opts, fy: v })} />
                <SelectField label="Stirrup fys เริ่มต้น" value={opts.fys} options={STEEL_GRADES} onChange={(v) => setOpts({ ...opts, fys: v })} />
                <span className="dim" style={{ fontSize: 12 }}>Rebar DB: DB10–DB28 · RB9 · ระยะหุ้ม 40 / 20 / 75 mm</span>
              </div>
            </details>
            {(Object.keys(KIND_TH) as Kind[]).map((k) => {
              const list = members.filter((m) => m.kind === k);
              return (
                <details key={k} open={list.length > 0} style={{ marginTop: 4 }}>
                  <summary style={{ cursor: 'pointer' }}>{KIND_TH[k]} <span className="dim">({list.length})</span></summary>
                  {list.map((m) => {
                    const st = statusOf(out.get(m.id) ?? {});
                    return (
                      <button key={m.id} onClick={() => { setSel(m.id); setTable(null); }} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 0 10px', padding: '5px 8px', borderRadius: 7, border: 0, textAlign: 'left', background: sel === m.id ? 'var(--acc-soft)' : 'transparent', color: sel === m.id ? 'var(--acc)' : 'var(--ink)' }}>
                        <span className={`chip ${STC[st]}`} style={{ height: 10, width: 10, padding: 0 }} />{m.name}
                      </button>
                    );
                  })}
                </details>
              );
            })}
          </div>
        </aside>
        <main style={{ overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {table && (
            <section className="glass" style={{ padding: 14, boxShadow: 'none' }}>
              <h2 style={{ fontSize: 17, marginBottom: 8 }}>{table === 'beam' ? 'Beam Table · ตารางคาน' : 'Column Table · ตารางเสา'}</h2>
              <table className="table nowrap">
                {table === 'beam' ? (<>
                  <thead><tr><th>คาน</th><th>b×h</th><th>บน i</th><th>ล่าง</th><th>บน j</th><th>ปลอก</th><th className="r">R</th></tr></thead>
                  <tbody>{members.filter((m) => m.kind === 'beam').map((m) => { const d = out.get(m.id)?.beam; return d && <tr key={m.id} className="click" onClick={() => { setSel(m.id); setTable(null); }}><td><strong>{m.name}</strong></td><td>{d.b}×{d.h}</td><td>{d.barsTopI.label}</td><td>{d.barsBot.label}</td><td>{d.barsTopJ.label}</td><td>{d.stirrup}@{d.s}</td><td className="r"><span className={`chip ${STC[d.status]}`}>{ratioText(d.ratio)}</span></td></tr>; })}</tbody>
                </>) : (<>
                  <thead><tr><th>เสา</th><th>b×h</th><th>เหล็กยืน</th><th>ρ</th><th>ปลอก</th><th className="r">R</th></tr></thead>
                  <tbody>{members.filter((m) => m.kind === 'column').map((m) => { const c = out.get(m.id)?.column; return c && <tr key={m.id} className="click" onClick={() => { setSel(m.id); setTable(null); }}><td><strong>{m.name}</strong></td><td>{c.b}×{c.h}</td><td>{c.bars.label}</td><td>{fmt(c.rho * 100, 2)}%</td><td>{c.tie}@{c.s}</td><td className="r"><span className={`chip ${STC[c.status]}`}>{ratioText(c.ratio)}</span></td></tr>; })}</tbody>
                </>)}
              </table>
            </section>
          )}
          {!table && !cur && (
            <div style={{ margin: 'auto', textAlign: 'center', maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <Glyph name="section" color="var(--acc)" size={64} />
              <h2 style={{ fontSize: 22 }}>ออกแบบชิ้นส่วนทีละตัว</h2>
              <p className="mute" style={{ margin: 0 }}>เลือกชนิดจากแถบด้านบน ใส่ขนาดและแรง แล้วได้เหล็กเสริม รูปหน้าตัด และรายการคำนวณทันที หรือส่งกลุ่มออกแบบมาจากโมเดลด้วยเมนู Design › UCC Design</p>
            </div>
          )}
          {!table && cur && (() => {
            const o = out.get(cur.id) ?? {};
            const st = statusOf(o);
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 380px) 1fr', gap: 14, alignItems: 'start' }}>
                <section className="glass" style={{ padding: 14, boxShadow: 'none', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input className="input" aria-label="ชื่อชิ้นส่วน" value={cur.name} onChange={(e) => setCur({ ...cur, name: e.target.value })} style={{ fontWeight: 600 }} />
                    <button className="icon-btn" title="ทำสำเนา" aria-label="ทำสำเนา" onClick={() => { const c = { ...cur, id: uid(), name: `${cur.name}'`, input: JSON.parse(JSON.stringify(cur.input)) } as DM; setMembers([...members, c]); setSel(c.id); }}><Copy size={16} /></button>
                    <button className="icon-btn" title="ลบ" aria-label="ลบชิ้นส่วน" onClick={() => { setMembers(members.filter((m) => m.id !== cur.id)); setSel(null); }}><Trash2 size={16} /></button>
                  </div>
                  <span className="lbl">{KIND_TH[cur.kind]}</span>
                  <Inputs m={cur} set={setCur} />
                </section>
                <section className="glass" style={{ padding: 14, boxShadow: 'none', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <h2 style={{ fontSize: 18 }}>{cur.name}</h2>
                    <span className={`chip ${STC[st]}`}><span className="dot" />{STT[st]}</span>
                    <span style={{ flex: 1 }} />
                    <button className="btn" onClick={() => setReport(true)}><Printer size={15} />รายการคำนวณ</button>
                  </div>
                  <Results m={cur} o={o} panel={panel} setPanel={setPanel} />
                </section>
              </div>
            );
          })()}
        </main>
      </div>
      {standards && <EngineeringChecks onClose={() => setStandards(false)} initial="punching" name="UCC Design" storageKey="ucc.engineering.design" />}
      {report && (
        <div className="report-back" role="dialog" aria-label="รายการคำนวณ">
          <div className="no-print" style={{ position: 'sticky', top: 0, zIndex: 2, display: 'flex', gap: 10, alignItems: 'center', padding: '10px 16px', background: 'var(--panel-solid)', borderBottom: '1px solid var(--line)' }}>
            <strong style={{ flex: 1 }}>รายการคำนวณ · UCC Design · {members.length} ชิ้น</strong>
            <button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} />พิมพ์ / บันทึก PDF</button>
            <button className="icon-btn" onClick={() => setReport(false)} aria-label="ปิดรายการคำนวณ"><X size={18} /></button>
          </div>
          {members.map((m) => {
            const o = out.get(m.id) ?? {};
            const st = statusOf(o);
            return (
              <section key={m.id} className="page">
                <h2>{KIND_TH[m.kind]} {m.name} · <span className={st === 'ok' ? 'pass' : st === 'warn' ? 'warn' : 'fail'}>{STT[st]}</span></h2>
                <p style={{ color: '#5a6b80' }}>{CONCRETE_DESIGN_CODES[opts.code]} · {CONCRETE_DESIGN_SCOPE[opts.code]} · หน่วย kN, m, mm</p>
                <Results m={m} o={o} panel={null} setPanel={() => undefined} />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
