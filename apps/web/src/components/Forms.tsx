import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { BuildingParams, Model } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { MAX_NODES } from '../lib/modelSize';
import FloatWin from './FloatWin';

interface Row { label: string; v: string }

function Table({ title, rows, setRows, value }: { title: string; rows: Row[]; setRows: (r: Row[]) => void; value: string }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <strong style={{ fontSize: 13.5 }}>{title}</strong>
        <button type="button" className="btn" style={{ height: 30 }} onClick={() => setRows(value === 'h' ? [{ label: '', v: '3.5' }, ...rows] : [...rows, { label: '', v: String(Math.max(0, ...rows.map((r) => Number(r.v) || 0)) + 6) }])}><Plus size={14} />{value === 'h' ? 'เพิ่มชั้นบนสุด' : 'เพิ่ม'}</button>
      </div>
      <table className="table grid-edit">
        <thead><tr><th>ชื่อ</th><th className="r">{value === 'h' ? 'สูง (m)' : 'พิกัด (m)'}</th><th /></tr></thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k}>
              <td><input className="input" aria-label={`${title} แถว ${k + 1} ชื่อ`} value={r.label} onChange={(e) => setRows(rows.map((x, q) => (q === k ? { ...x, label: e.target.value.replace(/[\s/~@-]/g, '') } : x)))} /></td>
              <td><input className="input num" aria-label={`${title} แถว ${k + 1} ค่า`} inputMode="decimal" value={r.v} onChange={(e) => setRows(rows.map((x, q) => (q === k ? { ...x, v: e.target.value } : x)))} /></td>
              <td><button type="button" className="icon-btn" style={{ width: 30, height: 30 }} aria-label="ลบแถว" disabled={rows.length <= (value === 'h' ? 1 : 2)} onClick={() => setRows(rows.filter((_, q) => q !== k))}><Trash2 size={14} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Define › Grid & Stories: free grid ordinates and names, story heights and names (like ETABS "Edit Stories and Grid Data"). */
export function GridStoryForm({ model, manual, onApply, onClose }: { model: Model; manual: boolean; onApply: (p: Partial<BuildingParams>) => void; onClose: () => void }) {
  const gx = model.meta?.gridX ?? [], gy = model.meta?.gridY ?? [], st = model.meta?.stories ?? [];
  const [xs, setXs] = useState<Row[]>(gx.length ? gx.map((g) => ({ label: g.label, v: String(g.x) })) : [{ label: 'A', v: '0' }, { label: 'B', v: '6' }]);
  const [ys, setYs] = useState<Row[]>(gy.length ? gy.map((g) => ({ label: g.label, v: String(g.y) })) : [{ label: '1', v: '0' }, { label: '2', v: '5' }]);
  const [hs, setHs] = useState<Row[]>(st.length > 1 ? st.slice(1).map((s, k) => ({ label: s.name, v: String(Math.round((s.z - st[k].z) * 1000) / 1000) })).reverse() : [{ label: '1F', v: '3.5' }]);
  const [base, setBase] = useState(st[0]?.name ?? 'Base');
  const [err, setErr] = useState('');
  const apply = () => {
    if (xs.length < 2 || ys.length < 2 || hs.length < 1) return setErr('กำหนดกริดอย่างน้อย 2 แนวต่อแกน และอย่างน้อย 1 ชั้น');
    if ([...xs, ...ys, ...hs].some((r) => !r.v.trim() || !Number.isFinite(Number(r.v)))) return setErr('กรุณากรอกพิกัดและความสูงเป็นตัวเลข');
    const numeric = (rows: Row[]) => rows.map((r) => ({ ...r, v: Number(r.v) }));
    const sx = numeric(xs).sort((a, b) => a.v - b.v), sy = numeric(ys).sort((a, b) => a.v - b.v);
    const spans = (r: ReturnType<typeof numeric>) => r.slice(1).map((x, k) => x.v - r[k].v);
    const xSp = spans(sx), ySp = spans(sy), up = numeric(hs).reverse();
    if (xSp.some((v) => v <= 0) || ySp.some((v) => v <= 0)) return setErr('พิกัดกริดซ้ำกัน ระยะระหว่างกริดต้องมากกว่า 0');
    if (up.some((r) => r.v <= 0)) return setErr('ความสูงชั้นต้องมากกว่า 0');
    if (!manual && sx.length * sy.length * (up.length + 1) > MAX_NODES) return setErr(`จำนวนจุดต่อจากกริดเกิน ${MAX_NODES.toLocaleString()} จุด`);
    onApply({ gridOrigin: { x: sx[0].v, y: sy[0].v }, xSpans: xSp, ySpans: ySp, storyHeights: up.map((r) => r.v), xLabels: sx.map((r) => r.label), yLabels: sy.map((r) => r.label), storyNames: [base, ...up.map((r) => r.label)] });
    onClose();
  };
  let z = 0;
  const elev = [...hs].reverse().map((r) => (z += Number(r.v)));
  return (
    <FloatWin title="Grid & Stories · กริดและชั้น" onClose={onClose} width={640} x={90} y={110}
      footer={<><button className="btn" onClick={onClose}>ยกเลิก</button><button className="btn btn-primary" onClick={apply}>ใช้กับโมเดล</button></>}>
      <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>กำหนดชื่อและพิกัดแต่ละกริดได้อิสระ ชั้นเรียงจากบนลงล่าง ชิ้นส่วนที่วาดมือยึดพิกัดเดิมเมื่อปรับกริด</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr', gap: 14 }}>
        <Table title="กริดแนว X" rows={xs} setRows={setXs} value="x" />
        <Table title="กริดแนว Y" rows={ys} setRows={setYs} value="y" />
        <div>
          <Table title="ชั้น (บนลงล่าง)" rows={hs} setRows={setHs} value="h" />
          <div className="field" style={{ marginTop: 6 }}><label htmlFor="basename">ชื่อชั้นฐาน (ระดับ 0.00)</label><input id="basename" className="input" value={base} onChange={(e) => setBase(e.target.value.replace(/[\s/~@-]/g, ''))} /></div>
          <p className="dim num" style={{ fontSize: 12, margin: '6px 0 0' }}>ระดับ: {[...elev].reverse().map((e) => fmt(e, 2)).join(' · ')} · 0.00</p>
        </div>
      </div>
      {err && <span className="err">{err}</span>}
    </FloatWin>
  );
}

/** Define › Frame Sections: every section with its members; change all members of a section at once. */
export function SectionsForm({ model, onResize, onSelect, onClose }: { model: Model; onResize: (members: string[], b: number, h: number) => void; onSelect: (ids: string[]) => void; onClose: () => void }) {
  const [edit, setEdit] = useState<Record<string, { b: string; h: string }>>({});
  return (
    <FloatWin title="Frame Sections · หน้าตัด" onClose={onClose} width={520} x={110} y={130}>
      <table className="table">
        <thead><tr><th>หน้าตัด</th><th className="r">b (m)</th><th className="r">h (m)</th><th className="r">ชิ้น</th><th /></tr></thead>
        <tbody>
          {model.sections.map((s) => {
            const ids = model.members.filter((m) => m.section === s.id).map((m) => m.id);
            const e = edit[s.id] ?? { b: String(s.shape?.b ?? ''), h: String(s.shape?.h ?? '') };
            return (
              <tr key={s.id}>
                <td><button className="chip" onClick={() => onSelect(ids)} title="เลือกทุกชิ้นที่ใช้หน้าตัดนี้">{s.name}</button></td>
                <td className="r"><input className="input num" style={{ width: 80, height: 32 }} aria-label={`${s.name} b`} value={e.b} onChange={(ev) => setEdit({ ...edit, [s.id]: { ...e, b: ev.target.value } })} disabled={!s.shape} /></td>
                <td className="r"><input className="input num" style={{ width: 80, height: 32 }} aria-label={`${s.name} h`} value={e.h} onChange={(ev) => setEdit({ ...edit, [s.id]: { ...e, h: ev.target.value } })} disabled={!s.shape} /></td>
                <td className="r num">{ids.length}</td>
                <td><button className="btn" style={{ height: 32 }} disabled={!ids.length || !edit[s.id]} onClick={() => { const b = parseFloat(e.b), h = parseFloat(e.h); if (b > 0 && h > 0) onResize(ids, b, h); }}>ใช้</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="dim" style={{ margin: 0, fontSize: 12.5 }}>หน้าตัดคอนกรีตสี่เหลี่ยม · หน้าตัดเหล็ก (AISC) จะมากับโหมดโครงสร้างทั่วไป</p>
    </FloatWin>
  );
}
