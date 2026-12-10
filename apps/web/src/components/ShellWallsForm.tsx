import { useState } from 'react';
import { validShellWall, type Model, type ShellWall } from '@udomstr/solver';
import { SelectField } from './Fields';

type Dimension = 'at' | 'start' | 'end' | 'z0' | 'z1' | 'thickness' | 'size';
const fields: { key: Dimension; label: string }[] = [
  { key: 'at', label: 'พิกัดแกนตั้งฉาก' }, { key: 'start', label: 'พิกัดเริ่มแนวผนัง' },
  { key: 'end', label: 'พิกัดสิ้นสุดแนวผนัง' }, { key: 'z0', label: 'ระดับฐาน' },
  { key: 'z1', label: 'ระดับยอด' }, { key: 'thickness', label: 'ความหนา' },
  { key: 'size', label: 'ขนาด Mesh สูงสุด' },
];

export default function ShellWallsForm({ model, level, onApply, onRemove }: {
  model: Model; level: number;
  onApply: (wall: ShellWall) => boolean; onRemove: (id: string) => boolean;
}) {
  const walls = model.meta?.shellWalls ?? [];
  const initial = (): ShellWall => {
    const gridX = model.meta?.gridX ?? [], gridY = model.meta?.gridY ?? [];
    const z0 = model.meta?.stories?.[0]?.z ?? 0;
    const reserved = new Set([...walls, ...(model.meta?.slabs ?? [])].map((item) => item.id));
    let index = 1;
    while (reserved.has(`W${index}`)) index++;
    return { id: `W${index}`, axis: 'X', at: gridY[0]?.y ?? 0, start: gridX[0]?.x ?? 0,
      end: gridX[1]?.x ?? (gridX[0]?.x ?? 0) + 4, z0, z1: level > z0 ? level : z0 + 3,
      material: model.materials.find((m) => m.fc !== undefined)?.id ?? model.materials[0]?.id ?? '',
      thickness: 0.2, size: 1 };
  };
  const [editing, setEditing] = useState('');
  const [draft, setDraft] = useState(initial);
  const valid = validShellWall(draft) && model.materials.some((m) => m.id === draft.material);
  return <form onSubmit={(event) => {
    event.preventDefault();
    if (valid && onApply(draft)) setEditing(draft.id);
  }}>
    <SelectField label="ผนัง Shell" value={editing}
      options={[{ v: '', l: 'เพิ่มผนัง' }, ...walls.map((wall) => ({ v: wall.id, l: `${wall.id} · ${wall.axis}` }))]}
      onChange={(id) => { setEditing(id); setDraft(walls.find((wall) => wall.id === id) ?? initial()); }} />
    <SelectField label="แนวผนัง" value={draft.axis} options={[{ v: 'X', l: 'ขนาน X · Y คงที่' }, { v: 'Y', l: 'ขนาน Y · X คงที่' }]}
      onChange={(axis) => setDraft({ ...draft, axis })} />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
      {fields.map(({ key, label }) => <label className="field" key={key}>{label} · m
        <input className="input num" type="number" required step="any" value={Number.isFinite(draft[key]) ? draft[key] : ''}
          onChange={(event) => setDraft({ ...draft, [key]: event.target.valueAsNumber })} />
      </label>)}
    </div>
    <SelectField label="วัสดุผนัง" value={draft.material}
      options={model.materials.map((material) => ({ v: material.id, l: material.name ?? material.id }))}
      onChange={(material) => setDraft({ ...draft, material })} />
    <label className="field"><span><input type="checkbox" checked={draft.fixedBase ?? false}
      onChange={(event) => setDraft({ ...draft, fixedBase: event.target.checked })} /> ยึดแน่นตลอดแนวฐานผนัง</span></label>
    <p className="dim">เลือกผนังหลายแนวเพื่อประกอบแกน Core · ถ้าไม่ยึดแนวฐาน โปรแกรมใช้จุดรองรับของโมเดล</p>
    <div className="row">
      <button className="btn btn-primary" disabled={!valid} type="submit">{editing ? 'บันทึกผนัง' : 'เพิ่มผนัง'}</button>
      {editing && <button className="btn" type="button" onClick={() => {
        if (!onRemove(editing)) return;
        setEditing(''); setDraft(initial());
      }}>ลบผนัง</button>}
    </div>
  </form>;
}
