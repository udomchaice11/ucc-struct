import { useState } from 'react';
import { panelPtLoads, panelPtShellLoads, validPtProfile, type Model, type PtSlabLayout, type SlabPanel } from '@udomstr/solver';
import { fmt } from '../lib/format';
import TendonProfile from './TendonProfile';
import { NumField, SelectField, Toggle } from './Fields';

const initial: PtSlabLayout = {
  system: 'flat-plate',
  x: { layout: 'banded', tendons: 0, force: 0 },
  y: { layout: 'uniform', tendons: 0, force: 0 },
};

export default function PtLayoutForm({ model, panel, onApply }: { model: Model; panel: SlabPanel; onApply: (layout: PtSlabLayout) => void }) {
  const [layout, setLayout] = useState(panel.pt ?? initial);
  const system = layout.system;
  const dimension = { x: 0, y: 0, depth: 0 };
  const patch = (key: 'drop' | 'capital', axis: 'x' | 'y' | 'depth', v: number) => setLayout((previous) => ({
    ...previous, [key]: { ...previous[key]!, [axis]: v },
  }));
  const valid = [layout.drop, layout.capital].every((item) => !item || [item.x, item.y, item.depth].every((value) => value > 0))
    && (system !== 'band-beam' || !!layout.bandBeam && layout.bandBeam.width > 0 && layout.bandBeam.depth > panel.thickness)
    && [layout.x, layout.y].every((axis) => Number.isInteger(axis.tendons) && (axis.tendons === 0 || axis.force > 0)
      && (!axis.profile || validPtProfile(axis.profile, panel.thickness)));
  const transfer = layout.applyFrameLoads && valid ? (panel.mesh ? panelPtShellLoads : panelPtLoads)(model, { ...panel, pt: layout }) : null;
  return <>
    <p className="dim">{panel.mesh ? 'ผังนี้ใช้ Shell MITC4 แผงหนาพิเศษใช้ความหนาและเยื้องแกนตามรูปทรงที่ตั้ง' : 'ผังนี้ส่งแรงไปยังโครงคาน–เสาขอบแผง ใช้ Shell mesh จากหน้าพื้นสำหรับการถ่ายแรงเข้าแผงโดยตรง'}</p>
    <SelectField label="ระบบพื้น PT" value={system} options={[
      { v: 'flat-plate', l: 'Flat plate' }, { v: 'flat-slab', l: 'Flat slab' }, { v: 'band-beam', l: 'Band beam' },
    ]} onChange={(value) => setLayout({ ...layout, system: value, drop: undefined, capital: undefined, bandBeam: value === 'band-beam' ? { width: 0, depth: 0 } : undefined })} />
    {system === 'flat-slab' && (['drop', 'capital'] as const).map((key) => <div key={key}>
      <Toggle label={key === 'drop' ? 'Drop panel' : 'Column capital'} checked={!!layout[key]} onChange={(v) => setLayout({ ...layout, [key]: v ? dimension : undefined })} />
      {layout[key] && (['x', 'y', 'depth'] as const).map((axis) => <NumField key={axis} label={axis === 'depth' ? 'ความลึกเพิ่ม' : `ขนาด ${axis.toUpperCase()}`} unit="m" value={layout[key]![axis]} onChange={(value) => patch(key, axis, value)} />)}
    </div>)}
    {layout.bandBeam && (['width', 'depth'] as const).map((key) => <NumField key={key} label={key === 'width' ? 'ความกว้างแถบคาน' : 'ความลึกรวมของแถบคาน'} unit="m"
      value={layout.bandBeam![key]} onChange={(value) => setLayout({ ...layout, bandBeam: { ...layout.bandBeam!, [key]: value } })} />)}
    {(['x', 'y'] as const).map((axis) => <fieldset key={axis}>
      <legend>แนวลวด {axis.toUpperCase()}</legend>
      <SelectField label="การกระจาย" value={layout[axis].layout} options={[{ v: 'banded', l: 'Banded' }, { v: 'uniform', l: 'Uniform' }]}
        onChange={(value) => setLayout({ ...layout, [axis]: { ...layout[axis], layout: value } })} />
      <NumField label="จำนวนเส้นในแผง" value={layout[axis].tendons} onChange={(tendons) => setLayout({ ...layout, [axis]: { ...layout[axis], tendons } })} />
      <NumField label="แรงอัดประสิทธิผลต่อเส้น" unit="kN" value={layout[axis].force} onChange={(force) => setLayout({ ...layout, [axis]: { ...layout[axis], force } })} />
      <TendonProfile axis={axis === 'x' ? 'X' : 'Y'} span={axis === 'x' ? panel.x1 - panel.x0 : panel.y1 - panel.y0} thickness={panel.thickness}
        profile={layout[axis].profile} onChange={(profile) => setLayout({ ...layout, [axis]: { ...layout[axis], profile } })} />
    </fieldset>)}
    <Toggle label={`ส่งแรงสมมูลจากลวดเข้า${panel.mesh ? ' Shell' : 'จุดต่อคาน–เสา'} (Load Case PT)`} checked={!!layout.applyFrameLoads}
      onChange={(applyFrameLoads) => setLayout({ ...layout, applyFrameLoads })} />
    {layout.applyFrameLoads && <p className="dim">ใช้แรงประสิทธิผลคงที่และช่วงลวดเส้นตรง {panel.mesh ? 'วางลวด Banded ที่แนวกลางแถบ วางลวด Uniform ตามระยะเท่า ๆ กัน' : 'แบ่งแรงไปยังคานขอบคู่ขนานข้างละเท่ากัน'} รัน 3D แล้วเลือก PT</p>}
    {transfer?.error && <p className="err" role="alert">{transfer.error}</p>}
    {!!transfer?.loads.length && <details><summary>แรงสมมูลที่ {transfer.loads.length} จุดต่อ</summary>
      <table className="table"><thead><tr><th>จุดต่อ</th><th>FX (kN)</th><th>FY (kN)</th><th>FZ (kN)</th><th>MX (kN·m)</th><th>MY (kN·m)</th></tr></thead>
        <tbody>{transfer.loads.map((load) => <tr key={load.node}><td>{load.node}</td>{load.F.slice(0, 5).map((value, i) => <td key={i}>{fmt(value)}</td>)}</tr>)}</tbody>
      </table>
    </details>}
    <button className="btn btn-primary" disabled={!valid || !!transfer?.error} onClick={() => onApply(layout)}>บันทึกผัง PT</button>
  </>;
}
