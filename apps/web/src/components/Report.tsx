import { Fragment } from 'react';
import { Printer, X } from 'lucide-react';
import {
  CONCRETE_DESIGN_CODES, CONCRETE_DESIGN_SCOPE, flexureAs, memberLength, phiMn,
  type AnalysisResult, type BeamDesign, type BuildingParams, type ColumnDesign, type DesignSummary, type FootingDesign, type LoadResult, type Model, type Op, type Status,
} from '@udomstr/solver';
import { fmt, ratioText } from '../lib/format';
import { APP_NAME, APP_VERSION, Logo } from './Brand';
import { BeamElevation, BeamGoverningTable, BeamSection, ColumnSection, FootingPlan, PMChart } from './RebarViews';
import { storyDrift } from '../lib/results';
import ReportPlan from './ReportPlan';
import { RegulationSummary } from './SeismicRegulation';
import CfdPressures from './CfdPressures';
import DptChecks from './DptChecks';
import { opText } from './opText';

const SLAB_TH: Record<string, string> = { 'two-way': 'สองทาง', 'one-way-x': 'ทางเดียว (พาด X)', 'one-way-y': 'ทางเดียว (พาด Y)', plank: 'แผ่นพื้นสำเร็จ + topping', cantilever: 'พื้นยื่น', 'post-tensioned': 'โพสเทนชัน · ยังไม่ได้ออกแบบ' };
const ST: Record<Status, [string, string]> = { ok: ['ผ่าน', 'pass'], warn: ['ตรวจเพิ่ม', 'warn'], fail: ['ไม่ผ่าน', 'fail'] };

function totals(model: Model, caseId: string) {
  const c = model.cases.find((x) => x.id === caseId);
  const F = [0, 0, 0];
  for (const l of model.nodalLoads) if (l.case === caseId) for (let k = 0; k < 3; k++) F[k] += l.F[k];
  for (const l of model.memberLoads) {
    if (l.case !== caseId) continue;
    const k = l.dir === 'GX' ? 0 : l.dir === 'GY' ? 1 : l.dir === 'GZ' ? 2 : -1;
    if (k < 0) continue;
    F[k] += ((l.w + (l.w2 ?? l.w)) / 2) * ((l.b ?? 1) - (l.a ?? 0)) * memberLength(model, l.member);
  }
  if (c?.selfWeight) {
    for (const m of model.members) {
      const sec = model.sections.find((s) => s.id === m.section)!;
      const mat = model.materials.find((x) => x.id === m.material)!;
      F[2] -= c.selfWeight * sec.A * mat.gamma * memberLength(model, m.id);
    }
  }
  return F;
}

export function BeamCalc({ d, fc, fy, fys }: { d: BeamDesign; fc: number; fy: number; fys: number }) {
  const line = (M: number, bars: BeamDesign['barsBot'], sign: string) => {
    const f = flexureAs(M, d.b, d.d, fc, fy);
    const Rn = (M * 1e6) / (0.9 * d.b * d.d * d.d);
    const a = (bars.As * fy) / (0.85 * fc * d.b);
    return `Mu${sign} = ${fmt(M, 2)} kN·m
Rn = Mu / (φ b d²) = ${fmt(M, 2)}×10⁶ / (0.9 × ${d.b} × ${fmt(d.d, 0)}²) = ${fmt(Rn, 3)} MPa
ρ = 0.85f'c/fy · [1 − √(1 − 2Rn / 0.85f'c)] = ${fmt(f.rho, 5)}
As,req = max(ρ b d, As,min) = ${fmt(f.As, 0)} mm²  →  ใช้ ${bars.label}  (As = ${fmt(bars.As, 0)} mm²)
a = As fy / (0.85 f'c b) = ${fmt(a, 1)} mm ;  φMn = 0.9 As fy (d − a/2) = ${fmt(phiMn(bars.As, d.b, d.d, fc, fy), 2)} kN·m  ${phiMn(bars.As, d.b, d.d, fc, fy) >= M ? '≥ Mu  ✓' : '< Mu  ✗'}`;
  };
  const Vc = (0.17 * Math.sqrt(fc) * d.b * d.d) / 1000;
  return (
    <>
      <div className="eq">{`b × h = ${d.b} × ${d.h} mm ;  d = h − 40 − ${d.stirrup === 'RB9' ? 9 : 10} − 10 = ${fmt(d.d, 0)} mm ;  L = ${fmt(d.L, 2)} m
f'c = ${fc} MPa ;  fy = ${fy} MPa ;  fys = ${fys} MPa ;  φ = 0.90 (ดัด), 0.75 (เฉือน)`}</div>
      <h3>โมเมนต์ลบ ปลาย i</h3>
      <div className="eq">{line(d.top.i, d.barsTopI, '⁻')}</div>
      <h3>โมเมนต์ลบ ปลาย j</h3>
      <div className="eq">{line(d.top.j, d.barsTopJ, '⁻')}</div>
      <h3>โมเมนต์ลบ (กลางช่วง)</h3>
      <div className="eq">{line(d.top.mid, d.barsTopI.As <= d.barsTopJ.As ? d.barsTopI : d.barsTopJ, '⁻')}</div>
      <h3>โมเมนต์บวกสูงสุด</h3>
      <div className="eq">{line(d.bot, d.barsBot, '⁺')}</div>
      <h3>แรงเฉือนในช่วง d ถึง L−d จากปลายสมาชิก</h3>
      <div className="eq">{`Vu = ${fmt(d.Vu, 2)} kN
Vc = 0.17 √f'c b d = ${fmt(Vc, 2)} kN
ใช้ ${d.stirrup} สองขา @ ${d.s} mm  →  φVn = 0.75 (Vc + Av fys d / s) = ${fmt(d.phiVn, 2)} kN  ${d.phiVn >= d.Vu ? '≥ Vu  ✓' : '< Vu  ✗'}`}</div>
      <h3>แรงบิดและการแอ่นตัว</h3>
      <div className="eq">{`Tu = ${fmt(d.Tu, 2)} kN·m ;  Tth = 0.75 × 0.083 √f'c (Acp² / pcp) = ${fmt(d.Tth, 2)} kN·m  ${d.Tu <= d.Tth ? '→ ละเลยแรงบิดได้  ✓' : '→ ต้องเสริมเหล็กรับแรงบิด'}
Δ (ชุดใช้งาน, ยืดหยุ่น หน้าตัดไม่แตกร้าว) = ${fmt(d.defl * 1000, 2)} mm ;  L/240 = ${fmt(d.deflAllow * 1000, 1)} mm  ${d.defl <= d.deflAllow ? '✓' : '✗'}`}</div>
    </>
  );
}

export function ColumnCalc({ c }: { c: ColumnDesign }) {
  const demand = c.critical;
  const source = demand?.source;
  const line = demand ? [
    `ชุดโหลด ${source?.combo ?? demand.name}${source ? ` · เสา ${source.member} · x = ${fmt(source.station, 3)} m · ผลอันดับ ${source.order}` : ''}`,
    `Pu = ${fmt(demand.Pu, 1)} kN · Mu3 = ${fmt(demand.M3, 2)} kN·m · Mu2 = ${fmt(demand.M2, 2)} kN·m`,
    `φPn ช่วง ${fmt(demand.tensionLimit, 1)} ถึง ${fmt(demand.compressionLimit, 1)} kN · ที่ Pu, φMn3 = ${fmt(demand.phiM3, 2)} kN·m และ φMn2 = ${fmt(demand.phiM2, 2)} kN·m`,
  ].join('\n') : 'ไม่มีชุดแรงควบคุมสำหรับหน้าตัดนี้';
  return (
    <div className="eq">{`b × h = ${c.b} × ${c.h} mm ;  เหล็กยืน ${c.bars.label} ;  As = ${fmt(c.bars.As, 0)} mm² ;  ρ = ${fmt(c.rho * 100, 2)}% (1%–6%)
${line}
อัตราส่วนควบคุม = ${fmt(c.ratio, 3)} · ตรวจแรงแกนและปฏิสัมพันธ์แบบเส้นตรง Mu3/φMn3 + Mu2/φMn2 ${c.ratio <= 1 ? '≤ 1.0' : '> 1.0'}
เหล็กปลอก ${c.tie} @ ${c.s} mm = min(16db, 48dt, ด้านแคบ)`}</div>
  );
}

export function FootingCalc({ f, qa }: { f: FootingDesign; qa: number }) {
  return (
    <div className="eq">{`Ps (D + L) = ${fmt(f.Ps, 1)} kN ;  qa = ${qa} kN/m²
B = √(1.1 Ps / qa) ปัดขึ้นทุก 5 cm = ${fmt(f.B, 2)} m ;  h = ${fmt(f.h, 2)} m ;  d = ${fmt(f.d, 0)} mm
Pu = ${fmt(f.Pu, 1)} kN ;  qu = Pu / B² = ${fmt(f.qu, 1)} kN/m²
เฉือนทะลุ: Vu = ${fmt(f.punch.Vu, 1)} kN ;  φVc = 0.75 × 0.33 √f'c b₀ d = ${fmt(f.punch.phiVc, 1)} kN  ${f.punch.Vu <= f.punch.phiVc ? '✓' : '✗'}
เฉือนทางเดียว: Vu = ${fmt(f.oneWay.Vu, 1)} kN ;  φVc = 0.75 × 0.17 √f'c B d = ${fmt(f.oneWay.phiVc, 1)} kN  ${f.oneWay.Vu <= f.oneWay.phiVc ? '✓' : '✗'}
Mu = qu B (B/2 − c/2)² / 2 = ${fmt(f.Mu, 1)} kN·m  →  ${f.bars}`}</div>
  );
}

export default function Report({ model, params, a, ds, ops, warnings, engineer, result, level, selected, onClose }: {
  model: Model; params: BuildingParams; a: AnalysisResult; ds: DesignSummary; ops: Op[]; warnings: string[]; engineer: string; result: LoadResult | null; level: number; selected: string[]; onClose: () => void;
}) {
  const mat = model.materials[0];
  const fc = mat.fc ?? 24, fy = mat.fy ?? 390, fys = mat.fys ?? 235;
  const qa = model.meta?.qa ?? 150;
  const date = new Date().toLocaleDateString('th-TH', { dateStyle: 'long' });
  const critBeam = [...ds.beams].sort((x, y) => y.ratio - x.ratio)[0];
  const critCol = [...ds.columns].sort((x, y) => y.ratio - x.ratio)[0];
  const critFoot = [...ds.footings].sort((x, y) => y.Pu - x.Pu)[0];
  const beamExample = ds.beams.find((beam) => selected.includes(beam.id)) ?? critBeam;
  const exampleMember = model.members.find((member) => member.id === beamExample?.id);
  const beamMaterial = beamExample?.designMaterial ?? model.materials.find((item) => item.id === exampleMember?.material) ?? mat;
  const sampleBeamIsSelected = !!beamExample && selected.includes(beamExample.id);
  const statusOf = (items: { status: Status }[]): Status | undefined => !items.length ? undefined
    : items.some((item) => item.status === 'fail') ? 'fail' : items.some((item) => item.status === 'warn') ? 'warn' : 'ok';
  const drawingLevel = model.nodes.some((node) => Math.abs(node.z - level) < 1e-6) ? level
    : model.meta?.stories?.at(-1)?.z ?? model.nodes.reduce((max, node) => Math.max(max, node.z), -Infinity);
  const supportIds = new Set(Object.keys(result?.reactions ?? {}));
  const supportLevels = model.nodes.filter((node) => supportIds.has(node.id)).map((node) => node.z);
  const supportLevel = supportLevels.length ? Math.min(...supportLevels) : undefined;
  const drawingTitle = model.meta?.stories?.find((story) => story.z === drawingLevel)?.name ?? `z = ${fmt(drawingLevel)} m`;
  const count = (s: Status) => [...ds.beams, ...ds.columns, ...ds.slabs, ...ds.footings].filter((x) => x.status === s).length;
  const levels = new Map<number, { ex: number; ey: number; wx: number; wy: number }>();
  const zOf = new Map(model.nodes.map((n) => [n.id, n.z]));
  for (const l of model.nodalLoads) {
    const z = zOf.get(l.node)!;
    const e = levels.get(z) ?? { ex: 0, ey: 0, wx: 0, wy: 0 };
    if (l.case === 'EX') e.ex += l.F[0];
    if (l.case === 'EY') e.ey += l.F[1];
    if (l.case === 'WX') e.wx += l.F[0];
    if (l.case === 'WY') e.wy += l.F[1];
    levels.set(z, e);
  }
  const stories = model.meta?.stories ?? [];
  const sw = model.meta?.seismicWeight ?? [];
  const seismic = model.meta?.lateral?.seismic;
  const seismicCases = model.cases.filter((c) => c.kind === 'seismic' || c.id === 'EX' || c.id === 'EY');
  const lateralCases = ['EX', 'EY', 'WX', 'WY'].filter((id) => a.cases[id]);
  const cfdCases = Object.entries(model.meta?.cfdWind ?? {}).filter(([id, item]) => !item.stale && a.cases[id]);
  const sum = (arr: number[]) => arr.reduce((s, v) => s + v, 0);
  const solverLabel = a.stats.solver === 'sparse' ? `Sparse LDLᵀ · ${a.stats.kernel === 'wasm' ? 'WASM' : 'JS'} · ${a.stats.ordering?.toUpperCase() ?? 'RCM'}` : 'Skyline LDLᵀ';

  return (
    <div className="report-back" role="dialog" aria-label="รายการคำนวณ">
      <div className="no-print" style={{ position: 'sticky', top: 0, zIndex: 2, display: 'flex', gap: 10, alignItems: 'center', padding: '10px 16px', background: 'var(--panel-solid)', borderBottom: '1px solid var(--line)' }}>
        <strong style={{ flex: 1 }}>รายการคำนวณ · {params.name}</strong>
        <button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} />พิมพ์ / บันทึก PDF</button>
        <button className="icon-btn" onClick={onClose} aria-label="ปิดรายการคำนวณ"><X size={18} /></button>
      </div>

      <section className="page">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 28 }}>
          <Logo size={40} />
          <div><div style={{ fontFamily: 'var(--display)', fontWeight: 700, fontSize: 18 }}>{APP_NAME}</div><div style={{ color: '#5a6b80' }}>รุ่น {APP_VERSION}</div></div>
        </div>
        <h1>รายการคำนวณออกแบบโครงสร้าง</h1>
        <p style={{ fontSize: 16, margin: '6px 0 18px' }}>{params.name}</p>
        <table>
          <tbody>
            <tr><th style={{ width: '32%' }}>วิศวกรผู้คำนวณ</th><td>{engineer}</td></tr>
            <tr><th>วันที่</th><td>{date}</td></tr>
            <tr><th>ระบบโครงสร้าง</th><td>โครงข้อแข็ง คสล. {params.storyHeights.length} ชั้น {params.diaphragm ? '· พื้นเป็น rigid diaphragm' : ''}</td></tr>
            <tr><th>วิธีวิเคราะห์</th><td>Direct stiffness {model.analysis?.dim ?? '3D'} · {solverLabel} · {a.stats.equations} สมการ</td></tr>
            {a.secondOrder && <tr><th>การวิเคราะห์อันดับสอง</th><td>{a.secondOrder.source === 'combo' ? 'Load Combination' : 'Load Case'} {a.secondOrder.id} · ลู่เข้าที่รอบ {a.secondOrder.iterations}</td></tr>}
            <tr><th>มาตรฐานออกแบบที่เลือก</th><td>{CONCRETE_DESIGN_CODES[ds.code]} · {CONCRETE_DESIGN_SCOPE[ds.code]}</td></tr>
            <tr><th>หน่วย</th><td>kN, m, kN·m · หน้าตัดและเหล็กเสริม mm</td></tr>
          </tbody>
        </table>
        <h2>สรุปผลการออกแบบ</h2>
        <table>
          <thead><tr><th>ชิ้นส่วน</th><th className="r">จำนวน</th><th className="r">อัตราส่วนสูงสุด</th><th>สถานะ</th></tr></thead>
          <tbody>
            {[
              ['คาน', ds.beams.length, critBeam?.ratio, statusOf(ds.beams)],
              ['เสา', ds.columns.length, critCol?.ratio, statusOf(ds.columns)],
              ['พื้น', ds.slabs.length, undefined, statusOf(ds.slabs)],
              ['ฐานราก', ds.footings.length, undefined, statusOf(ds.footings)],
            ].map(([k, n, r, s]) => <tr key={k as string}><td>{k}</td><td className="r">{n as number}</td><td className="r">{r === undefined ? '–' : fmt(r as number, 3)}</td><td className={s ? ST[s as Status][1] : undefined}>{s ? ST[s as Status][0] : 'ไม่มีผลตรวจ'}</td></tr>)}
          </tbody>
        </table>
        <p>ผ่าน {count('ok')} · ตรวจเพิ่ม {count('warn')} · ไม่ผ่าน {count('fail')} รายการ</p>

        <h2>1. วัสดุ</h2>
        <table><tbody>
          <tr><th style={{ width: '40%' }}>คอนกรีต f'c</th><td>{fc} MPa · Ec = 4,700√f'c = {fmt(4700 * Math.sqrt(fc), 0)} MPa · γ = 24 kN/m³</td></tr>
          <tr><th>เหล็กยืน fy</th><td>{fy} MPa · Es = 200,000 MPa</td></tr>
          <tr><th>เหล็กปลอก fys</th><td>{fys} MPa</td></tr>
          <tr><th>ระยะหุ้ม</th><td>คาน/เสา 40 mm · พื้น 20 mm · ฐานราก 75 mm</td></tr>
        </tbody></table>

        <h2>2. รูปทรงและหน้าตัด</h2>
        <table><tbody>
          <tr><th style={{ width: '40%' }}>ช่วงกริด X</th><td>{params.xSpans.join(', ')} m</td></tr>
          <tr><th>ช่วงกริด Y</th><td>{params.ySpans.join(', ')} m</td></tr>
          <tr><th>ความสูงชั้น</th><td>{params.storyHeights.join(', ')} m (รวม {fmt(sum(params.storyHeights), 2)} m)</td></tr>
          <tr><th>หน้าตัดที่ใช้</th><td>{model.sections.map((s) => s.name).join(', ')}</td></tr>
          <tr><th>พื้น</th><td>{SLAB_TH[params.slab.type]} · {params.slab.type === 'plank' ? `แผ่นสำเร็จ ${params.slab.plankDl} kN/m² + topping ${params.slab.topping * 100} cm` : `หนา ${params.slab.t * 100} cm`}</td></tr>
          <tr><th>จำนวน</th><td>{model.nodes.length} node · {model.members.length} ชิ้นส่วน · {model.meta?.slabs?.length ?? 0} แผงพื้น</td></tr>
        </tbody></table>
      </section>

      {result && Number.isFinite(drawingLevel) && <>
        <section className="page">
          <h2>แปลนโครงสร้างและน้ำหนักบรรทุก</h2>
          <p>ชั้น {drawingTitle} · {result.id} · {result.name}</p>
          <ReportPlan model={model} result={result} level={drawingLevel} kind="frame" />
          <ReportPlan model={model} result={result} level={drawingLevel} kind="load" comboFactors={result === a.combos[result.id] ? model.combos.find((combo) => combo.id === result.id)?.factors : undefined} />
        </section>
        <section className="page">
          <h2>ไดอะแกรมแรงภายในบนแปลน</h2>
          <p>ชั้น {drawingTitle} · {result.id} · {result.name}</p>
          <ReportPlan model={model} result={result} level={drawingLevel} kind="M3" />
          <ReportPlan model={model} result={result} level={drawingLevel} kind="V2" />
        </section>
        <section className="page">
          <h2>การแอ่นตัวและแรงปฏิกิริยา</h2>
          <p>ชั้น {drawingTitle} · {result.id} · {result.name}</p>
          <ReportPlan model={model} result={result} level={drawingLevel} kind="UZ" />
          {supportLevel !== undefined && <>
            <h3>จุดรองรับที่ระดับ {fmt(supportLevel)} m</h3>
            <ReportPlan model={model} result={result} level={supportLevel} kind="reaction" />
          </>}
        </section>
      </>}

      <section className="page">
        <h2>3. น้ำหนักบรรทุก</h2>
        <table><tbody>
          <tr><th style={{ width: '40%' }}>น้ำหนักบรรทุกคงที่เพิ่ม SDL</th><td>{params.sdl} kN/m²</td></tr>
          <tr><th>น้ำหนักจร LL (พื้น / หลังคา)</th><td>{params.ll} / {params.roofLl} kN/m²</td></tr>
          <tr><th>ผนังก่อ</th><td>{params.wall.where === 'none' ? 'ไม่มี' : `${params.wall.load} kN/m² × (ความสูงชั้น − ลึกคาน) บน${params.wall.where === 'all' ? 'ทุกคาน' : 'คานรอบนอก'}`}</td></tr>
          <tr><th>การถ่ายน้ำหนักพื้นลงคาน</th><td>เส้นแบ่ง 45° (สามเหลี่ยม/คางหมู) สำหรับพื้นสองทาง · แบ่งครึ่งสำหรับพื้นทางเดียว</td></tr>
        </tbody></table>
        <h3>กรณีน้ำหนักบรรทุกและการตรวจสมดุล</h3>
        <table>
          <thead><tr><th>Case</th><th>คำอธิบาย</th><th className="r">แรงกระทำ ΣF (kN)</th><th className="r">แรงปฏิกิริยา ΣR (kN)</th></tr></thead>
          <tbody>{model.cases.map((c) => {
            const F = totals(model, c.id);
            const r = a.cases[c.id];
            const R = [0, 1, 2].map((k) => Object.values(r?.reactions ?? {}).reduce((s, v) => s + v[k], 0));
            const k = Math.abs(F[2]) > Math.max(Math.abs(F[0]), Math.abs(F[1])) ? 2 : Math.abs(F[0]) >= Math.abs(F[1]) ? 0 : 1;
            const ax = ['X', 'Y', 'Z'][k];
            return <tr key={c.id}><td>{c.id}</td><td>{c.name}</td><td className="r">{ax}: {fmt(F[k], 1)}</td><td className="r">{ax}: {fmt(R[k], 1)}</td></tr>;
          })}</tbody>
        </table>
        <p style={{ color: '#5a6b80' }}>ΣF + ΣR = 0 แสดงว่าสมดุลถูกต้อง</p>
        <h3>การรวมน้ำหนัก</h3>
        <table>
          <thead><tr><th>Combo</th><th>สูตร</th><th>ใช้สำหรับ</th></tr></thead>
          <tbody>{model.combos.map((c) => <tr key={c.id}><td>{c.id}</td><td>{c.name}</td><td>{c.kind === 'service' ? 'การแอ่นตัว ฐานราก' : 'ออกแบบกำลัง'}</td></tr>)}</tbody>
        </table>

        <h2>4. แรงด้านข้าง</h2>
        <table><tbody>
          <tr><th style={{ width: '40%' }}>แรงลม</th><td>{params.wind.method === 'none' ? 'ไม่คิด' : `${params.wind.method === 'facade' ? 'กระจายตามความกว้างรับลมที่แนวกริดด้านรับลม' : 'ใส่ที่ระดับพื้นผ่าน diaphragm'} · pX = ${params.wind.px} kN/m², pY = ${params.wind.py} kN/m²`}</td></tr>
          <tr><th>แผ่นดินไหว (สถิตเทียบเท่า)</th><td>{seismic ? `V = Cs·W = ${fmt(seismic.Cs, 4)} × ${fmt(seismic.W, 1)} = ${fmt(seismic.V, 1)} kN · k = ${fmt(seismic.k, 2)}` : seismicCases.length ? `กรณีโหลดในโมเดล: ${seismicCases.map((c) => c.id).join(', ')} · ไม่มีข้อมูล Cs และ W สำหรับแสดงวิธีคำนวณ` : 'ไม่มีกรณีโหลดแผ่นดินไหวในโมเดลนี้'}</td></tr>
          {seismic?.method === 'thai' && <tr><th>สเปกตรัมตาม มยผ. 1301/1302-61</th><td>
            {seismic.standardRevision && 'ฉบับปรับปรุงครั้งที่ 1 · '}{seismic.basinZone ? `แอ่งกรุงเทพฯ โซน ${seismic.basinZone} · ความหน่วง ${seismic.basinDamping}% · ตาราง ${seismic.basinDamping === 2.5 ? '1.4-4' : '1.4-5'}`
              : seismic.spectralOverride ? 'SDS/SD1 ที่ผู้ใช้ระบุ · รูป 1.4-1 หรือ 1.4-2'
              : `Ss ${fmt(seismic.Ss ?? NaN, 3)} g · S1 ${fmt(seismic.S1 ?? NaN, 3)} g · ชั้นดิน ${seismic.site}`}<br />
            T = {fmt(seismic.T ?? NaN, 3)} s · Sa(T) = {fmt(seismic.Sa ?? NaN, 3)} g · Ie = {seismic.Ie} · R = {seismic.R}
          </td></tr>}
        </tbody></table>
        <table>
          <thead><tr><th>ชั้น</th><th className="r">ระดับ (m)</th><th className="r">W (kN)</th><th className="r">EX (kN)</th><th className="r">EY (kN)</th><th className="r">ลม X (kN)</th><th className="r">ลม Y (kN)</th></tr></thead>
          <tbody>{stories.slice(1).map((s, i) => { const e = levels.get(s.z) ?? { ex: 0, ey: 0, wx: 0, wy: 0 }; return <tr key={s.name}><td>{s.name}</td><td className="r">{fmt(s.z, 2)}</td><td className="r">{fmt(sw[i + 1] ?? 0, 0)}</td><td className="r">{a.cases.EX ? fmt(e.ex, 1) : '–'}</td><td className="r">{a.cases.EY ? fmt(e.ey, 1) : '–'}</td><td className="r">{fmt(e.wx, 1)}</td><td className="r">{fmt(e.wy, 1)}</td></tr>; }).reverse()}</tbody>
        </table>
        {lateralCases.map((lateralCase) => (
          <Fragment key={lateralCase}>
            <h3>การเคลื่อนตัวสัมพัทธ์ระหว่างชั้น · {lateralCase}</h3>
            <table>
              <thead><tr><th>ชั้น</th><th className="r">ΔX (mm)</th><th className="r">ΔY (mm)</th><th className="r">Δ/h</th></tr></thead>
              <tbody>{storyDrift(model, a.cases[lateralCase]).map((r) => <tr key={r.name}><td>{r.name}</td><td className="r">{fmt(r.dx * 1000, 2)}</td><td className="r">{fmt(r.dy * 1000, 2)}</td><td className="r">{r.ratio > 1e-6 ? `1/${Math.round(1 / r.ratio).toLocaleString()}` : '≈ 0'}</td></tr>)}</tbody>
            </table>
          </Fragment>
        ))}
      </section>

      {params.seismic.method === 'thai' && <section className="page">
        <h2>ตรวจ Drift และเสถียรภาพของอาคาร</h2>
        <DptChecks model={model} analysis={a} seismic={params.seismic} />
      </section>}

      {cfdCases.map(([id, { summary }]) => <section className="page" key={id}>
        <h2>แรงลม CFD · {id}</h2>
        <p>ลมพัดไปทาง {summary.input.direction} · ความเร็วขาเข้า {fmt(summary.input.speed, 1)} m/s · ความหนาแน่นอากาศ {fmt(summary.input.density, 3)} kg/m³</p>
        <CfdPressures summary={summary} />
        <p>จำลองการไหล 3 มิติรอบกรอบอาคารสี่เหลี่ยมและหลังคาราบ · Lattice Boltzmann D3Q19 · แรงดันเฉลี่ยเทียบอากาศด้านข้างที่ระดับเดียวกัน</p>
        <p>แรงเฉลี่ยของผนังถ่ายสู่ระดับบนและล่างตามตำแหน่งแรง จากนั้นแบ่งให้จุดต่อริมผิว แรงหลังคาถ่ายลงจุดต่อชั้นบนสุดในแนวดิ่ง</p>
      </section>)}

      {beamExample && (
        <section className="page">
          <h2>5. ออกแบบคาน</h2>
          <h3>{sampleBeamIsSelected ? 'คานที่เลือก' : 'คานอัตราส่วนสูงสุด'} {beamExample.id} (อัตราส่วน {fmt(beamExample.ratio, 3)})</h3>
          <div className="report-beam-sections">
            <figure><figcaption>ปลาย i</figcaption><BeamSection d={beamExample} at="i" size={150} /></figure>
            <figure><figcaption>กลางช่วง</figcaption><BeamSection d={beamExample} at="mid" size={150} /></figure>
            <figure><figcaption>ปลาย j</figcaption><BeamSection d={beamExample} at="j" size={150} /></figure>
          </div>
          <BeamElevation d={beamExample} />
          <BeamGoverningTable d={beamExample} />
          <BeamCalc d={beamExample} fc={beamMaterial.fc ?? 24} fy={beamMaterial.fy ?? 390} fys={beamMaterial.fys ?? 235} />
          {beamExample.notes.map((n) => <p key={n} className="warn">{n}</p>)}
          <h3>ตารางคานทั้งหมด</h3>
          <table>
            <thead><tr><th>คาน</th><th className="r">b×h</th><th className="r">Mu⁻ i/j</th><th className="r">Mu⁺</th><th>บน i</th><th>ล่าง</th><th>บน j</th><th>ปลอก</th><th className="r">Vu/φVn</th><th className="r">อัตราส่วน</th></tr></thead>
            <tbody>{ds.beams.map((d) => <tr key={d.id}><td>{d.id}</td><td className="r">{d.b}×{d.h}</td><td className="r">{fmt(d.top.i, 1)}/{fmt(d.top.j, 1)}</td><td className="r">{fmt(d.bot, 1)}</td><td>{d.barsTopI.label}</td><td>{d.barsBot.label}</td><td>{d.barsTopJ.label}</td><td>{d.stirrup}@{d.s}</td><td className="r">{fmt(d.Vu, 0)}/{fmt(d.phiVn, 0)}</td><td className={`r ${ST[d.status][1]}`}>{ratioText(d.ratio)}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      {critCol && (
        <section className="page">
          <h2>6. ออกแบบเสา</h2>
          <h3>ตัวอย่างการคำนวณ: เสาวิกฤต {critCol.id}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, alignItems: 'center' }}>
            <ColumnSection c={critCol} size={160} />
            <PMChart c={critCol} />
          </div>
          <ColumnCalc c={critCol} />
          {critCol.notes.map((n) => <p key={n} style={{ color: '#5a6b80' }}>{n}</p>)}
          <h3>ตารางเสาทั้งหมด</h3>
          <table>
            <thead><tr><th>เสา</th><th className="r">b×h</th><th>ชุดคุม</th><th className="r">Pu (kN)</th><th className="r">Mu3 (kN·m)</th><th className="r">Mu2 (kN·m)</th><th>เหล็กยืน</th><th className="r">ρ %</th><th>ปลอก</th><th className="r">อัตราส่วน</th></tr></thead>
            <tbody>{ds.columns.map((c) => <tr key={c.id}><td>{c.id}</td><td className="r">{c.b}×{c.h}</td><td>{c.critical?.source?.combo ?? '–'}</td>
              <td className="r">{c.critical ? fmt(c.critical.Pu, 0) : '–'}</td><td className="r">{c.critical ? fmt(c.critical.M3, 1) : '–'}</td><td className="r">{c.critical ? fmt(c.critical.M2, 1) : '–'}</td>
              <td>{c.bars.label}</td><td className="r">{fmt(c.rho * 100, 2)}</td><td>{c.tie}@{c.s}</td><td className={`r ${ST[c.status][1]}`}>{ratioText(c.ratio)}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      <section className="page">
        {ds.slabs.length > 0 && (
          <>
            <h2>7. ออกแบบพื้น</h2>
            <table>
              <thead><tr><th>แผง</th><th>ชนิด</th><th className="r">lx×ly (m)</th><th className="r">t / tmin (cm)</th><th className="r">wu (kN/m²)</th><th>ทางสั้น ล่าง / บน</th><th>ทางยาว ล่าง / บน</th><th>สถานะ</th></tr></thead>
              <tbody>{ds.slabs.map((s) => <tr key={s.id}><td>{s.id}</td><td>{SLAB_TH[s.type]}</td><td className="r">{fmt(s.lx, 2)}×{fmt(s.ly, 2)}</td><td className="r">{fmt(s.t * 100, 0)} / {fmt(s.tmin * 100, 1)}</td><td className="r">{fmt(s.wu, 2)} {s.loadCombo && <small>({s.loadCombo})</small>}</td><td>{s.short.bars} / {s.short.barsNeg}</td><td>{s.long.bars} / {s.long.barsNeg}</td><td className={ST[s.status][1]}>{ST[s.status][0]}</td></tr>)}</tbody>
            </table>
            {ds.slabs.some((slab) => slab.oneWayShear) && <>
              <h3>แรงเฉือนประมาณของแถบพื้นกว้าง 1 ม.</h3>
              <table><thead><tr><th>แผง</th><th>Vu (kN/m)</th><th>φVc (kN/m)</th></tr></thead>
                <tbody>{ds.slabs.flatMap((slab) => slab.oneWayShear ? [<tr key={slab.id}><td>{slab.id}</td><td>{fmt(slab.oneWayShear.Vu)}</td><td>{fmt(slab.oneWayShear.phiVc)}</td></tr>] : [])}</tbody></table>
            </>}
            <p style={{ color: '#5a6b80' }}>{[...new Set(ds.slabs.map((slab) => slab.notes[0]))].join(' · ')}</p>
          </>
        )}
        {critFoot && (
          <>
            <h2>8. ออกแบบฐานรากแผ่</h2>
            <h3>ตัวอย่างการคำนวณ: ฐานราก {critFoot.node}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, alignItems: 'center' }}>
              <FootingPlan f={critFoot} size={160} />
              <FootingCalc f={critFoot} qa={qa} />
            </div>
            <table>
              <thead><tr><th>ฐานราก</th><th className="r">Ps</th><th className="r">Pu</th><th className="r">B (m)</th><th className="r">h (m)</th><th>เหล็กเสริม</th><th>สถานะ</th></tr></thead>
              <tbody>{ds.footings.map((f) => <tr key={f.node}><td>{f.node}</td><td className="r">{fmt(f.Ps, 0)}</td><td className="r">{fmt(f.Pu, 0)}</td><td className="r">{fmt(f.B, 2)}</td><td className="r">{fmt(f.h, 2)}</td><td>{f.bars}</td><td className={ST[f.status][1]}>{ST[f.status][0]}</td></tr>)}</tbody>
            </table>
          </>
        )}
        <h2>9. การแก้ไขโมเดลและข้อจำกัด</h2>
        {ops.length ? <ol>{ops.map((o, i) => <li key={i}>{opText(o)}</li>)}</ol> : <p>ใช้โมเดลจากวิซาร์ดโดยไม่มีการแก้ไข</p>}
        {warnings.length > 0 && <ul>{warnings.map((w) => <li key={w} className="warn">{w}</li>)}</ul>}
        <ul style={{ color: '#5a6b80' }}>
          <li>วิเคราะห์แบบเชิงเส้นอันดับหนึ่ง ยังไม่รวมผล P-Δ และการแตกร้าวของหน้าตัด (ใช้ Ig ทุกชิ้นส่วน)</li>
          {seismic && <li>{seismic.method === 'thai' ? 'แรงแผ่นดินไหวใช้วิธีสถิตเทียบเท่า ตรวจขอบเขตวิธีในตาราง 2.7-1 รวมทั้งข้อกำหนดเรื่องแรงบิดโดยบังเอิญและรายละเอียดความเหนียวของอาคาร'
            : 'แรงแผ่นดินไหวใช้ค่า Cs และ k ที่ผู้ใช้กำหนด ตรวจที่มาของค่าทั้งสองให้ตรงกับตำแหน่งและระบบโครงสร้าง'}</li>}
          <li>เสาออกแบบโดยยังไม่รวมผลความชะลูด พื้นออกแบบด้วยวิธีสัมประสิทธิ์โดยประมาณ</li>
          <li>เอกสารนี้สร้างโดยโปรแกรม ผู้ออกแบบต้องตรวจสอบและลงนามรับรองก่อนใช้งาน</li>
        </ul>
        {params.seismicRegulation && <>
          <h3>คัดกรองกฎกระทรวงแผ่นดินไหว พ.ศ. 2564</h3>
          <RegulationSummary input={params.seismicRegulation} />
        </>}
        <p style={{ marginTop: 30, textAlign: 'right' }}>ลงชื่อ ................................................ วิศวกรผู้ออกแบบ<br />({engineer})</p>
      </section>
    </div>
  );
}
