import { useEffect, useMemo, useState } from 'react';
import { floorShellSectionCut, type FloorShellCut, type LoadResult, type Model, type ShellForces } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { UNIT_SYS, type UnitSys } from '../lib/units';
import { NumField, SelectField } from './Fields';

export const SHELL_COMPONENTS = ['M11', 'M22', 'Mmax', 'M12', 'N11', 'N22', 'N12', 'V13', 'V23'] as const;
export type ShellComponent = typeof SHELL_COMPONENTS[number];

export function shellValue(result: ShellForces, component: ShellComponent) {
  const components = { M11: 3, M22: 4, M12: 5, N11: 0, N22: 1, N12: 2, V13: 6, V23: 7 };
  if (component !== 'Mmax') return result[components[component]];
  return (result[3] + result[4]) / 2 + Math.hypot((result[3] - result[4]) / 2, result[5]);
}

export default function ShellResults({ model, result, component, onComponent, onCut, units }: {
  model: Model; result: LoadResult | null; component: ShellComponent; onComponent: (value: ShellComponent) => void;
  onCut: (cut?: FloorShellCut) => void; units: UnitSys;
}) {
  const U = UNIT_SYS[units];
  const unit = component.startsWith('M') ? `${U.M}/m` : `${U.F}/m`;
  const groups = new Map<string, { min: number; max: number; count: number }>();
  let range = 0;
  const ground = result?.groundReactions && Object.values(result.groundReactions).reduce((sum, row) => sum + row[2], 0);
  for (const shell of model.shells ?? []) {
    const f = result?.shells?.[shell.id];
    if (!f) continue;
    const value = shellValue(f, component);
    const id = shell.panel ?? shell.id;
    const item = groups.get(id) ?? { min: Infinity, max: -Infinity, count: 0 };
    item.count++;
    item.min = Math.min(item.min, value);
    item.max = Math.max(item.max, value);
    range = Math.max(range, Math.abs(value));
    groups.set(id, item);
  }

  return <>
    <SelectField<ShellComponent> label="ผล Shell" value={component}
      options={SHELL_COMPONENTS.map((key) => ({ v: key, l: key }))} onChange={onComponent} />
    {groups.size > 0 ? <>
      <p className="num">{result?.id} · {component} ({unit}) · น้ำเงิน {fmt(-range * U.f, U.d)} · แดง {fmt(range * U.f, U.d)}</p>
      <p className="dim">ค่าที่กึ่งกลางแต่ละ element · แกน 1 ตามขอบแรกของ Shell · Mmax คือโมเมนต์หลักที่มากกว่า</p>
      {ground !== undefined && <p className="num">แรงปฏิกิริยาดิน Winkler ΣFZ {fmt(ground * U.f, U.d)} {U.F}</p>}
      <table className="table" aria-label="ค่าสูงสุดและต่ำสุด Shell">
        <thead><tr><th>แผง</th><th>Element</th><th>ต่ำสุด</th><th>สูงสุด</th></tr></thead>
        <tbody>{[...groups].map(([id, value]) => <tr key={id}><th scope="row">{id}</th><td>{value.count}</td>
          <td className="num">{fmt(value.min * U.f, U.d)}</td><td className="num">{fmt(value.max * U.f, U.d)}</td>
        </tr>)}</tbody>
      </table>
      {result && (model.meta?.slabs ?? []).some((panel) => panel.mesh) && <SectionCut model={model} result={result} onCut={onCut} units={units} />}
    </> : <p>เลือกผลจากรอบวิเคราะห์ 3D เพื่อดู contour ของ Shell</p>}
  </>;
}

function SectionCut({ model, result, onCut, units }: { model: Model; result: LoadResult; onCut: (cut?: FloorShellCut) => void; units: UnitSys }) {
  const U = UNIT_SYS[units];
  const panels = (model.meta?.slabs ?? []).filter((panel) => panel.mesh);
  const levels = [...new Set(panels.map((p) => p.z))].sort((a, b) => a - b);
  const defaults = (level: number, axis: FloorShellCut['axis']): FloorShellCut => {
    const levelPanels = panels.filter((p) => p.z === level);
    const p = levelPanels[0];
    const along = axis === 'X' ? ['y0', 'y1'] as const : ['x0', 'x1'] as const;
    return { axis, level, at: axis === 'X' ? (p.x0 + p.x1) / 2 : (p.y0 + p.y1) / 2,
      from: Math.min(...levelPanels.map((p) => p[along[0]])), to: Math.max(...levelPanels.map((p) => p[along[1]])) };
  };
  const [draft, setDraft] = useState(() => defaults(levels[levels.length - 1], 'X'));
  const [open, setOpen] = useState(false);
  const cut = levels.includes(draft.level) ? draft : defaults(levels[levels.length - 1], draft.axis);
  const section = useMemo(() => open ? floorShellSectionCut(model, result, cut) : null, [open, model, result, cut]);
  const { axis, at, level, from, to } = cut;
  const showCut = !!section;
  useEffect(() => { onCut(showCut ? { axis, at, level, from, to } : undefined); }, [onCut, showCut, axis, at, level, from, to]);
  useEffect(() => () => onCut(undefined), [onCut]);
  const value = (n: number) => fmt(n * U.f, U.d);
  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>แรงรวมตามหน้าตัดพื้น Shell</summary>
    {open && <>
      <SelectField label="ระดับหน้าตัด" value={cut.level} options={levels.map((level) => ({ v: level, l: `${level} m` }))}
        onChange={(level) => setDraft(defaults(level, cut.axis))} />
      <SelectField<FloorShellCut['axis']> label="แกนตั้งฉากกับหน้าตัด" value={cut.axis} options={[{ v: 'X', l: 'X · ตัดตามแนว Y' }, { v: 'Y', l: 'Y · ตัดตามแนว X' }]}
        onChange={(axis) => setDraft(defaults(cut.level, axis))} />
      <NumField label={`พิกัด ${cut.axis} ของหน้าตัด`} value={cut.at} unit="m" min={-1e6} onChange={(at) => setDraft({ ...cut, at })} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
        <NumField label="เริ่มช่วงหน้าตัด" value={cut.from} unit="m" min={-1e6} onChange={(from) => setDraft({ ...cut, from })} />
        <NumField label="สิ้นสุดช่วงหน้าตัด" value={cut.to} unit="m" min={-1e6} onChange={(to) => setDraft({ ...cut, to })} />
      </div>
      {section ? <>
        <p className="num">ความกว้าง Shell รวม {fmt(section.width, 3)} m</p>
        <table className="table" aria-label="แรงรวมตามหน้าตัดพื้น Shell"><tbody>
          <tr><th scope="row">แรงตามแกนตั้งฉากหน้าตัด</th><td>{value(section.axial)} {U.F}</td></tr>
          <tr><th scope="row">แรงเฉือนในระนาบพื้น</th><td>{value(section.inPlaneShear)} {U.F}</td></tr>
          <tr><th scope="row">แรงเฉือนตั้งฉากพื้น</th><td>{value(section.transverseShear)} {U.F}</td></tr>
          <tr><th scope="row">โมเมนต์ดัด</th><td>{value(section.bending)} {U.M}</td></tr>
          <tr><th scope="row">โมเมนต์บิด</th><td>{value(section.twisting)} {U.M}</td></tr>
        </tbody></table>
        <p className="dim">รวมค่ากึ่งกลาง Element ตลอดความกว้างที่ตัด · ที่ขอบร่วมใช้ค่าจากฝั่งแกนบวก</p>
      </> : <p>ตรวจพิกัดตัดและช่วงความกว้างที่ทับกับพื้น Shell</p>}
    </>}
  </details>;
}
