import { useState } from 'react';
import type { Model } from '@udomstr/solver';
import { fmt } from '../lib/format';

export default function MassSourceForm({ model, onApply }: { model: Model; onApply: (factors: Record<string, number> | null) => void }) {
  const seismic = model.meta?.lateral?.seismic;
  const cases = model.cases.filter((item) => !['wind', 'seismic'].includes(item.kind));
  const [draft, setDraft] = useState<Record<string, string>>({});
  const factors = cases.map((item) => {
    const fallback = item.kind === 'dead' || item.kind === 'superdead' ? 1 : 0;
    const configured = model.meta?.massFactors ?? seismic?.massSource;
    const value = draft[item.id] ?? String(configured ? configured[item.id] ?? 0 : fallback);
    return { item, value, factor: Number(value) };
  });
  const bad = factors.some(({ value, factor }) => !value.trim() || !Number.isFinite(factor) || factor < 0)
    || !factors.some(({ factor }) => factor > 0);
  return <>
    <p className="dim">ใช้ตัวคูณน้ำหนักสำหรับ Modal และน้ำหนักแผ่นดินไหวแบบสถิตเมื่อเปิดใช้ โปรดตรวจ Load Case ที่มีน้ำหนักตัวเองและโหลดแนวดิ่ง</p>
    {factors.map(({ item, value }) => <label className="field" key={item.id}>{item.id} · {item.name}
      <input className="input num" inputMode="decimal" value={value} onChange={(e) => setDraft({ ...draft, [item.id]: e.target.value })} />
    </label>)}
    <div style={{ display: 'flex', gap: 8 }}>
      <button className="btn btn-primary" disabled={bad} onClick={() => onApply(Object.fromEntries(factors.map(({ item, factor }) => [item.id, factor])))}>ใช้ Mass Source</button>
      <button className="btn" onClick={() => { setDraft({}); onApply(null); }}>ใช้ค่าเริ่มต้น</button>
    </div>
    {seismic && <p>{seismic.massSource ? 'ใช้ Mass Source' : 'ใช้มวลจากวิซาร์ด'} · W = {fmt(seismic.W)} kN · V = {fmt(seismic.V)} kN</p>}
    {seismic?.massSource && <table className="table"><thead><tr><th>ชั้น</th><th>ที่มาน้ำหนัก (kN)</th><th>W (kN)</th><th>F (kN)</th><th>ศูนย์มวล X, Y (m)</th></tr></thead>
      <tbody>{seismic.levels.map((level) => <tr key={level.z}><td>{level.story}</td><td>{Object.entries(level.byCase ?? {}).map(([id, w]) => `${id} ${fmt(w)}`).join(' · ')}</td><td>{fmt(level.W)}</td><td>{fmt(level.F)}</td>
        <td>{level.center ? `${fmt(level.center.x, 3)}, ${fmt(level.center.y, 3)}` : '–'}</td>
      </tr>)}</tbody>
    </table>}
  </>;
}
