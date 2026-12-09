import { useMemo, useState } from 'react';
import { Trash2, Wand2 } from 'lucide-react';
import {
  autoGroups, benchmarks, relErr,
  type AnalysisResult, type BuildingParams, type DesignSummary, type Group, type LoadResult, type Model, type Op, type Status,
} from '@udomstr/solver';
import { fmt, ratioText } from '../lib/format';
import { quantities, storyDrift } from '../lib/results';
import { Glyph } from './Brand';
import { ListField, NumField, Seg, SelectField, STEEL_GRADES } from './Fields';
import { opText } from './opText';
import { LateralFields, LivePreset } from './LoadFields';
import { UNIT_SYS, type UnitSys } from '../lib/units';

type Set = <K extends keyof BuildingParams>(k: K, v: BuildingParams[K]) => void;
const grid2 = { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 } as const;
const H3 = ({ children }: { children: React.ReactNode }) => <h3 style={{ fontSize: 14, margin: '4px 0 2px' }}>{children}</h3>;
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);

export function ModelPanel({ params, set, model, ops, removeOp, focusZ, setFocusZ, openWizard }: {
  params: BuildingParams; set: Set; model: Model; ops: Op[]; removeOp: (i: number) => void; focusZ: number | null; setFocusZ: (z: number | null) => void; openWizard: () => void;
}) {
  const stories = model.meta?.stories ?? [];
  return (
    <>
      <button className="btn btn-primary" onClick={openWizard}><Wand2 size={16} />เปิดวิซาร์ดสร้างโมเดล</button>
      <div className="field"><label htmlFor="pname">ชื่อโปรเจกต์</label><input id="pname" className="input" value={params.name} onChange={(e) => set('name', e.target.value)} /></div>
      <ListField label="ช่วงกริด X" value={params.xSpans} onChange={(v) => set('xSpans', v)} hint={`${params.xSpans.length} ช่วง · ${fmt(sum(params.xSpans), 2)} m`} />
      <ListField label="ช่วงกริด Y" value={params.ySpans} onChange={(v) => set('ySpans', v)} hint={`${params.ySpans.length} ช่วง · ${fmt(sum(params.ySpans), 2)} m`} />
      <ListField label="ความสูงชั้น (ล่างขึ้นบน)" value={params.storyHeights} onChange={(v) => set('storyHeights', v)} hint={`${params.storyHeights.length} ชั้น · ${fmt(sum(params.storyHeights), 2)} m`} />
      <div style={grid2}>
        <NumField label="เสา b" unit="m" value={params.column.b} min={0.15} max={3} onChange={(v) => set('column', { ...params.column, b: v })} />
        <NumField label="เสา h" unit="m" value={params.column.h} min={0.15} max={3} onChange={(v) => set('column', { ...params.column, h: v })} />
        <NumField label="คาน b" unit="m" value={params.beam.b} min={0.1} max={3} onChange={(v) => set('beam', { ...params.beam, b: v })} />
        <NumField label="คาน h" unit="m" value={params.beam.h} min={0.2} max={3} onChange={(v) => set('beam', { ...params.beam, h: v })} />
      </div>
      <div className="field">
        <span className="lbl">Story · ดูเฉพาะชั้น</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button className={`chip ${focusZ === null ? 'acc' : ''}`} onClick={() => setFocusZ(null)}>ทั้งหมด</button>
          {stories.slice(1).map((s) => (
            <button key={s.name} className={`chip ${focusZ === s.z ? 'acc' : ''}`} onClick={() => setFocusZ(focusZ === s.z ? null : s.z)}>{s.name} <span className="num dim">+{fmt(s.z, 2)}</span></button>
          ))}
        </div>
      </div>
      <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>{model.nodes.length} node · {model.members.length} ชิ้นส่วน · {model.meta?.slabs?.length ?? 0} แผงพื้น · ฐานยึดแน่น</p>
      <div>
        <H3>ประวัติการแก้ไขโมเดล ({ops.length})</H3>
        {ops.length === 0 && <p className="dim" style={{ fontSize: 13, margin: 0 }}>ยังไม่มี · เลือกชิ้นส่วนแล้วใช้แถบ "แก้ไข" ด้านบน</p>}
        {ops.map((o, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 0', borderBottom: '1px solid var(--line)', fontSize: 13 }}>
            <span className="num dim">{i + 1}</span><span style={{ flex: 1 }}>{opText(o)}</span>
            <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => removeOp(i)} aria-label={`ลบรายการแก้ไขที่ ${i + 1}`}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
    </>
  );
}

export function LoadsPanel({ params, set, model, resId, setResId }: { params: BuildingParams; set: Set; model: Model; resId: string; setResId: (id: string) => void }) {
  return (
    <>
      <div style={grid2}>
        <NumField label="SDL" unit="kN/m²" value={params.sdl} min={0} max={50} onChange={(v) => set('sdl', v)} />
        <NumField label="LL พื้น" unit="kN/m²" value={params.ll} min={0} max={50} onChange={(v) => set('ll', v)} />
        <NumField label="LL หลังคา" unit="kN/m²" value={params.roofLl} min={0} max={50} onChange={(v) => set('roofLl', v)} />
        <NumField label="ผนังก่อ" unit="kN/m²" value={params.wall.load} min={0} max={10} onChange={(v) => set('wall', { ...params.wall, load: v })} />
      </div>
      <Seg<'perimeter' | 'all' | 'none'> label="ตำแหน่งผนัง" value={params.wall.where} onChange={(v) => set('wall', { ...params.wall, where: v })} options={[{ v: 'perimeter', l: 'รอบนอก' }, { v: 'all', l: 'ทุกคาน' }, { v: 'none', l: 'ไม่มี' }]} />
      <LivePreset p={params} set={set} />
      <LateralFields p={params} set={set} model={model} />
      <div>
        <H3>Load case</H3>
        {model.cases.map((c) => <button key={c.id} onClick={() => setResId(c.id)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 8, border: '1px solid', borderColor: resId === c.id ? 'color-mix(in srgb, var(--acc) 40%, transparent)' : 'transparent', background: resId === c.id ? 'var(--acc-soft)' : 'transparent', fontSize: 13.5, textAlign: 'left' }}><span className="num" style={{ color: 'var(--acc)' }}>{c.id}</span><span className="mute">{c.name}</span></button>)}
      </div>
      <div>
        <H3>Load combination</H3>
        {model.combos.map((c) => <button key={c.id} onClick={() => setResId(c.id)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 8, border: '1px solid', borderColor: resId === c.id ? 'color-mix(in srgb, var(--acc) 40%, transparent)' : 'transparent', background: resId === c.id ? 'var(--acc-soft)' : 'transparent', fontSize: 13.5, textAlign: 'left' }}><span className="num">{c.id}</span><span className="num mute">{c.name}</span></button>)}
      </div>
    </>
  );
}

export function MaterialsPanel({ params, set, model }: { params: BuildingParams; set: Set; model: Model }) {
  const q = useMemo(() => quantities(model), [model]);
  const V = sum(q.map((r) => r.V));
  const sw = model.meta?.seismicWeight ?? [];
  const [code, setCode] = useState<'aci' | 'eit'>('eit');
  return (
    <>
      <div style={grid2}>
        <NumField label="คอนกรีต f'c" unit="MPa" value={params.fc} min={15} max={80} onChange={(v) => set('fc', v)} />
        <div className="field"><span className="lbl">Ec</span><span className="num" style={{ height: 40, display: 'flex', alignItems: 'center' }}>{fmt(4700 * Math.sqrt(params.fc), 0)} MPa</span></div>
        <SelectField label="เหล็กยืน fy" value={params.fy} options={STEEL_GRADES} onChange={(v) => set('fy', v)} />
        <SelectField label="เหล็กปลอก fys" value={params.fys} options={STEEL_GRADES} onChange={(v) => set('fys', v)} />
      </div>
      <Seg<'aci' | 'eit'> label="มาตรฐานออกแบบคอนกรีต" value={code} onChange={setCode} options={[{ v: 'eit', l: 'วสท. วิธีกำลัง' }, { v: 'aci', l: 'ACI 318-19' }]} />
      <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>ทั้งสองใช้ φ, Whitney stress block และสูตรแรงเฉือนชุดเดียวกัน · เหล็กรูปพรรณ AISC 360-22 (ASD/LRFD) และสะพาน AASHTO (LFD/LRFD) อยู่ในโหมดโครงสร้างทั่วไปและโหมดสะพาน</p>
      <div>
        <H3>ปริมาณคอนกรีตและน้ำหนัก</H3>
        <table className="table">
          <thead><tr><th>ชนิด</th><th>หน้าตัด</th><th className="r">m³</th><th className="r">kN</th></tr></thead>
          <tbody>
            {q.map((r) => <tr key={r.kind + r.section}><td>{r.kind}</td><td>{r.section}</td><td className="r num">{fmt(r.V, 1)}</td><td className="r num">{fmt(r.V * 24, 0)}</td></tr>)}
            <tr><td colSpan={2}><strong>รวม</strong></td><td className="r num"><strong>{fmt(V, 1)}</strong></td><td className="r num"><strong>{fmt(V * 24, 0)}</strong></td></tr>
          </tbody>
        </table>
      </div>
      {sw.length > 1 && (
        <div>
          <H3>น้ำหนักสำหรับแผ่นดินไหว (DL + SDL)</H3>
          <table className="table"><tbody>
            {(model.meta?.stories ?? []).slice(1).map((s, i) => <tr key={s.name}><td>{s.name}</td><td className="r num">{fmt(sw[i + 1] ?? 0, 0)} kN</td></tr>).reverse()}
            <tr><td><strong>ΣW</strong></td><td className="r num"><strong>{fmt(sum(sw), 0)} kN</strong></td></tr>
          </tbody></table>
        </div>
      )}
    </>
  );
}

export function GroupsPanel({ model, selected, onSelect, onSaveGroup }: { model: Model; selected: string[]; onSelect: (ids: string[]) => void; onSaveGroup: () => void }) {
  const auto = useMemo(() => autoGroups(model), [model]);
  const user = model.groups ?? [];
  const row = (g: Group, tone: string) => {
    const active = g.members.length > 0 && g.members.length === selected.length && g.members.every((m) => selected.includes(m));
    return (
      <button key={tone + g.name} onClick={() => onSelect(g.members)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px', borderRadius: 8, border: '1px solid', borderColor: active ? 'color-mix(in srgb, var(--acc) 40%, transparent)' : 'transparent', background: active ? 'var(--acc-soft)' : 'transparent', textAlign: 'left', fontSize: 13.5 }}>
        <span style={{ width: 8, height: 8, borderRadius: 2, background: tone }} />
        <span style={{ flex: 1 }}>{g.name}</span>
        <span className="num dim">{g.members.length}</span>
      </button>
    );
  };
  return (
    <>
      <button className="btn" onClick={onSaveGroup} disabled={!selected.length}>บันทึกชิ้นส่วนที่เลือก ({selected.length}) เป็นกลุ่ม</button>
      <div><H3>กลุ่มของผู้ใช้</H3>{user.length ? user.map((g) => row(g, 'var(--acc)')) : <p className="dim" style={{ fontSize: 13, margin: 0 }}>ยังไม่มี</p>}</div>
      <div><H3>กลุ่มอัตโนมัติ (ตามชนิด ทิศ ชั้น หน้าตัด)</H3>{auto.map((g) => row(g, 'var(--dim)'))}</div>
      <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>คลิกกลุ่มเพื่อเลือกทุกชิ้นในกลุ่ม แล้วสั่งแก้ไขพร้อมกันได้</p>
    </>
  );
}

export function AnalysisPanel({ a, model, result, warnings, runDim, units = 'kN' }: { a: AnalysisResult; model: Model; result: LoadResult; warnings: string[]; runDim: '3D' | 'XY'; units?: UnitSys }) {
  const U = UNIT_SYS[units];
  const lat = ['EX', 'EY', 'WX', 'WY'].filter((k) => a.cases[k]);
  const [dc, setDc] = useState(lat[0] ?? '');
  return (
    <>
      <div style={grid2}>
        {[
          ['โหมดรัน', runDim === '3D' ? '3D เต็มอาคาร' : 'XY พื้นชั้นเดียว'],
          ['สมการ', String(a.stats.equations)],
          ['เวลา', `${fmt(a.stats.ms, 1)} ms`],
          ['Solver', 'Skyline LDLᵀ'],
        ].map(([k, v]) => <div key={k} style={{ padding: 10, borderRadius: 10, background: 'var(--bg2)', border: '1px solid var(--line)' }}><div className="dim" style={{ fontSize: 12 }}>{k}</div><div className="num" style={{ fontSize: 14 }}>{v}</div></div>)}
      </div>
      {[...warnings, ...a.stats.warnings].length > 0 && (
        <div style={{ padding: 10, borderRadius: 10, border: '1px solid color-mix(in srgb, var(--warn) 40%, transparent)', background: 'color-mix(in srgb, var(--warn) 7%, var(--panel-solid))', fontSize: 13 }}>
          {[...warnings, ...a.stats.warnings].map((w) => <div key={w}>{w}</div>)}
        </div>
      )}
      <div>
        <H3>ผลรวมแรงปฏิกิริยา · {result.id}</H3>
        <table className="table"><tbody>
          {['ΣFX', 'ΣFY', 'ΣFZ'].map((k, i) => <tr key={k}><td className="mute">{k}</td><td className="r num">{fmt(Object.values(result.reactions).reduce((s, r) => s + r[i], 0) * U.f, U.d)} {U.F}</td></tr>)}
        </tbody></table>
      </div>
      {runDim === '3D' && lat.length > 0 && (
        <div>
          <H3>Story drift</H3>
          <div className="seg" style={{ marginBottom: 6 }}>{lat.map((k) => <button key={k} aria-pressed={dc === k} onClick={() => setDc(k)}>{k}</button>)}</div>
          <table className="table">
            <thead><tr><th>ชั้น</th><th className="r">ΔX mm</th><th className="r">ΔY mm</th><th className="r">Δ/h</th></tr></thead>
            <tbody>{storyDrift(model, a.cases[dc]).map((r) => <tr key={r.name}><td>{r.name}</td><td className="r num">{fmt(r.dx * 1000, 2)}</td><td className="r num">{fmt(r.dy * 1000, 2)}</td><td className="r num">{r.ratio > 1e-6 ? `1/${Math.round(1 / r.ratio).toLocaleString()}` : '≈ 0'}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {a.cases.EX && model.meta?.stories && runDim === '3D' && <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>{model.diaphragms?.length ? `rigid diaphragm ${model.diaphragms.length} ชั้น` : 'ไม่มี diaphragm · drift เฉลี่ยทุก node ในชั้น'}</p>}
    </>
  );
}

type DTab = 'beam' | 'column' | 'slab' | 'footing' | 'marks';
const STC: Record<Status, string> = { ok: 'ok', warn: 'warn', fail: 'bad' };

export function DesignPanel({ ds, onPick, onReport }: { ds: DesignSummary; onPick: (ids: string[]) => void; onReport: () => void }) {
  const [t, setT] = useState<DTab>(ds.columns.length ? 'column' : 'beam');
  const all = [...ds.beams, ...ds.columns, ...ds.slabs, ...ds.footings];
  const n = (s: Status) => all.filter((x) => x.status === s).length;
  return (
    <>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <span className="chip ok"><span className="dot" />ผ่าน {n('ok')}</span>
        <span className="chip warn"><span className="dot" />ตรวจเพิ่ม {n('warn')}</span>
        <span className="chip bad"><span className="dot" />ไม่ผ่าน {n('fail')}</span>
        <span className="chip num">{fmt(ds.ms, 0)} ms</span>
      </div>
      <button className="btn btn-primary" onClick={onReport}>เปิดรายการคำนวณ (พิมพ์เป็น PDF ได้)</button>
      <div className="seg">
        {([['beam', `คาน ${ds.beams.length}`], ['column', `เสา ${ds.columns.length}`], ['slab', `พื้น ${ds.slabs.length}`], ['footing', `ฐานราก ${ds.footings.length}`], ['marks', `กลุ่ม ${ds.groups.length}`]] as [DTab, string][]).map(([k, l]) => <button key={k} aria-pressed={t === k} onClick={() => setT(k)}>{l}</button>)}
      </div>
      <div className="scroll">
        {t === 'beam' && (
          <table className="table nowrap">
            <thead><tr><th>คาน</th><th>บน</th><th>ล่าง</th><th>ปลอก</th><th className="r">R</th></tr></thead>
            <tbody>{[...ds.beams].sort((x, y) => y.ratio - x.ratio).map((d) => <tr key={d.id} className="click" onClick={() => onPick([d.id])}><td className="num" style={{ fontSize: 12 }}>{d.id}</td><td className="num" style={{ fontSize: 12 }}>{(d.barsTopI.As >= d.barsTopJ.As ? d.barsTopI : d.barsTopJ).label}</td><td className="num" style={{ fontSize: 12 }}>{d.barsBot.label}</td><td className="num" style={{ fontSize: 12 }}>{d.stirrup}@{d.s}</td><td className="r"><span className={`chip ${STC[d.status]}`}>{ratioText(d.ratio)}</span></td></tr>)}</tbody>
          </table>
        )}
        {t === 'column' && (ds.columns.length ? (
          <table className="table nowrap">
            <thead><tr><th>เสา</th><th>เหล็กยืน</th><th>ปลอก</th><th className="r">Pu</th><th className="r">R</th></tr></thead>
            <tbody>{[...ds.columns].sort((x, y) => y.ratio - x.ratio).map((c) => <tr key={c.id} className="click" onClick={() => onPick([c.id])}><td className="num" style={{ fontSize: 12 }}>{c.id}</td><td className="num" style={{ fontSize: 12 }}>{c.bars.label}</td><td className="num" style={{ fontSize: 12 }}>{c.tie}@{c.s}</td><td className="r num" style={{ fontSize: 12 }}>{fmt(c.Pu, 0)}</td><td className="r"><span className={`chip ${STC[c.status]}`}>{ratioText(c.ratio)}</span></td></tr>)}</tbody>
          </table>
        ) : <p className="dim" style={{ fontSize: 13 }}>โหมด XY ไม่มีเสาในโมเดล รัน 3D เพื่อออกแบบเสาและฐานราก</p>)}
        {t === 'slab' && (
          <table className="table nowrap">
            <thead><tr><th>แผง</th><th>t cm</th><th>ทางสั้น</th><th>ทางยาว</th><th></th></tr></thead>
            <tbody>{ds.slabs.map((s) => <tr key={s.id} title={s.notes.join('\n')}><td className="num" style={{ fontSize: 12 }}>{s.id}</td><td className="num" style={{ fontSize: 12 }}>{fmt(s.t * 100, 0)}</td><td className="num" style={{ fontSize: 12 }}>{s.short.bars}</td><td className="num" style={{ fontSize: 12 }}>{s.long.bars}</td><td><span className={`chip ${STC[s.status]}`}><span className="dot" /></span></td></tr>)}</tbody>
          </table>
        )}
        {t === 'marks' && (ds.groups.length ? (
          <table className="table nowrap">
            <thead><tr><th>mark</th><th className="r">ชิ้น</th><th>เหล็กเสริม</th><th>ปลอก</th><th className="r">R</th></tr></thead>
            <tbody>{ds.groups.map((g) => {
              const d = g.beam ?? g.column!;
              const bars = g.beam ? `${g.beam.barsTopI.label} / ${g.beam.barsBot.label}` : g.column!.bars.label;
              const st = g.beam ? `${g.beam.stirrup}@${g.beam.s}` : `${g.column!.tie}@${g.column!.s}`;
              return <tr key={g.name} className="click" onClick={() => onPick(g.members)}><td><strong>{g.name}</strong> <span className="dim" style={{ fontSize: 12 }}>{d.b}×{d.h}</span></td><td className="r num">{g.members.length}</td><td className="num" style={{ fontSize: 12 }}>{bars}</td><td className="num" style={{ fontSize: 12 }}>{st}</td><td className="r"><span className={`chip ${STC[d.status]}`}>{ratioText(d.ratio)}</span></td></tr>;
            })}</tbody>
          </table>
        ) : <p className="dim" style={{ fontSize: 13 }}>ยังไม่มีกลุ่มออกแบบ · เลือกชิ้นส่วนแล้วใช้ Assign › กลุ่มออกแบบ (mark) เพื่อให้ได้ตารางเหล็กแบบ B1, C1</p>)}
        {t === 'footing' && (ds.footings.length ? (
          <table className="table nowrap">
            <thead><tr><th>ฐาน</th><th className="r">B m</th><th className="r">h m</th><th>เหล็ก</th><th></th></tr></thead>
            <tbody>{ds.footings.map((f) => <tr key={f.node}><td className="num" style={{ fontSize: 12 }}>{f.node}</td><td className="r num" style={{ fontSize: 12 }}>{fmt(f.B, 2)}</td><td className="r num" style={{ fontSize: 12 }}>{fmt(f.h, 2)}</td><td className="num" style={{ fontSize: 12 }}>{f.bars.replace(' ทั้งสองทาง', '')}</td><td><span className={`chip ${STC[f.status]}`}><span className="dot" /></span></td></tr>)}</tbody>
          </table>
        ) : <p className="dim" style={{ fontSize: 13 }}>ไม่มีฐานรากในโหมดนี้</p>)}
      </div>
      <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>R = อัตราส่วนความต้องการต่อกำลัง · คลิกแถวเพื่อดูหน้าตัดเหล็กเสริม · เลือก "อัตราส่วนออกแบบ" ที่แถบล่างเพื่อระบายสีทั้งโมเดล</p>
    </>
  );
}

export function BenchPanel() {
  return (
    <>
      <p className="mute" style={{ fontSize: 13.5, margin: 0 }}>รัน solver ใหม่ทุกครั้งที่เปิดแผงนี้ เทียบกับผลเฉลยทฤษฎี · เกณฑ์ผ่าน: ต่างไม่เกิน 0.01%</p>
      {benchmarks.map((b) => {
        const items = b.run();
        const ok = items.every((i) => relErr(i.computed, i.expected) < 1e-4);
        return (
          <div key={b.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg2)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
              <span style={{ fontWeight: 600, fontSize: 14 }}>{b.title}</span>
              <span className={`chip ${ok ? 'ok' : 'bad'}`}><span className="dot" />{ok ? 'ผ่าน' : 'ไม่ผ่าน'}</span>
            </div>
            <span className="dim" style={{ fontSize: 12.5 }}>{b.detail} · {b.reference}</span>
            <table className="table">
              <thead><tr><th>รายการ</th><th className="r">ทฤษฎี</th><th className="r">โปรแกรม</th><th className="r">ต่าง</th></tr></thead>
              <tbody>{items.map((i) => <tr key={i.label}><td>{i.label}</td><td className="r num">{fmt(i.expected, 3)}</td><td className="r num">{fmt(i.computed, 3)}</td><td className="r num">{fmt(relErr(i.computed, i.expected) * 100, 4)}%</td></tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

const MODULES: [string, string, string, string][] = [
  ['section', 'RC Section', 'P-M ของเสา, เหล็กเสริมคาน', 'ใช้ได้ในแผงออกแบบ'],
  ['stair', 'Stair', 'ถ่ายแรงบันไดลงคาน', 'ใช้ได้ในแถบแก้ไข'],
  ['pile', 'Pile Group', 'แรงต่อต้น, เข็มเยื้องศูนย์', 'P2'],
  ['detail', 'Concrete Detail', 'Strut-and-Tie: pile cap, คานลึก', 'P3'],
  ['wind', 'Wind CFD', 'นำเข้าแรงดันลมจากการจำลอง', 'P3'],
  ['connection', 'Steel Connection', 'จุดต่อเหล็กด้วย FEM', 'P4'],
  ['prestress', 'Prestress', 'PT slab, คานอัดแรง', 'P4'],
];

export function ModulesPanel() {
  return (
    <>
      <p className="mute" style={{ fontSize: 13.5, margin: 0 }}>รับแรงจากโมเดลไปตรวจรายละเอียดเฉพาะจุด</p>
      {MODULES.map(([id, n, d, ph]) => (
        <div key={id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 10, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg2)' }}>
          <Glyph name={id} color="var(--design)" size={40} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}><span style={{ fontWeight: 600, fontSize: 14 }}>{n}</span><span className="dim" style={{ fontSize: 12.5 }}>{d}</span></div>
          <span className={`chip ${ph.startsWith('P') ? '' : 'ok'}`}>{ph}</span>
        </div>
      ))}
    </>
  );
}
