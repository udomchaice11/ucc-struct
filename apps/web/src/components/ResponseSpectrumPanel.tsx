import { useMemo, useState } from 'react';
import { responseSpectrumFramePeaks, thaiResponseSpectrum, type BuildingParams, type ModalResult, type Model, type SpectrumCombination, type SpectrumResult } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { UNIT_SYS, type UnitSys } from '../lib/units';
import { Seg, SelectField } from './Fields';
import { dptSeismicStandard } from './SeismicRegulation';

export default function ResponseSpectrumPanel({ model, modal, seismic, units }: {
  model: Model; modal: ModalResult; seismic: BuildingParams['seismic']; units: UnitSys;
}) {
  const [combination, setCombination] = useState<SpectrumCombination>('auto');
  const [axis, setAxis] = useState<'X' | 'Y'>('X');
  const [referenceModes, setReferenceModes] = useState<Partial<Record<'X' | 'Y', number>>>({});
  const result = useMemo(() => {
    if (seismic.method !== 'thai') return { message: 'เลือก มยผ. 1301/1302-61 ในหน้าตั้งค่าสเปกตรัมและระบุข้อมูลที่ตั้งอาคาร' };
    try {
      return { result: thaiResponseSpectrum(model, modal, {
        Ss: seismic.Ss ?? 0.3, S1: seismic.S1 ?? 0.1, site: seismic.site ?? 'D',
        Ie: seismic.Ie ?? 1, system: seismic.system ?? 'rc-imf',
        sds: seismic.sds, sd1: seismic.sd1, basinZone: seismic.basinZone, basinDamping: seismic.basinDamping,
      }, { combination, referenceModes }) };
    } catch (error) {
      return { message: error instanceof Error ? error.message : String(error) };
    }
  }, [model, modal, seismic, combination, referenceModes]);
  const v = result.result;
  const direction = v?.directions.find((item) => item.axis === axis) ?? v?.directions[0];
  const U = UNIT_SYS[units];
  const force = (value: number) => fmt(value * U.f, U.d);
  const basin = seismic.basinZone ? `แอ่งกรุงเทพฯ โซน ${seismic.basinZone} · ตาราง ${v?.damping === 2.5 ? '1.4-6' : '1.4-7'}` : 'นอกแอ่งกรุงเทพฯ · รูป 1.4-3 หรือ 1.4-4';

  return <>
    <SelectField<SpectrumCombination> label="วิธีรวมโหมด" value={combination} onChange={setCombination}
      options={[{ v: 'auto', l: 'อัตโนมัติตามข้อ 4.2.3' }, { v: 'CQC', l: 'CQC' }, { v: 'SRSS', l: 'SRSS' }]} />
    {result.message && <p role="alert" className="warn">{result.message}</p>}
    {v && direction && <>
      <p className="dim">{basin} · ความหน่วง {v.damping}% · ใช้ {v.method}{v.closeModes ? ' สำหรับโหมดที่มีคาบใกล้กัน' : ''}</p>
      <table className="table" aria-label="สรุปแรงเฉือนฐาน Response Spectrum">
        <thead><tr><th>ทิศ</th><th>มวลร่วม</th><th>V สถิต ({U.F})</th><th>Vt พลศาสตร์ ({U.F})</th><th>SF</th><th>Vt หลังปรับ ({U.F})</th></tr></thead>
        <tbody>{v.directions.map((item) => <tr key={item.axis}>
          <th scope="row">{item.axis}</th><td className="num">{fmt(100 * item.massRatio, 2)}%</td><td className="num">{force(item.staticBaseShear)}</td>
          <td className="num">{force(item.modalBaseShear)}</td><td className="num">{fmt(item.scale, 3)}</td><td className="num">{force(item.scaledBaseShear)}</td>
        </tr>)}</tbody>
      </table>
      {v.warnings.length > 0 && <ul className="warn">{v.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
      <Seg<'X' | 'Y'> label="ทิศสำหรับดูรายละเอียด" value={direction.axis} options={v.directions.map((item) => ({ v: item.axis, l: item.axis }))} onChange={setAxis} />
      <SelectField<number> label={`โหมดใช้หา T อ้างอิงทิศ ${direction.axis}`} value={referenceModes[direction.axis] ?? 0}
        onChange={(mode) => setReferenceModes((previous) => ({ ...previous, [direction.axis]: mode || undefined }))}
        options={[{ v: 0, l: `อัตโนมัติ · โหมด ${direction.referenceMode} (มวลมีส่วนร่วมสูงสุด)` },
          ...direction.modes.filter((mode) => mode.effectiveMassRatio > 1e-12).map((mode) => ({ v: mode.number, l: `โหมด ${mode.number} · ${fmt(mode.period, 3)} s · ${fmt(100 * mode.effectiveMassRatio, 2)}%` }))]} />
      <p className="num">W จาก Mass Source {force(direction.effectiveWeight)} {U.F} · T โหมด {fmt(direction.modalPeriod, 3)} s · T ใช้คำนวณ V {fmt(direction.staticPeriod, 3)} s</p>
      <p className="dim">จำกัด T ที่ 1.5 เท่าของ {fmt(v.approximatePeriod, 3)} s · แรงฐานขั้นต่ำ 0.85V = {force(direction.minimumBaseShear)} {U.F} ตามข้อ 4.2.4</p>
      <table className="table" aria-label="การเคลื่อนตัวและ drift">
        <thead><tr><th>ชั้น</th><th>เคลื่อนตัวสูงสุด (mm)</th><th>Drift สูงสุดที่แนวเสา/ผนัง (mm)</th><th>Drift (%)</th></tr></thead>
        <tbody>{direction.storeys.map((level) => <tr key={level.z}><th scope="row">{level.name}</th>
          <td className="num">{fmt(level.displacement * 1000, 2)}</td>
          <td className="num">{level.drift === undefined ? '–' : fmt(level.drift * 1000, 2)}</td>
          <td className="num">{level.driftRatio === undefined ? '–' : fmt(level.driftRatio * 100, 3)}</td>
        </tr>)}</tbody>
      </table>
      <details>
        <summary>Sa และแรงเฉือนฐานแยกตามโหมด · ทิศ {direction.axis}</summary>
        <table className="table" aria-label="ผลแยกตามโหมด">
          <thead><tr><th>โหมด</th><th>T (s)</th><th>Sa (g)</th><th>มวลร่วม (%)</th><th>แรงฐานรายโหมด ({U.F})</th></tr></thead>
          <tbody>{direction.modes.map((mode) => <tr key={mode.number}><th scope="row">{mode.number}</th>
            <td className="num">{fmt(mode.period, 3)}</td><td className="num">{fmt(mode.Sa, 4)}</td>
            <td className="num">{fmt(mode.effectiveMassRatio * 100, 2)}</td><td className="num">{force(mode.baseShear)}</td>
          </tr>)}</tbody>
        </table>
      </details>
      {!!model.members.length && <MemberSpectrum model={model} modal={modal} spectrum={v} axis={direction.axis} units={units} />}
      <p className="dim">ใช้ Cd/R กับการเคลื่อนตัวและ drift ตามข้อ 4.2.2 ชุดโหลดออกแบบในรุ่นนี้ใช้ผลสถิต</p>
    </>}
    <a href={dptSeismicStandard} target="_blank" rel="noreferrer">มยผ. 1301/1302-61 ฉบับปรับปรุงครั้งที่ 1</a>
  </>;
}

function MemberSpectrum({ model, modal, spectrum, axis, units }: {
  model: Model; modal: ModalResult; spectrum: SpectrumResult; axis: 'X' | 'Y'; units: UnitSys;
}) {
  const [open, setOpen] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [search, setSearch] = useState('');
  const U = UNIT_SYS[units];
  const member = memberId ? model.members.find((item) => item.id === memberId) : model.members[0];
  const matches = useMemo(() => {
    if (!open) return [];
    const text = search.trim().toLowerCase();
    return model.members.filter((item) => !text || item.id.toLowerCase().includes(text) || item.name?.toLowerCase().includes(text)).slice(0, 100);
  }, [model, open, search]);
  const options = member && !matches.includes(member) ? [member, ...matches] : matches;
  const peaks = useMemo(() => open && member ? responseSpectrumFramePeaks(model, modal, spectrum, axis, member.id) : null,
    [open, model, modal, spectrum, axis, member]);
  const fmtPeak = (value: number | undefined) => value === undefined ? '–' : fmt(value * U.f, U.d);
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>แรงภายในปลายสมาชิก · ทิศ {axis}</summary>
    {open && <>
      <label className="field">ค้นหาด้วยรหัสหรือชื่อ<input className="input" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <SelectField label="สมาชิกสำหรับดูผลสเปกตรัม" value={member?.id ?? ''} onChange={setMemberId}
        options={options.map((item) => ({ v: item.id, l: item.name ? `${item.name} · ${item.id}` : item.id }))} />
      {peaks && <table className="table" aria-label="แรงภายในปลายสมาชิก Response Spectrum">
        <thead><tr><th>แรงแกน Local</th><th>ยืดหยุ่น i</th><th>ยืดหยุ่น j</th><th>ปรับแล้ว i</th><th>ปรับแล้ว j</th></tr></thead>
        <tbody>{['N', 'V2', 'V3', 'T', 'M2', 'M3'].map((component, i) => <tr key={component}>
          <th scope="row">{component} ({i < 3 ? U.F : U.M})</th>
          <td className="num">{fmtPeak(peaks.elastic[i])}</td><td className="num">{fmtPeak(peaks.elastic[i + 6])}</td>
          <td className="num">{fmtPeak(peaks.scaled[i])}</td><td className="num">{fmtPeak(peaks.scaled[i + 6])}</td>
        </tr>)}</tbody>
      </table>}
      <p className="dim">ค่าพีคแยกตามองค์ประกอบ · คอลัมน์ปรับแล้วใช้ SF × I/R ตามข้อ 4.2.2–4.2.4 · ผลชุดนี้ยังรอการรวมแรงบิดโดยบังเอิญ{peaks?.vertical ? ' และการปรับแรงเฉือนของสมาชิกแนวดิ่ง' : ''}</p>
    </>}
  </details>;
}
