import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import {
  dptInputForBuilding, dptSeismicReview, equilibriumChecks, phiMn, seismicRegulation,
  type AnalysisResult, type BuildingParams, type ConcreteDesignCode, type DesignSummary, type LoadResult, type Model, type Status,
} from '@udomstr/solver';
import { SelectField } from './Fields';
import { EngineeringRows, engineeringAttachmentView, reportNumber as number, reportUnit, reportValue, type EngineeringDraft, type ReportLanguage, type ReportUnits } from './EngineeringChecks';
import ReportPlan from './ReportPlan';
import './BuildingReport.css';

type Text = (th: string, en: string) => string;
type ReportCell = ReactNode;
const empty = '—';

function Table({ heads, rows }: { heads: string[]; rows: ReportCell[][] }) {
  return <table><thead><tr>{heads.map((h, i) => <th scope="col" key={i}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((row, i) => <tr key={i}>{row.map((c, j) => j === 0
      ? <th scope="row" key={j}>{c}</th> : <td key={j}>{c}</td>)}</tr>)}</tbody></table>;
}

const unitNames: Record<ReportUnits, string> = { kN: 'kN–m', tf: 'tf–m', kgf: 'kgf–cm' };
const references: Record<ConcreteDesignCode, readonly [string, string]> = {
  aci: ['ACI 318-19 · เฉพาะรายการและสมมติฐานที่แสดง', 'ACI 318-19 · listed checks and stated assumptions'],
  eit: ['วิธีกำลังเดิม · สูตรของโครงการเดิม', 'Legacy strength method · existing project equations'],
};

function designStatus(s: Status, text: Text) {
  return <span className={s === 'ok' ? 'pass' : s === 'fail' ? 'fail' : 'warn'}>{
    s === 'ok' ? text('ผ่านรายการที่ตรวจ', 'Checks satisfied') : s === 'fail' ? text('เกินเกณฑ์', 'Checks exceeded') : text('ตรวจเพิ่ม', 'Review')}</span>;
}

export default function BuildingReport({ model, params, analysis, design, designCode, activeResult, preferredLevel, run, engineer, checks, units: initialUnits, onClose }: {
  model: Model; params: BuildingParams; analysis: AnalysisResult; design: DesignSummary | null; designCode: ConcreteDesignCode;
  activeResult: LoadResult | null; preferredLevel: number; run: string; engineer: string; checks?: EngineeringDraft; units: ReportUnits; onClose: () => void;
}) {
  const [lang, setLang] = useState<ReportLanguage>('th');
  const [units, setUnits] = useState(initialUnits);
  const [allFloors, setAllFloors] = useState(false);
  const text: Text = (th, en) => lang === 'th' ? th : en;
  const force = (v: number) => reportValue(v, 'kN', units);
  const moment = (v: number) => reportValue(v, 'kN·m', units);
  const mm = (v: number) => reportValue(v, 'mm', units);
  const length = (v: number) => reportValue(v, 'm', units);
  const stress = (v: number) => reportValue(v, 'MPa', units);
  const pressure = (v: number) => reportValue(v, 'kN/m²', units);
  const caseChecks = useMemo(() => equilibriumChecks(model, analysis), [model, analysis]);
  const seismic = useMemo(() => params.seismic.method === 'thai' ? dptSeismicReview(model, analysis, dptInputForBuilding(params.seismic), params.seismic.driftSystem ?? 'other') : null,
    [model, analysis, params.seismic]);
  const regulation = params.seismicRegulation ? seismicRegulation(params.seismicRegulation) : undefined;
  const materialId = new Map(model.members.map((m) => [m.id, m.material]));
  const materials = new Map(model.materials.map((m) => [m.id, m]));
  const solverLabel = analysis.stats.solver === 'sparse'
    ? `Sparse LDLᵀ · ${analysis.stats.kernel?.toUpperCase() ?? 'JS'} · ${analysis.stats.ordering?.toUpperCase() ?? 'RCM'}` : 'Skyline LDLᵀ';
  const dptCases = model.cases.filter((c) => c.kind === 'seismic').map((c) => c.id);
  const name = model.name || params.name;
  const stories = model.meta?.stories ?? [];
  const zWithNodes = new Set(model.nodes.map((n) => n.z));
  const usableStories = stories.filter((s) => zWithNodes.has(s.z));
  const preferred = zWithNodes.has(preferredLevel) ? preferredLevel : usableStories.at(-1)?.z ?? model.nodes[0]?.z;
  const contentLevels = allFloors && usableStories.length ? usableStories : preferred === undefined ? [] : [usableStories.find((s) => s.z === preferred) ?? { z: preferred, name: `z = ${length(preferred)}` }];
  const shellResults = new Map<string, { count: number; m11: number; m22: number; m12: number }>();
  for (const shell of model.shells ?? []) {
    const s = activeResult?.shells?.[shell.id];
    if (!s) continue;
    const key = shell.panel ?? text('องค์อาคาร Shell นำเข้า', 'Imported shells');
    const r = shellResults.get(key) ?? { count: 0, m11: 0, m22: 0, m12: 0 };
    r.count++;
    r.m11 = Math.max(r.m11, Math.abs(s[3]));
    r.m22 = Math.max(r.m22, Math.abs(s[4]));
    r.m12 = Math.max(r.m12, Math.abs(s[5]));
    shellResults.set(key, r);
  }
  const bendingPerLength = units === 'kN' ? 'kN·m/m' : units === 'tf' ? 'tf·m/m' : 'kgf·cm/cm';
  const shellMoment = (v: number) => `${number(v * reportUnit('kN', units).factor)} ${bendingPerLength}`;
  const records = checks?.attachments ?? [];
  const attachments = records.filter((r) => !r.run || r.run === run);
  const groups = [
    ['basis', text('ข้อมูลตั้งต้นและวิธีวิเคราะห์', 'Inputs and analysis basis')],
    ...(!activeResult || !contentLevels.length ? [] : [['plans', text('แปลนผลวิเคราะห์', 'Analysis plans')]]),
    ...(!seismic ? [] : [['seismic', text('การเคลื่อนตัวและเสถียรภาพแผ่นดินไหว', 'Seismic drift and stability')]]),
    ['design', text('รายการออกแบบและชุดโหลดควบคุม', 'Design calculations and governing combinations')],
    ...(!records.length ? [] : [['attachments', text('รายการตรวจที่แนบจากโครงการ', 'Attached engineering checks')]]),
  ];
  const title = text('รายการคำนวณอาคาร', 'Building calculation report');
  return createPortal(<div className="report-back eng-print building-report" role="dialog" lang={lang} aria-label={title}>
    <div className="eng-printbar building-report-bar no-print">
      <strong>{title}</strong>
      <SelectField label={text('ภาษา', 'Language')} value={lang} options={[{ v: 'th', l: 'ไทย' }, { v: 'en', l: 'English' }]} onChange={setLang} />
      <SelectField label={text('หน่วย', 'Units')} value={units} options={(Object.entries(unitNames) as [ReportUnits, string][]).map(([v, l]) => ({ v, l }))} onChange={setUnits} />
      <label><input type="checkbox" checked={allFloors} onChange={(e) => setAllFloors(e.target.checked)} disabled={!usableStories.length || !activeResult} />
        {text('แปลนทุกชั้น', 'Plans for all levels')}</label>
      <button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} />{text('พิมพ์ / PDF', 'Print / PDF')}</button>
      <button className="icon-btn" onClick={onClose} aria-label={text('ปิดรายงานอาคาร', 'Close building report')}><X size={18} /></button>
    </div>
    <section className="page">
      <h1>{title}</h1><h2>{name}</h2>
      <Table heads={[text('เอกสาร', 'Document'), text('ข้อมูลโครงการ', 'Project information')]} rows={[
        ['Revision', checks?.meta.revision || 'A'],
        [text('รอบวิเคราะห์', 'Analysis run'), run],
        [text('ผู้ออกแบบ', 'Engineer'), checks?.meta.author || engineer || empty],
        [text('เลขใบอนุญาต', 'License number'), checks?.meta.license || empty],
        [text('ลงนาม', 'Signature'), '________________________________'],
        [text('มาตรฐานหน้าตัดคอนกรีต', 'Concrete section design'), references[design?.code ?? designCode][lang === 'th' ? 0 : 1]],
        [text('หน่วยแสดงผล', 'Display units'), unitNames[units]],
      ]} />
      <h2>{text('สารบัญ', 'Contents')}</h2>
      <ol>{groups.map(([id, heading]) => <li key={id}><a href={`#ucc-calc-${id}`} onClick={(e) => {
        e.preventDefault();
        document.getElementById(`ucc-calc-${id}`)?.scrollIntoView({ block: 'start' });
      }}>{heading}</a></li>)}</ol>
    </section>
    <section className="page" id="ucc-calc-basis">
      <h2>{groups[0][1]}</h2>
      <Table heads={[text('รายการ', 'Item'), text('ข้อมูล', 'Input')]} rows={[
        [text('แบบจำลอง', 'Analysis model'), `${model.analysis?.dim ?? '3D'} · ${solverLabel} · ${analysis.stats.equations} ${text('สมการ', 'equations')}`],
        [text('องค์อาคาร', 'Model entities'), `${model.nodes.length} ${text('จุดต่อ', 'nodes')} · ${model.members.length} ${text('เฟรม', 'frames')} · ${model.shells?.length ?? 0} shell`],
        [text('โหลดและการรวมแรง', 'Loads and combinations'), params.combos === 'thai2566' ? text('ค่าตั้งต้นโครงการ กฎกระทรวง พ.ศ. 2566', 'Project preset: Thai ministerial load combinations (2023)') : text('ค่าตั้งต้นโครงการ วิธีกำลัง', 'Project preset: strength load combinations')],
        [text('ผลอันดับสอง', 'Second-order solution'), analysis.secondOrder ? `${analysis.secondOrder.id} · ${analysis.secondOrder.iterations} ${text('รอบ', 'iterations')}` : text('ผลเชิงเส้นอันดับหนึ่ง', 'First-order elastic analysis')],
        [text('กรณีแผ่นดินไหว', 'Seismic cases'), dptCases.join(', ') || empty],
        ...(regulation ? [[text('กรองกฎกระทรวงแผ่นดินไหว พ.ศ. 2564', 'Seismic ministerial regulation screening (2021)'), `${text('เขต', 'Zone')} ${regulation.zone ?? empty} · ${regulation.scope === 'in-scope' ? text('เข้าข่าย', 'Applicable') : regulation.scope === 'pending' ? text('ข้อมูลไม่ครบ', 'Pending input') : text('นอกขอบเขต', 'Outside scope')}`]] : []),
      ]} />
      <h3>{text('วัสดุที่อยู่ในโมเดล', 'Model materials')}</h3>
      <Table heads={[text('วัสดุ', 'Material'), 'E', 'G', 'f′c', 'fy / fys']} rows={model.materials.map((m) =>
        [m.name, stress(m.E / 1000), stress(m.G / 1000), m.fc ? stress(m.fc) : empty, [m.fy, m.fys].map((v) => v ? stress(v) : empty).join(' / ')])} />
      <h3>{text('ชุดรวมน้ำหนัก', 'Load combinations')}</h3>
      <Table heads={[text('ชุดโหลด', 'Combination'), text('ตัวคูณ', 'Factors'), text('ประเภท', 'Type'), text('ผลรอบปัจจุบัน', 'Current run result')]}
        rows={model.combos.map((c) => [c.id, Object.entries(c.factors).map(([id, f]) => `${number(f)} × ${id}`).join(' + '),
          c.kind === 'service' ? text('ใช้งาน', 'Service') : text('กำลัง', 'Strength'), analysis.combos[c.id] ? text('มีผล', 'Available') : empty])} />
      <h3>{text('สมดุลแรงจากผลวิเคราะห์', 'Force equilibrium')}</h3>
      <Table heads={[text('กรณี / แกน', 'Case / axis'), 'ΣF', 'ΣR', 'ΣF + ΣR', text('ผล', 'Check')]}
        rows={caseChecks.map((c) => [c.item, force(-c.hand), force(c.fem), force(c.fem - c.hand), designStatus(c.ok ? 'ok' : 'warn', text)])} />
    </section>
    {activeResult && contentLevels.map((s, i) => <section className="page" key={s.z} id={i === 0 ? 'ucc-calc-plans' : undefined}>
      <h2>{text('แปลนผลวิเคราะห์', 'Analysis plans')} · {s.name}</h2>
      <p>{activeResult.id} · {text('ระดับ', 'Elevation')} {length(s.z)}</p>
      <ReportPlan model={model} result={activeResult} level={s.z} kind="frame" language={lang} units={units} />
      <ReportPlan model={model} result={activeResult} level={s.z} kind="M3" language={lang} units={units} />
      <ReportPlan model={model} result={activeResult} level={s.z} kind="V2" language={lang} units={units} />
    </section>)}
    {!!shellResults.size && <section className="page">
      <h2>{text('ผลโมเมนต์ Shell', 'Shell bending resultants')}</h2>
      <p>{activeResult?.id} · {text('ค่าสูงสุดสัมบูรณ์ที่ศูนย์กลางเอลิเมนต์ในแกนท้องถิ่น', 'Absolute peaks at element centres, in local axes')}</p>
      <Table heads={[text('แผง', 'Panel'), text('เอลิเมนต์', 'Elements'), '|M11|', '|M22|', '|M12|']}
        rows={[...shellResults].map(([id, s]) => [id, s.count, shellMoment(s.m11), shellMoment(s.m22), shellMoment(s.m12)])} />
    </section>}
    {seismic && <section className="page" id="ucc-calc-seismic">
      <h2>{text('การเคลื่อนตัวและเสถียรภาพแผ่นดินไหว', 'Seismic drift and stability')}</h2>
      <p>{text('มยผ. 1301/1302-61 ฉบับปรับปรุงครั้งที่ 1', 'DPT 1301/1302-61, first revision')} · I = {seismic.importance}</p>
      <h3>{text('Drift จาก Response Spectrum', 'Response spectrum drift')}</h3>
      <Table heads={[text('ทิศ / ชั้น', 'Axis / level'), text('กรณีคุม', 'Governing scenario'), 'h', 'Δ', 'Δa', text('ผล', 'Check')]}
        rows={seismic.drift.map((r) => [`${r.axis} · ${r.name}`, r.scenario ?? empty, length(r.height), r.drift === undefined ? empty : mm(r.drift * 1000),
          r.allowed === undefined ? empty : mm(r.allowed * 1000), r.status === 'exempt' ? text('หมายเหตุ 2', 'Note 2') : designStatus(r.status === 'exceeds' ? 'fail' : r.status === 'review' ? 'warn' : 'ok', text)])} />
      <p>θ = Px Δ / (Vx h Cd) · θmax = min(0.25, 0.5/Cd)</p>
      <Table heads={[text('กรณี / ชั้น', 'Case / level'), 'Px', 'Vx', 'Δ', 'h', 'Cd', 'θ / θmax', text('ผล', 'Check')]}
        rows={seismic.stability.rows.map((r) => [`E${r.axis} · ${r.name}`, force(r.P), force(r.V), mm(r.drift * 1000), length(r.height), number(r.Cd),
          `${number(r.check.theta, 4)} / ${number(r.check.limit, 4)}`, designStatus(r.check.status === 'exceeds' ? 'fail' : r.check.status === 'include-p-delta' ? 'warn' : 'ok', text)])} />
    </section>}
    <section className="page" id="ucc-calc-design">
      <h2>{text('รายการออกแบบและชุดโหลดควบคุม', 'Design calculations and governing combinations')}</h2>
      {(!design || !(design.beams.length || design.columns.length || design.slabs.length || design.footings.length)) && <p>{model.shells?.length
        ? text('ผลชุดนี้เป็นการวิเคราะห์ Shell รายการออกแบบเฉพาะตำแหน่งแสดงในรายการแนบ', 'This run contains shell analysis. Connection and strip design checks are listed in the attachments.')
        : text('ผลรอบนี้ยังไม่มีการคำนวณหน้าตัด', 'The current run has no section design calculations.')}</p>}
      {design && <>
        {!!design.beams.length && <>
          <h3>{text('คาน ค.ส.ล.', 'RC beams')}</h3>
          <p>φMn = 0.9 As fy (d − a/2) · φVn = 0.75 (Vc + Av fyt d/s)</p>
          <Table heads={[text('คาน / จุดตรวจ', 'Beam / check'), text('ชุดโหลด · ตำแหน่ง', 'Combination · station'), text('แรงที่ใช้', 'Demand'), text('กำลัง / ขีดจำกัด', 'Resistance / limit'), text('เหล็ก / ผล', 'Rebar / check')]}
            rows={design.beams.flatMap((b) => {
              const mat = b.designMaterial ?? materials.get(materialId.get(b.id) ?? '');
              const capacity = (bars: typeof b.barsBot) => mat?.fc && mat.fy ? moment(phiMn(bars.As, b.b, b.d, mat.fc, mat.fy)) : empty;
              const ref = (k: keyof NonNullable<typeof b.governing>) => {
                const g = b.governing?.[k]; return g ? `${g.combo} · ${g.member} · ${length(g.station)}` : empty;
              };
              return [
                [`${b.id} · M3− i`, ref('mTopI'), moment(b.top.i), capacity(b.barsTopI), b.barsTopI.label],
                [`${b.id} · M3− mid`, ref('mTopMid'), moment(b.top.mid), capacity(b.barsTopI.As <= b.barsTopJ.As ? b.barsTopI : b.barsTopJ), b.barsTopI.As <= b.barsTopJ.As ? b.barsTopI.label : b.barsTopJ.label],
                [`${b.id} · M3− j`, ref('mTopJ'), moment(b.top.j), capacity(b.barsTopJ), b.barsTopJ.label],
                [`${b.id} · M3+`, ref('mBot'), moment(b.bot), capacity(b.barsBot), b.barsBot.label],
                [`${b.id} · Vu`, ref('Vu'), force(b.Vu), force(b.phiVn), `${b.stirrup} @ ${mm(b.s)}`],
                [`${b.id} · Tu`, ref('Tu'), moment(b.Tu), moment(b.Tth), text('ขีดเริ่มพิจารณาแรงบิด', 'Torsion threshold')],
                [`${b.id} · Δ`, ref('defl'), mm(b.defl * 1000), mm(b.deflAllow * 1000), designStatus(b.status, text)],
              ];
            })} />
        </>}
        {!!design.columns.length && <>
          <h3>{text('เสา ค.ส.ล.', 'RC columns')}</h3>
          <p>Mu3/φMn3(Pu) + Mu2/φMn2(Pu) ≤ 1.00</p>
          <Table heads={[text('เสา', 'Column'), text('ชุดโหลด · ตำแหน่ง', 'Combination · station'), 'Pu / Mu3 / Mu2', 'φMn3 / φMn2', 'D/C', text('เหล็ก / ผล', 'Rebar / status')]}
            rows={design.columns.map((c) => {
              const r = c.critical;
              return [c.id, r?.source ? `${r.source.combo} · ${r.source.member} · ${length(r.source.station)}` : empty,
                r ? `${force(r.Pu)} / ${moment(r.M3)} / ${moment(r.M2)}` : empty, r ? `${moment(r.phiM3)} / ${moment(r.phiM2)}` : empty,
                number(c.ratio), <>{c.bars.label} · {c.tie}@{mm(c.s)}<br />{designStatus(c.status, text)}</>];
            })} />
        </>}
        {!!design.slabs.length && <>
          <h3>{text('พื้น ค.ส.ล. วิธีสัมประสิทธิ์', 'RC slabs by coefficient method')}</h3>
          <p>Mu = C·wu·L²</p>
          <Table heads={[text('แผง / ชุดคุม', 'Panel / governing case'), 'wu', 't / tmin', text('ทางสั้น −/+', 'Short span −/+'), text('ทางยาว −/+', 'Long span −/+'), 'Vu / φVc', text('ผล', 'Check')]}
            rows={design.slabs.map((s) => [`${s.id} · ${s.loadCombo ?? empty}`, pressure(s.wu), `${mm(s.t * 1000)} / ${mm(s.tmin * 1000)}`,
              `${moment(s.short.neg)} / ${moment(s.short.pos)}`, `${moment(s.long.neg)} / ${moment(s.long.pos)}`,
              s.oneWayShear ? [s.oneWayShear.Vu, s.oneWayShear.phiVc].map((v) => reportValue(v, 'kN/m', units)).join(' / ') : empty, designStatus(s.status, text)])} />
        </>}
        {!!design.footings.length && <>
          <h3>{text('ฐานรากแผ่รับแรงแนวดิ่ง', 'Isolated footings under vertical load')}</h3>
          <p>qservice = 1.1 Ps/B² ≤ qa · qu = Pu/B² · Mu = qu B (B/2 − c/2)²/2</p>
          <Table heads={[text('ฐานราก / ชุดโหลด', 'Footing / combination'), 'Ps / Pu', 'B / h', 'qservice / qa',
            text('เฉือนทะลุ Vu / φVc', 'Punching Vu / φVc'), text('เฉือนทางเดียว Vu / φVc', 'One-way Vu / φVc'), text('ผล', 'Check')]}
            rows={design.footings.map((f) => {
              const service = model.combos.find((c) => c.kind === 'service')?.id ?? empty;
              const ultimate = model.combos.find((c) => c.kind !== 'service' && analysis.combos[c.id]?.reactions[f.node]?.[2] === f.Pu)?.id ?? empty;
              return [`${f.node} · ${service} / ${ultimate}`, `${force(f.Ps)} / ${force(f.Pu)}`, `${length(f.B)} / ${length(f.h)}`,
                `${pressure(1.1 * f.Ps / f.B ** 2)} / ${pressure(model.meta?.qa ?? 150)}`,
                `${force(f.punch.Vu)} / ${force(f.punch.phiVc)}`, `${force(f.oneWay.Vu)} / ${force(f.oneWay.phiVc)}`, designStatus(f.status, text)];
            })} />
        </>}
      </>}
    </section>
    {!!records.length && <section className="page" id="ucc-calc-attachments">
      <h2>{text('รายการตรวจที่แนบจากโครงการ', 'Attached engineering checks')}</h2>
      {records.length !== attachments.length && <p className="warn">{text('รายการจากรอบวิเคราะห์ก่อนต้องแนบใหม่', 'Checks from an earlier analysis run need to be attached again')} · {records.length - attachments.length}</p>}
      {attachments.map((record, i) => {
        const view = engineeringAttachmentView(record, lang, units);
        return <article key={i}><h3>{record.title} · {view.title}</h3><p>{view.code} · {record.combo || empty} · {record.run ?? text('ข้อมูลป้อนโดยผู้ใช้', 'User-entered actions')}</p>
          <p>{view.scope}</p><Table heads={[text('ข้อมูลตั้งต้น', 'Input'), text('ค่า', 'Value')]} rows={view.inputs.map(([label, value]) => [label, value])} />
          {view.message && <p className="warn">{view.message[lang === 'th' ? 0 : 1]}</p>}
          <EngineeringRows review={view} lang={lang} />
        </article>;
      })}
    </section>}
  </div>, document.body);
}
