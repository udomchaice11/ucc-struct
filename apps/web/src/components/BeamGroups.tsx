import { useState } from 'react';
import type { BeamDesign, Model } from '@udomstr/solver';
import { fmt, ratioText } from '../lib/format';

export default function BeamGroups({ model, beams, onSelect, onApply }: { model: Model; beams: BeamDesign[]; onSelect: (ids: string[]) => void; onApply: (name: string, ids: string[]) => void }) {
  const [ids, setIds] = useState(() => beams.map((beam) => beam.id));
  const existing = new Set(model.designGroups?.map((g) => g.name));
  const [name, setName] = useState(() => {
    let index = 1;
    while (existing.has(`B${index}`)) index++;
    return `B${index}`;
  });
  const names = new Map(model.members.map((member) => [member.id, member.name]));
  return <div className="review-table">
    <p className="dim">เสนอจากคานแนวต่อเนื่อง หน้าตัดและวัสดุเดียวกัน ช่วงต่างจากคานต้นแบบไม่เกิน 10% และใช้เหล็กกับปลอกชุดเดียวกันจากผลออกแบบล่าสุด</p>
    <table className="table"><thead><tr><th>ใช้</th><th>คาน</th><th>L (m)</th><th>เหล็กบน i / j</th><th>เหล็กล่าง</th><th>ปลอก</th><th>D/C</th></tr></thead><tbody>
      {beams.map((d) => <tr key={d.id}><td><input type="checkbox" aria-label={`จัดกลุ่ม ${names.get(d.id) ?? d.id}`} checked={ids.includes(d.id)}
        onChange={(e) => setIds(e.target.checked ? [...ids, d.id] : ids.filter((id) => id !== d.id))} /></td>
        <td><button className="chip" onClick={() => onSelect([d.id])}>{names.get(d.id) ?? d.id}</button></td><td>{fmt(d.L, 2)}</td>
        <td>{d.barsTopI.label} / {d.barsTopJ.label}</td><td>{d.barsBot.label}</td><td>{d.stirrup}@{d.s}</td><td>{ratioText(d.ratio)}</td></tr>)}
    </tbody></table>
    <label className="field">เบอร์ออกแบบ<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
    {existing.has(name.trim()) && <p className="warn">เบอร์นี้ใช้อยู่แล้ว</p>}
    <div className="review-actions">
      <button className="btn" disabled={!ids.length} onClick={() => onSelect(ids)}>ดูคานที่เลือกในโมเดล</button>
      <button className="btn btn-primary" disabled={ids.length < 2 || !name.trim() || existing.has(name.trim())} onClick={() => onApply(name.trim(), ids)}>สร้างกลุ่ม {ids.length} คาน</button>
    </div>
  </div>;
}
