import { useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { stairLoads, type DOF6, type Fix6, type Op, type ReleaseDof } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { NumField, Seg, Toggle } from './Fields';

export type DialogKind = 'divide' | 'mesh' | 'release' | 'section' | 'columnOnBeam' | 'stair' | 'group' | 'drop' | 'color' | 'lineLoad' | 'designGroup' | 'support' | 'jointSpring';

const FIX_PRESETS: { id: string; label: string; fix: Fix6 | null; note: string }[] = [
  { id: 'fixed', label: 'ยึดแน่น Fixed', fix: [true, true, true, true, true, true], note: 'Ux Uy Uz Rx Ry Rz' },
  { id: 'pinned', label: 'หมุด Pinned', fix: [true, true, true, false, false, false], note: 'Ux Uy Uz' },
  { id: 'roller', label: 'ลูกกลิ้ง Roller', fix: [false, false, true, false, false, false], note: 'Uz' },
  { id: 'free', label: 'ไม่มี (Free)', fix: null, note: 'ลบจุดรองรับ' },
];

export const SWATCHES = ['#e8613c', '#e2a52b', '#2f9e63', '#2fa3a0', '#2f7fe0', '#6d4ae0', '#c2410c', '#64748b'];

function Shell({ title, sub, children, onClose, onOk, okLabel = 'ใช้คำสั่ง', okDisabled }: { title: string; sub: string; children: ReactNode; onClose: () => void; onOk: () => void; okLabel?: string; okDisabled?: boolean }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal fadein" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (!okDisabled) onOk(); }} style={{ width: 'min(460px, 100%)', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ flex: 1 }}><h2 style={{ fontSize: 18 }}>{title}</h2><span className="dim" style={{ fontSize: 13 }}>{sub}</span></div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="ปิด"><X size={18} /></button>
        </div>
        {children}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>ยกเลิก</button>
          <button type="submit" className="btn btn-primary" disabled={okDisabled}>{okLabel}</button>
        </div>
      </form>
    </div>
  );
}

export default function OpDialog({ kind, selected, defaults, cases = [], sections = [], designNames = [], markPrefix = 'B', targetNote, springDefaults, onSprings, onClose, onApply }: {
  kind: DialogKind; selected: string[]; defaults: { b: number; h: number; colB: number; colH: number }; cases?: { id: string; name: string }[]; sections?: { id: string; name: string }[]; designNames?: string[]; markPrefix?: string;
  /** Support dialog: how the joints were chosen */
  targetNote?: string;
  springDefaults?: DOF6;
  onSprings?: () => void;
  onClose: () => void; onApply: (o: Op) => void;
}) {
  const [fix, setFix] = useState<Fix6>([true, true, true, true, true, true]);
  const [springInputs, setSpringInputs] = useState(() => (springDefaults ?? [0, 0, 0, 0, 0, 0]).map(String));
  const [n, setN] = useState(kind === 'mesh' ? 4 : 2);
  const [end, setEnd] = useState<'i' | 'j' | 'both'>('both');
  const [dofs, setDofs] = useState<Record<ReleaseDof, boolean>>({ M3: true, M2: false, T: false });
  const [on, setOn] = useState(true);
  const [b, setB] = useState(kind === 'columnOnBeam' ? defaults.colB : defaults.b);
  const [h, setH] = useState(kind === 'columnOnBeam' ? defaults.colH : defaults.h);
  const [at, setAt] = useState(0.5);
  const [name, setName] = useState('');
  const [st, setSt] = useState({ span: 3, t: 0.15, riser: 0.17, tread: 0.25, finish: 1.0, ll: 3.0 });
  const count = `${selected.length} ชิ้นที่เลือก`;
  const [dz, setDz] = useState(0.3);
  const [color, setColor] = useState(SWATCHES[0]);
  const [lc, setLc] = useState(cases.find((c) => c.id === 'SDL')?.id ?? cases[0]?.id ?? 'DL');
  const [sectionId, setSectionId] = useState('');
  const [flangeWidth, setFlangeWidth] = useState(0.9);
  const [flangeThickness, setFlangeThickness] = useState(0.15);
  const [w, setW] = useState(5);
  const nextMark = (p: string) => { let k = 1; while (designNames.includes(`${p}${k}`)) k++; return `${p}${k}`; };
  const [mark, setMark] = useState(nextMark(markPrefix));

  switch (kind) {
    case 'divide':
    case 'mesh':
      return (
        <Shell title={kind === 'mesh' ? 'Mesh คาน' : 'แบ่งคาน'} sub={`${count} · แบ่งเป็นช่วงเท่า ๆ กัน น้ำหนักบนคานถูกแบ่งตามตำแหน่งจริง`} onClose={onClose} onOk={() => onApply({ op: 'divide', members: selected, n })}>
          <NumField label="จำนวนช่วงต่อชิ้น" value={n} min={2} max={20} onChange={(v) => setN(Math.round(v))} />
        </Shell>
      );
    case 'release':
      return (
        <Shell title="ปลดแรง (Release)" sub={`${count} · ปลดโมเมนต์หรือแรงบิดที่ปลายชิ้นส่วน`} onClose={onClose} onOk={() => onApply({ op: 'release', members: selected, end, dofs: (Object.keys(dofs) as ReleaseDof[]).filter((k) => dofs[k]), on })} okDisabled={!Object.values(dofs).some(Boolean)}>
          <Seg<'i' | 'j' | 'both'> label="ปลาย" value={end} onChange={setEnd} options={[{ v: 'i', l: 'ปลาย i' }, { v: 'j', l: 'ปลาย j' }, { v: 'both', l: 'ทั้งสองปลาย' }]} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            <Toggle label="M3 (โมเมนต์หลัก)" checked={dofs.M3} onChange={(v) => setDofs({ ...dofs, M3: v })} />
            <Toggle label="M2 (โมเมนต์รอง)" checked={dofs.M2} onChange={(v) => setDofs({ ...dofs, M2: v })} />
            <Toggle label="T (แรงบิด)" checked={dofs.T} onChange={(v) => setDofs({ ...dofs, T: v })} />
          </div>
          <Seg<'on' | 'off'> label="การกระทำ" value={on ? 'on' : 'off'} onChange={(v) => setOn(v === 'on')} options={[{ v: 'on', l: 'ปลด' }, { v: 'off', l: 'ยกเลิกการปลด' }]} />
          <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>ปลด T ที่คานขอบเพื่อตัดแรงบิดจากพื้นยื่น (torsion release) ได้ ถ้าปลดจนเป็นกลไก โปรแกรมจะล็อก DOF ที่ไม่มีสติฟเนสและแจ้งเตือน</p>
        </Shell>
      );
    case 'section': {
      const tee = sectionId === '__tee';
      const custom = !sectionId || tee;
      return (
        <Shell title="เปลี่ยนหน้าตัด" sub={count} onClose={onClose} okDisabled={tee && (flangeWidth <= b || flangeThickness >= h)}
          onOk={() => onApply(custom
            ? { op: 'section', members: selected, b, h, flange: tee ? { width: flangeWidth, thickness: flangeThickness } : undefined }
            : { op: 'sectionRef', members: selected, section: sectionId })}>
          <label className="field">หน้าตัดที่กำหนดไว้<select className="input" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="">กำหนดขนาดสี่เหลี่ยมเอง</option>
            <option value="__tee">กำหนดหน้าตัดตัว T</option>{sections.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
          </select></label>
          {custom && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <NumField label={tee ? 'ความกว้างเอว' : 'b'} unit="m" value={b} min={0.1} max={3} onChange={setB} />
            <NumField label={tee ? 'ความลึกรวม' : 'h'} unit="m" value={h} min={0.1} max={3} onChange={setH} />
            {tee && <>
              <NumField label="ความกว้างปีก" unit="m" value={flangeWidth} min={0.1} max={10} onChange={setFlangeWidth} />
              <NumField label="ความหนาปีก" unit="m" value={flangeThickness} min={0.02} max={3} onChange={setFlangeThickness} />
            </>}
          </div>}
          {tee && <p className="dim">ใช้หน้าตัดเต็มและความแข็งบิดโดยประมาณสำหรับการวิเคราะห์ · การตรวจเหล็กเสริมตัว T อยู่ในเฟสออกแบบ</p>}
        </Shell>
      );
    }
    case 'columnOnBeam':
      return (
        <Shell title="เสาตั้งบนคาน" sub={`คาน ${selected[0]} · เสาขึ้นไปทุกชั้นด้านบน แล้วเชื่อมกับคานชั้นบนที่ตำแหน่งเดียวกัน`} onClose={onClose} onOk={() => onApply({ op: 'columnOnBeam', member: selected[0], at, b, h })}>
          <NumField label="ตำแหน่งบนคาน (สัดส่วนจากปลาย i)" value={at} min={0.05} max={0.95} onChange={setAt} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <NumField label="เสา b" unit="m" value={b} min={0.15} max={2} onChange={setB} />
            <NumField label="เสา h" unit="m" value={h} min={0.15} max={2} onChange={setH} />
          </div>
        </Shell>
      );
    case 'stair': {
      const s = stairLoads(st);
      return (
        <Shell title="บันได" sub={`${count} · ถ่ายแรงปฏิกิริยาของบันไดลงคานรองรับ (SDL + LL)`} onClose={onClose} onOk={() => onApply({ op: 'stair', members: selected, ...st })}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <NumField label="ช่วงบันได (แนวราบ)" unit="m" value={st.span} min={0.5} max={10} onChange={(v) => setSt({ ...st, span: v })} />
            <NumField label="ท้องพื้นบันไดหนา" unit="m" value={st.t} min={0.08} max={0.4} onChange={(v) => setSt({ ...st, t: v })} />
            <NumField label="ลูกตั้ง" unit="m" value={st.riser} min={0.1} max={0.25} onChange={(v) => setSt({ ...st, riser: v })} />
            <NumField label="ลูกนอน" unit="m" value={st.tread} min={0.2} max={0.4} onChange={(v) => setSt({ ...st, tread: v })} />
            <NumField label="ผิว + ราวกันตก" unit="kN/m²" value={st.finish} min={0} max={5} onChange={(v) => setSt({ ...st, finish: v })} />
            <NumField label="LL บันได" unit="kN/m²" value={st.ll} min={0} max={10} onChange={(v) => setSt({ ...st, ll: v })} />
          </div>
          <div className="eq" style={{ fontFamily: 'var(--mono)', fontSize: 12.5, padding: 10, borderRadius: 8, background: 'var(--bg2)', border: '1px solid var(--line)', whiteSpace: 'pre-wrap' }}>
            {`DL = 24 (t / cosθ + R/2) + ผิว = ${fmt(s.dl, 2)} kN/m²  (cosθ = ${fmt(s.cos, 3)})
แรงลงคานแต่ละตัว: D ${fmt(s.wD, 2)} kN/m · L ${fmt(s.wL, 2)} kN/m`}
          </div>
        </Shell>
      );
    }
    case 'drop':
      return (
        <Shell title="คานลดระดับ" sub={`${count} · แนวแกนคานต่ำกว่าระดับพื้น ต่อกับเสาด้วย rigid link`} onClose={onClose} onOk={() => onApply({ op: 'drop', members: selected, dz })}>
          <NumField label="ลดระดับลง (0 = ยกเลิก)" unit="m" value={dz} min={0} max={3} onChange={setDz} />
          <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>ใช้กับห้องน้ำ ระเบียง หรือพื้นต่างระดับ คานจะรับโมเมนต์เพิ่มจากระยะเยื้อง ส่งออก SAP2000 / midas เป็น end offset</p>
        </Shell>
      );
    case 'color':
      return (
        <Shell title="สีชิ้นส่วน" sub={count} onClose={onClose} onOk={() => onApply({ op: 'color', members: selected, color })}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {SWATCHES.map((c) => <button key={c} type="button" aria-label={`สี ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} style={{ width: 36, height: 36, borderRadius: 8, background: c, border: c === color ? '3px solid var(--ink)' : '1px solid var(--line2)' }} />)}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}><input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="เลือกสีเอง" style={{ width: 44, height: 36, border: 0, background: 'none' }} />เลือกเอง</label>
          </div>
          <button type="button" className="btn" onClick={() => onApply({ op: 'color', members: selected, color: null })}>ล้างสี (กลับเป็นสีตามชนิด)</button>
        </Shell>
      );
    case 'lineLoad':
      return (
        <Shell title="น้ำหนักแผ่บนคาน" sub={`${count} · ตามแนวดิ่ง ลงเป็นบวก`} onClose={onClose} onOk={() => onApply({ op: 'lineLoad', members: selected, case: lc, w: -w })}>
          <div className="field"><label htmlFor="ll-case">Load case</label><select id="ll-case" className="input" value={lc} onChange={(e) => setLc(e.target.value)}>{cases.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name}</option>)}</select></div>
          <NumField label="น้ำหนัก" unit="kN/m" value={w} min={-1000} max={1000} onChange={setW} />
        </Shell>
      );
    case 'designGroup':
      return (
        <Shell title="กลุ่มออกแบบ (mark)" sub={`${count} · ออกแบบด้วยเหล็กชุดเดียว จากค่ามากสุดของทุกชิ้น`} onClose={onClose} onOk={() => onApply({ op: 'designGroup', name: mark.trim(), members: selected })} okDisabled={!mark.trim()} okLabel="บันทึกกลุ่มออกแบบ">
          <div className="field"><label htmlFor="mark">ชื่อ mark</label><input id="mark" className="input" value={mark} onChange={(e) => setMark(e.target.value)} placeholder="B1, C1, GB1" autoFocus /></div>
          {designNames.length > 0 && <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>มีอยู่แล้ว: {designNames.join(', ')} · ใช้ชื่อเดิมเพื่อแทนที่สมาชิกของกลุ่มนั้น</p>}
        </Shell>
      );
    case 'support':
      return (
        <Shell title="จุดรองรับ (Joint Restraints)" sub={`${selected.length} จุด · ${targetNote ?? ''}`} onClose={onClose} onOk={() => onApply({ op: 'support', nodes: selected, fix: fix.some(Boolean) ? fix : null })} okDisabled={!selected.length}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {FIX_PRESETS.map((p) => {
              const on = p.fix ? p.fix.every((v, i) => v === fix[i]) : !fix.some(Boolean);
              return <button key={p.id} type="button" className="btn" aria-pressed={on} onClick={() => setFix(p.fix ? [...p.fix] as Fix6 : [false, false, false, false, false, false])} style={{ flexDirection: 'column', alignItems: 'flex-start', height: 'auto', padding: '8px 10px', borderColor: on ? 'var(--acc)' : undefined, background: on ? 'var(--acc-soft)' : undefined }}><strong style={{ fontSize: 14 }}>{p.label}</strong><span className="dim num" style={{ fontSize: 12 }}>{p.note}</span></button>;
            })}
          </div>
          <div>
            <span className="lbl">กำหนดเอง</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {['Ux', 'Uy', 'Uz', 'Rx', 'Ry', 'Rz'].map((d, i) => <Toggle key={d} label={d} checked={fix[i]} onChange={(v) => setFix(fix.map((x, k) => (k === i ? v : x)) as Fix6)} />)}
            </div>
          </div>
          <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>โครง 3 มิติที่ทุกฐานเป็นลูกกลิ้งจะไม่มีอะไรต้านแรงด้านข้าง โปรแกรมจะแจ้งว่าโครงสร้างไม่เสถียร ฐานรากออกแบบจากแรงปฏิกิริยาตามจุดรองรับที่ตั้ง</p>
          {onSprings && <button type="button" className="btn" onClick={onSprings}>กำหนดสปริงจุดต่อ</button>}
        </Shell>
      );
    case 'jointSpring': {
      const stiffness = springInputs.map(Number) as DOF6;
      return (
        <Shell title="สปริงจุดต่อ (Joint Springs)" sub={`${selected.length} จุด · ${targetNote ?? ''}`} onClose={onClose}
          onOk={() => onApply({ op: 'jointSpring', nodes: selected, stiffness })}
          okDisabled={!selected.length || springInputs.some((value) => value === '') || stiffness.some((k) => !Number.isFinite(k) || k < 0)} okLabel="ใช้ค่าสปริง">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            {['UX', 'UY', 'UZ', 'RX', 'RY', 'RZ'].map((dof, index) => <label className="field" key={dof}>
              {dof} <span className="dim">{index < 3 ? 'kN/m' : 'kN·m/rad'}</span>
              <input type="number" className="input num" value={springInputs[index]} min={0} step="any" required
                onChange={(event) => setSpringInputs(springInputs.map((value, i) => i === index ? event.target.value : value))} />
            </label>)}
          </div>
          <p className="dim" style={{ margin: 0 }}>ใช้แกนอาคารและค่าความแข็งเชิงเส้นทั้งสองทิศทาง ค่ามากกว่า 0 จะแทนการยึดแน่นในทิศนั้น ใส่ 0 เพื่อลบสปริงเดิม</p>
        </Shell>
      );
    }
    case 'group':
      return (
        <Shell title="บันทึกเป็นกลุ่ม" sub={count} onClose={onClose} onOk={() => onApply({ op: 'group', name: name.trim(), members: selected })} okDisabled={!name.trim()} okLabel="บันทึกกลุ่ม">
          <div className="field"><label htmlFor="gname">ชื่อกลุ่ม</label><input id="gname" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น คานบันได, เสาลิฟต์" autoFocus /></div>
        </Shell>
      );
  }
}
