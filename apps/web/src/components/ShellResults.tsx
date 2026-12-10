import type { LoadResult, Model, ShellForces } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { UNIT_SYS, type UnitSys } from '../lib/units';
import { SelectField } from './Fields';

export const SHELL_COMPONENTS = ['M11', 'M22', 'Mmax', 'M12', 'N11', 'N22', 'N12', 'V13', 'V23'] as const;
export type ShellComponent = typeof SHELL_COMPONENTS[number];

export function shellValue(result: ShellForces, component: ShellComponent) {
  const components = { M11: 3, M22: 4, M12: 5, N11: 0, N22: 1, N12: 2, V13: 6, V23: 7 };
  if (component !== 'Mmax') return result[components[component]];
  return (result[3] + result[4]) / 2 + Math.hypot((result[3] - result[4]) / 2, result[5]);
}

export default function ShellResults({ model, result, component, onComponent, units }: {
  model: Model; result: LoadResult | null; component: ShellComponent; onComponent: (value: ShellComponent) => void; units: UnitSys;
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
    </> : <p>เลือกผลจากรอบวิเคราะห์ 3D เพื่อดู contour ของ Shell</p>}
  </>;
}
