import { useState } from 'react';
import type { Model, Op } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { memberReviewRows } from '../lib/modelReview';

export default function StoryCopy({ model, level, selected, onApply }: { model: Model; level: number; selected: string[]; onApply: (op: Op) => void }) {
  const stories = model.meta?.stories?.slice(1) ?? [];
  const [to, setTo] = useState('');
  const [loads, setLoads] = useState(false);
  const [slabs, setSlabs] = useState(false);
  const from = stories.find((story) => story.z === level);
  const [onlySelected, setOnlySelected] = useState(selected.length > 0);
  const all = memberReviewRows(model).filter((r) => r.story?.z === level && (r.member.kind === 'beam' || r.member.kind === 'column'));
  const active = all.filter((r) => !onlySelected || selected.includes(r.member.id));
  const panels = model.meta?.slabs?.filter((p) => p.z === level && p.type !== 'cantilever' && p.type !== 'post-tensioned') ?? [];
  return <div className="review-table">
    <p>ต้นทาง <strong>{from?.name ?? 'เลือกชั้นในแปลน'} · {fmt(level, 2)} m</strong></p>
    <label className="field">ชั้นปลายทาง<select className="input" aria-label="ชั้นปลายทาง" value={to} onChange={(e) => setTo(e.target.value)}>
      <option value="">เลือกชั้นปลายทาง</option>
      {stories.filter((s) => s.z !== level).map((s) => <option key={s.name} value={s.z}>{s.name} · {fmt(s.z, 2)} m</option>)}
    </select></label>
    <label><input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} /> ใช้เฉพาะคานและเสาที่เลือกในชั้นต้นทาง</label>
    <label><input type="checkbox" checked={slabs} onChange={(e) => setSlabs(e.target.checked)} /> คัดลอกพื้นทั่วไปของชั้น ({panels.length} แผง)</label>
    <label><input type="checkbox" checked={loads} onChange={(e) => setLoads(e.target.checked)} /> คัดลอกโหลดรายคานและโหลดที่กำหนดให้พื้น</label>
    <p className="dim">{active.filter((row) => row.member.kind === 'beam').length} คาน · {active.filter((row) => row.member.kind === 'column').length} เสา · {slabs ? panels.length : 0} พื้น · ใช้หน้าตัดและวัสดุจากต้นทาง</p>
    <button className="btn btn-primary" disabled={!from || !to || Number(to) === level || (!active.length && !(slabs && panels.length))}
      onClick={() => onApply({ op: 'replicateStory', members: active.map((r) => r.member.id), from: level, to: Number(to), loads, slabs })}>คัดลอกไปชั้นปลายทาง</button>
  </div>;
}
