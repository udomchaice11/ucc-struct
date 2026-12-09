import { useState } from 'react';
import type { Model } from '@udomstr/solver';
import { fmt } from '../lib/format';

export default function MassSourceForm({ model, onApply }: { model: Model; onApply: (factors: Record<string, number> | null) => void }) {
  const seismic = model.meta?.lateral?.seismic;
  const cases = model.cases.filter((item) => !['wind', 'seismic'].includes(item.kind));
  const [draft, setDraft] = useState<Record<string, string>>({});
  const factors = cases.map((item) => {
    const fallback = item.kind === 'dead' || item.kind === 'superdead' ? 1 : 0;
    const value = draft[item.id] ?? String(seismic?.massSource?.[item.id] ?? fallback);
    return { item, value, factor: Number(value) };
  });
  const bad = factors.some(({ value, factor }) => !value.trim() || !Number.isFinite(factor) || factor < 0)
    || !factors.some(({ factor }) => factor > 0);
  return <>
    <p className="dim">คำนวณ W จากน้ำหนักตัวเองและโหลดแนวดิ่ง Global Z ตามตัวคูณด้านล่าง น้ำหนักที่ลงจุดฐานถูกแยกออก ส่วนจุดเหนือชั้นบนสุดจัดเข้าชั้นที่ใกล้ที่สุด</p>
    {!seismic && <p className="warn">เปิดกรณีแผ่นดินไหวในโมเดลอาคารก่อน</p>}
    {factors.map(({ item, value }) => <label className="field" key={item.id}>{item.id} · {item.name}
      <input className="input num" inputMode="decimal" value={value} onChange={(e) => setDraft({ ...draft, [item.id]: e.target.value })} />
    </label>)}
    <div style={{ display: 'flex', gap: 8 }}>
      <button className="btn btn-primary" disabled={!seismic || bad} onClick={() => onApply(Object.fromEntries(factors.map(({ item, factor }) => [item.id, factor])))}>ใช้ Mass Source</button>
      <button className="btn" disabled={!seismic} onClick={() => { setDraft({}); onApply(null); }}>กลับไปใช้ค่าจากวิซาร์ด</button>
    </div>
    {seismic && <p>{seismic.massSource ? 'ใช้ Mass Source' : 'ใช้มวลจากวิซาร์ด'} · W = {fmt(seismic.W)} kN · V = {fmt(seismic.V)} kN</p>}
    {seismic?.massSource && <table className="table"><thead><tr><th>ชั้น</th><th>ที่มาน้ำหนัก (kN)</th><th>W (kN)</th><th>F (kN)</th></tr></thead>
      <tbody>{seismic.levels.map((level) => <tr key={level.z}><td>{level.story}</td><td>{Object.entries(level.byCase ?? {}).map(([id, w]) => `${id} ${fmt(w)}`).join(' · ')}</td><td>{fmt(level.W)}</td><td>{fmt(level.F)}</td></tr>)}</tbody>
    </table>}
  </>;
}
