import { useState } from 'react';
import type { Model, Op } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { slabLoadForCase } from '../lib/appliedLoads';

export type AppliedLoadMode = 'frame' | 'slab';

export default function MemberLoads({ model, level, target, mode, caseId, show, selected = [], onTarget, onMode, onCase, onShow, onApply }: {
  model: Model; level: number; target: string; mode: AppliedLoadMode; caseId: string; show: boolean; selected?: string[];
  onTarget: (id: string) => void; onMode: (mode: AppliedLoadMode) => void; onCase: (id: string) => void;
  onShow: (show: boolean) => void; onApply: (op: Op) => void;
}) {
  const [edit, setEdit] = useState<{ key: string; text: string }>();
  const panel = model.meta?.slabs?.find((slab) => slab.id === target);
  const slabs = (model.meta?.slabs ?? []).filter((slab) => slab.id === target || Math.abs(slab.z - level) < 1e-6);
  const beams = model.members.filter((member) => member.kind !== 'column');
  const batch = mode === 'frame' && target === '__selection';
  const picked = beams.filter((beam) => selected.includes(beam.id));
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const levels = [...new Set(picked.map((beam) => {
    const z = Math.max(nodes.get(beam.i)?.z ?? 0, nodes.get(beam.j)?.z ?? 0);
    return model.meta?.stories?.find((story) => Math.abs(story.z - z) < 1e-6)?.name ?? `${fmt(z)} m`;
  }))];
  const beamLoads = model.memberLoads.filter((load) => load.member === target && load.case === caseId);
  const fieldKey = `${mode}/${target}/${caseId}`;
  const stored = mode === 'slab' ? panel?.extraLoads?.[caseId] ?? 0 : -(beamLoads.find((load) => load.assignment === 'frame')?.w ?? 0);
  const text = edit?.key === fieldKey ? edit.text : batch ? '' : String(stored);
  const value = Number(text);
  const canEdit = !!caseId && (mode === 'slab' ? !!panel && panel.type !== 'cantilever' : batch ? picked.length > 0 : beams.some((member) => member.id === target));
  const commit = () => {
    onApply(mode === 'slab' ? { op: 'assignSlabLoad', slab: target, case: caseId, q: value } : batch ? { op: 'assignFrameLoads', members: picked.map((beam) => beam.id), case: caseId, w: -value } : { op: 'assignFrameLoad', member: target, case: caseId, w: -value });
    setEdit(undefined);
  };
  return <>
    <div className="seg" role="group" aria-label="ชนิดวัตถุ">
      <button aria-pressed={mode === 'frame'} onClick={() => onMode('frame')}>คาน</button>
      <button aria-pressed={mode === 'slab'} onClick={() => onMode('slab')}>พื้น</button>
    </div>
    <label className="field">Load Case
      <select className="input" aria-label="Load Case สำหรับใส่โหลด" value={caseId} onChange={(e) => onCase(e.target.value)}>
        {model.cases.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}
      </select>
    </label>
    <label className="field">{mode === 'slab' ? 'แผงพื้นในชั้นที่แสดง' : 'เลือกคาน'}
      <select className="input" aria-label="วัตถุสำหรับใส่โหลด" value={target} onChange={(e) => onTarget(e.target.value)}>
        <option value="">เลือกจากรายการหรือคลิกในแปลน</option>
        {mode === 'frame' && picked.length > 0 && <option value="__selection">คานที่เลือก ({picked.length})</option>}
        {mode === 'slab' ? slabs.map((slab) => <option key={slab.id}>{slab.id}</option>)
          : beams.map((beam) => <option key={beam.id} value={beam.id}>{beam.name ? `${beam.name} · ` : ''}{beam.id}</option>)}
      </select>
    </label>
    {batch && <p className="dim">ใช้กับคาน {picked.length} ชิ้น · ชั้น {levels.join(', ')} · {caseId}</p>}
    <label><input type="checkbox" checked={show} onChange={(e) => onShow(e.target.checked)} /> แสดงโหลดของกรณีนี้บนโมเดล</label>
    <label className="field">โหลดที่กำหนดเอง ({mode === 'slab' ? 'kN/m²' : 'kN/m'} · ลงเป็นบวก)
      <input className="input num" inputMode="decimal" value={text} disabled={!canEdit} onChange={(e) => setEdit({ key: fieldKey, text: e.target.value })} />
    </label>
    <button className="btn btn-primary" disabled={!canEdit || !text.trim() || !Number.isFinite(value) || (mode === 'slab' && value < 0)} onClick={commit}>{batch ? `ใช้กับคาน ${picked.length} ชิ้น` : 'บันทึกโหลดรายตัว'}</button>
    <p className="dim">ใส่ 0 เพื่อล้างค่าที่กำหนดเอง โหลดเดิมจากโมเดลและโหลดที่ถ่ายมาจากพื้นยังอยู่</p>
    {mode === 'slab' && panel && <p>โหลดพื้นที่รวมใน {caseId} <strong>{fmt(slabLoadForCase(panel, caseId))} kN/m²</strong> {panel.type === 'cantilever' && '· พื้นยื่นใช้โหลดชุดเดิมจากโมเดล'}</p>}
    {mode === 'frame' && target && !batch && <table className="table"><thead><tr><th>ที่มา</th><th>ทิศ</th><th>ต้น → ปลาย</th><th>ช่วง (%)</th></tr></thead>
      <tbody>{beamLoads.map((load, index) => <tr key={index}>
        <td>{load.assignment === 'frame' ? 'กำหนดเอง' : load.src ?? 'โหลดในโมเดล'}</td><td>{load.dir}</td>
        <td>{fmt(load.w)} → {fmt(load.w2 ?? load.w)} {load.dir === 'T' ? 'kN·m/m' : 'kN/m'}</td>
        <td>{fmt((load.a ?? 0) * 100, 0)}–{fmt((load.b ?? 1) * 100, 0)}</td>
      </tr>)}</tbody></table>}
  </>;
}
