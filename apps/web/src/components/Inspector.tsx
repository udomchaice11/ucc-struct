import { useMemo } from 'react';
import { X } from 'lucide-react';
import { memberAxes, memberEnds, memberExtreme, memberHandCheck, memberStations, type DesignSummary, type ForceKey, type LoadResult, type Model } from '@udomstr/solver';
import { memberStory } from '../lib/modelReview';
import { supportName } from './opText';
import { FORCE_LABEL, fmt, ratioText } from '../lib/format';
import { UNIT_SYS, unitOf, type UnitSys } from '../lib/units';
import { BeamElevation, BeamGoverningTable, BeamSection, ColumnSection, PMChart } from './RebarViews';

function Spark({ values, color, label, unit }: { values: number[]; color: string; label: string; unit: string }) {
  const w = 240, h = 52;
  const mx = Math.max(...values.map(Math.abs), 1e-9);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h / 2 - (v / mx) * (h / 2 - 4)}`);
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}><span className="mute">{label}</span><span className="num dim">max {fmt(mx, 1)} {unit}</span></div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: h }} aria-hidden="true">
        <line x1="0" x2={w} y1={h / 2} y2={h / 2} stroke="var(--line2)" />
        <path d={`M0,${h / 2} L${pts.join(' L')} L${w},${h / 2} Z`} fill={color} opacity=".16" />
        <path d={`M${pts.join(' L')}`} fill="none" stroke={color} strokeWidth="1.6" />
      </svg>
    </div>
  );
}

const STATUS_CHIP = { ok: ['ok', 'ผ่าน'], warn: ['warn', 'ตรวจเพิ่ม'], fail: ['bad', 'ไม่ผ่าน'] } as const;

const box = { display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg2)' } as const;

export default function Inspector({ model, analysisModel = model, onRename, onLoads, result, design, selected, onSelect, units = 'kN', selectedNodes = [], onSelectNodes, onDesign }: {
  model: Model; analysisModel?: Model; onRename?: (id: string) => void; onLoads?: (id: string) => void; result: LoadResult | null; design: DesignSummary | null; selected: string[]; onSelect: (ids: string[]) => void; units?: UnitSys;
  selectedNodes?: string[]; onSelectNodes?: (ids: string[]) => void;
  /** Runs the design (shown when design results are not available yet) */
  onDesign?: () => void;
}) {
  const U = UNIT_SYS[units];
  const hand = useMemo(() => {
    const id = selected.length === 1 ? selected[0] : null;
    if (!id || !result) return null;
    try { return result.end[id] ? memberHandCheck(analysisModel, result, id) : null; } catch { return null; }
  }, [analysisModel, result, selected]);
  const critical = useMemo(() => {
    if (design) {
      return [...design.beams.map((b) => ({ id: b.id, kind: 'คาน', r: b.ratio, status: b.status })), ...design.columns.map((c) => ({ id: c.id, kind: 'เสา', r: c.ratio, status: c.status }))]
        .sort((x, y) => y.r - x.r).slice(0, 7);
    }
    return [];
  }, [design]);

  if (selectedNodes.length && !selected.length) {
    const nodes = model.nodes.filter((n) => selectedNodes.includes(n.id));
    const idx = new Map(analysisModel.nodes.map((n, i) => [n.id, i]));
    return (
      <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: 16 }}>{nodes.length === 1 ? <span className="num" style={{ fontFamily: 'var(--mono)' }}>Joint {nodes[0].id}</span> : `เลือก ${nodes.length} จุดต่อ`}</h2>
          <button className="icon-btn" onClick={() => onSelectNodes?.([])} aria-label="ยกเลิกการเลือก"><X size={16} /></button>
        </div>
        <p className="dim" style={{ margin: 0, fontSize: 13 }}>ตั้งจุดรองรับหรือสปริงได้ที่ Assign</p>
        {nodes.slice(0, 6).map((n) => {
          const sp = model.supports.find((s) => s.node === n.id);
          const r = result?.reactions[n.id];
          const k = idx.get(n.id);
          const d = k !== undefined && result ? Array.from(result.disp.slice(k * 6, k * 6 + 3)) : null;
          return (
            <div key={n.id} style={box}>
              <strong className="num" style={{ fontSize: 13 }}>{n.id}</strong>
              <table className="table"><tbody>
                <tr><td className="mute">X, Y, Z</td><td className="r num">{fmt(n.x, 3)}, {fmt(n.y, 3)}, {fmt(n.z, 3)} m</td></tr>
                <tr><td className="mute">จุดรองรับ</td><td className="r">{sp ? supportName(sp.fix) : '—'}</td></tr>
                {sp?.spring && <>
                  <tr><td className="mute">สปริง UX, UY, UZ</td><td className="r num">{sp.spring.slice(0, 3).map((k) => fmt(k, 2)).join(', ')} kN/m</td></tr>
                  <tr><td className="mute">สปริง RX, RY, RZ</td><td className="r num">{sp.spring.slice(3).map((k) => fmt(k, 2)).join(', ')} kN·m/rad</td></tr>
                </>}
                {d && <tr><td className="mute">Ux, Uy, Uz · {result?.id}</td><td className="r num">{d.map((v) => fmt(v * 1000, 2)).join(', ')} mm</td></tr>}
                {r && <tr><td className="mute">FX, FY, FZ</td><td className="r num">{r.slice(0, 3).map((v) => fmt(v * U.f, U.d)).join(', ')} {U.F}</td></tr>}
                {r && <tr><td className="mute">MX, MY, MZ</td><td className="r num">{r.slice(3).map((v) => fmt(v * U.f, U.d)).join(', ')} {U.M}</td></tr>}
              </tbody></table>
            </div>
          );
        })}
      </>
    );
  }
  if (selected.length > 1) {
    const mems = model.members.filter((m) => selected.includes(m.id));
    const nb = mems.filter((m) => m.kind !== 'column').length;
    return (
      <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: 16 }}>เลือก {selected.length} ชิ้นส่วน</h2>
          <button className="icon-btn" onClick={() => onSelect([])} aria-label="ยกเลิกการเลือก"><X size={16} /></button>
        </div>
        <p className="mute" style={{ margin: 0, fontSize: 13.5 }}>คาน {nb} · เสา {mems.length - nb}</p>
        <p className="dim" style={{ margin: 0, fontSize: 13 }}>ใช้แถบเครื่องมือ "แก้ไข" เพื่อแบ่ง ปลดแรง เปลี่ยนหน้าตัด ตั้งคานหงาย หรือบันทึกเป็นกลุ่ม</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{selected.slice(0, 30).map((id) => <button key={id} className="chip" onClick={() => onSelect([id])}>{id}</button>)}{selected.length > 30 && <span className="chip">+{selected.length - 30}</span>}</div>
      </>
    );
  }
  const mem = selected[0] ? model.members.find((m) => m.id === selected[0]) : null;
  if (!mem && !design) {
    const nb = model.members.filter((m) => m.kind !== 'column').length;
    return (
      <>
        <h2 style={{ fontSize: 16 }}>โมเดล</h2>
        <table className="table"><tbody>
          <tr><td className="mute">จุดต่อ</td><td className="r num">{model.nodes.length}</td></tr>
          <tr><td className="mute">คาน · เสา</td><td className="r num">{nb} · {model.members.length - nb}</td></tr>
          <tr><td className="mute">จุดรองรับ</td><td className="r num">{model.supports.length}</td></tr>
          <tr><td className="mute">พื้น</td><td className="r num">{model.meta?.slabs?.length ?? 0}</td></tr>
          <tr><td className="mute">Load case · combo</td><td className="r num">{model.cases.length} · {model.combos.length}</td></tr>
        </tbody></table>
        <p className="dim" style={{ fontSize: 13, margin: 0 }}>คลิกคานหรือเสาเพื่อดูคุณสมบัติและแรงภายใน · คลิกจุดต่อเพื่อดูแรงปฏิกิริยา · กด "ออกแบบ" เพื่อดูเหล็กเสริมและชิ้นส่วนวิกฤต</p>
        {onDesign && <button className="btn btn-primary" onClick={onDesign}>ออกแบบ (Start Design)</button>}
      </>
    );
  }
  if (!mem) {
    return (
      <>
        <h2 style={{ fontSize: 16 }}>ชิ้นส่วนวิกฤต</h2>
        <p className="dim" style={{ fontSize: 13, margin: 0 }}>เรียงตามอัตราส่วนการออกแบบ · คลิกชิ้นส่วนในโมเดลเพื่อดูแรงและเหล็กเสริม · กด Shift เพื่อเลือกหลายชิ้น</p>
        {critical.length === 0 && <p className="dim" style={{ margin: 0 }}>ยังไม่มีผลออกแบบ</p>}
        {critical.map((c) => (
          <button key={c.id} onClick={() => onSelect([c.id])} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--panel-solid)', textAlign: 'left' }}>
            <span style={{ display: 'flex', flexDirection: 'column' }}><span className="num" style={{ fontSize: 12.5 }}>{c.id}</span><span className="dim" style={{ fontSize: 12 }}>{c.kind}</span></span>
            <span className={`chip ${STATUS_CHIP[c.status][0]}`}><span className="num">{ratioText(c.r)}</span></span>
          </button>
        ))}
      </>
    );
  }
  const st = result?.end[mem.id] ? memberStations(analysisModel, result, mem.id, 21) : null;
  const sec = model.sections.find((s) => s.id === mem.section);
  const ni = model.nodes.find((n) => n.id === mem.i), nj = model.nodes.find((n) => n.id === mem.j);
  const axes = ni && nj && ni.id !== nj.id ? memberAxes(...memberEnds(ni, nj, mem.offset), mem.angle ?? 0) : null;
  const story = memberStory(model, mem);
  const mark = model.designGroups?.find((group) => group.members.includes(mem.id))?.name;
  const loads = model.memberLoads.filter((load) => load.member === mem.id);
  const keys: ForceKey[] = ['N', 'V2', 'V3', 'T', 'M2', 'M3'];
  const bd = design?.beams.find((b) => b.id === mem.id);
  const cd = design?.columns.find((c) => c.id === mem.id);
  const rel = mem.releases ? (['i', 'j'] as const).map((e) => { const r = mem.releases?.[e]; const s = r ? (['T', 'M2', 'M3'] as const).filter((k) => r[k]) : []; return s.length ? `${e}: ${s.join(', ')}` : ''; }).filter(Boolean).join(' · ') : '';
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <h2 className="num" style={{ fontSize: 15, fontFamily: 'var(--mono)' }}>{mem.name ?? mem.id}</h2>
          {mem.name && <span className="dim num">{mem.id} · </span>}
          <span className="mute" style={{ fontSize: 13 }}>{mem.kind === 'column' ? 'เสา' : mem.upturn ? 'คานหงาย' : mem.offset ? `คานลดระดับ ${fmt(-(mem.offset.i?.[2] ?? 0) * 100, 0)} cm` : 'คาน'} · {sec?.name ?? mem.section}{axes && <> · L = <span className="num">{fmt(axes.L, 2)}</span> m</>}{mark && <> · เบอร์ <strong>{mark}</strong></>}</span>
          {rel && <div style={{ fontSize: 12.5, color: 'var(--warn)' }}>ปลดแรง {rel}</div>}
        </div>
        <button className="icon-btn" onClick={() => onSelect([])} aria-label="ยกเลิกการเลือก"><X size={16} /></button>
      </div>

      <div className="review-actions">
        {onRename && <button className="btn" onClick={() => onRename(mem.id)}>ตั้งชื่อ</button>}
        {onLoads && mem.kind !== 'column' && <button className="btn" onClick={() => onLoads(mem.id)}>กำหนดโหลดคาน</button>}
      </div>
      <details key={mem.id} style={box} open>
        <summary>รูปทรงและคุณสมบัติ</summary>
        <table className="table"><tbody>
          <tr><td>รหัสถาวร</td><td className="r num">{mem.id}</td></tr>
          <tr><td>ชั้น</td><td className="r">{story?.name ?? 'นอกระดับชั้น'}</td></tr>
          <tr><td>จุดต่อ i / j</td><td className="r num">{mem.i} / {mem.j}</td></tr>
          <tr><td>หน้าตัด</td><td className="r">{sec?.name ?? mem.section}{sec?.shape && <> · {fmt(sec.shape.b * 100, 0)}×{fmt(sec.shape.h * 100, 0)} cm</>}</td></tr>
          <tr><td>วัสดุ</td><td className="r">{model.materials.find((x) => x.id === mem.material)?.name ?? mem.material}</td></tr>
          {[0, 1, 2].map((a) => axes && <tr key={a}><td>Local {a + 1} ใน XYZ</td><td className="r num">{Array.from(axes.R.slice(a * 3, a * 3 + 3), (v) => fmt(v, 3)).join(', ')}</td></tr>)}
          {mem.offset && <tr><td>เยื้อง i / j</td><td className="r num">{(mem.offset.i ?? [0, 0, 0]).map((v) => fmt(v, 2)).join(',')} / {(mem.offset.j ?? [0, 0, 0]).map((v) => fmt(v, 2)).join(',')} m</td></tr>}
          <tr><td>ปลดแรง i / j</td><td className="r">{rel || '—'}</td></tr>
          <tr><td>กลุ่ม</td><td className="r">{model.groups?.filter((g) => g.members.includes(mem.id)).map((g) => g.name).join(', ') || '—'}</td></tr>
        </tbody></table>
      </details>
      <details style={box}>
        <summary>โหลดที่กำหนดและถ่ายจากพื้น ({loads.length})</summary>
        <p className="dim">ทิศตาม Global / Local · น้ำหนักตัวเองตามตัวคูณของ Load Case</p>
        {loads.length > 0 && <table className="table"><thead><tr><th>Case / ที่มา</th><th>ทิศ / ช่วง</th><th>ต้น → ปลาย</th></tr></thead><tbody>
          {loads.map((l, index) => <tr key={index}><td>{l.case} · {l.src ?? (l.assignment === 'frame' ? 'กำหนดเอง' : 'โหลดบนชิ้นงาน')}</td>
            <td>{l.dir} · {fmt((l.a ?? 0) * 100, 0)}–{fmt((l.b ?? 1) * 100, 0)}%</td>
            <td>{fmt(l.w * U.f, U.d)} → {fmt((l.w2 ?? l.w) * U.f, U.d)} {l.dir === 'T' ? U.M : U.F}/m</td></tr>)}
        </tbody></table>}
      </details>
      {bd && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg2)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 14 }}>เหล็กเสริมคาน</strong>
            <span className={`chip ${STATUS_CHIP[bd.status][0]}`}>{STATUS_CHIP[bd.status][1]} · <span className="num">{ratioText(bd.ratio)}</span></span>
          </div>
          <div className="inspector-stations">
            {(['i', 'mid', 'j'] as const).map((at) => <div key={at}>{at === 'mid' ? 'กลางช่วง' : `ปลาย ${at}`}<BeamSection d={bd} at={at} size={130} /></div>)}
          </div>
          <BeamElevation d={bd} width={300} />
          <BeamGoverningTable d={bd} units={units} />
          {bd.notes.map((n) => <span key={n} style={{ fontSize: 12.5, color: 'var(--warn)' }}>{n}</span>)}
        </div>
      )}
      {cd && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--bg2)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 14 }}>เหล็กเสริมเสา</strong>
            <span className={`chip ${STATUS_CHIP[cd.status][0]}`}>{STATUS_CHIP[cd.status][1]} · <span className="num">{ratioText(cd.ratio)}</span></span>
          </div>
          <ColumnSection c={cd} size={150} />
          <PMChart c={cd} />
          {cd.critical && <span className="dim" style={{ fontSize: 12.5 }}>
            Pu {fmt(cd.critical.Pu, 0)} kN · Mu3 {fmt(cd.critical.M3, 1)} · Mu2 {fmt(cd.critical.M2, 1)} kN·m
            {' · '}{cd.critical.source?.combo ?? cd.governing}
            {cd.critical.source && ` · ${cd.critical.source.member} · x ${fmt(cd.critical.source.station, 2)} m`}
          </span>}
        </div>
      )}

      {st && result ? <>
      <Spark values={st.M3.map((v) => v * U.f)} color="#e8613c" label={`M3 · ${result.id}`} unit={U.M} />
      <Spark values={st.V2.map((v) => v * U.f)} color="#2f7fe0" label={`V2 · ${result.id}`} unit={U.F} />
      {mem.kind === 'column' && <Spark values={st.N.map((v) => v * U.f)} color="#6d4ae0" label={`N · ${result.id}`} unit={U.F} />}
      <table className="table">
        <thead><tr><th>{result.id}</th><th className="r">ต่ำสุด</th><th className="r">สูงสุด</th></tr></thead>
        <tbody>{keys.map((k) => { const e = memberExtreme(st, k); return <tr key={k}><td className="mute" title={FORCE_LABEL[k]}>{k} <span className="dim">{unitOf(units, k)}</span></td><td className="r num">{fmt(e.min * U.f, U.d)}</td><td className="r num">{fmt(e.max * U.f, U.d)}</td></tr>; })}</tbody>
      </table>
      <p className="dim" style={{ fontSize: 12.5, margin: 0 }}>เครื่องหมาย: N ดึงเป็นบวก · M3 ท้องคานรับแรงดึงเป็นบวก</p>
      </> : <p className="dim">ยังไม่มีผลวิเคราะห์ของสมาชิกนี้ในกรณีและระนาบที่เลือก</p>}
      {hand && result && (
        <details style={box}>
          <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>ตรวจด้วยมือ (Hand check) · {result.id}</summary>
          {hand.steps.map((t) => <span key={t} className="num" style={{ fontSize: 12.5 }}>{t}</span>)}
          <table className="table"><thead><tr><th>รายการ</th><th className="r">มือ</th><th className="r">FEM</th><th className="r">ผล</th></tr></thead>
            <tbody>{hand.rows.map((r) => <tr key={r.item} title={r.how}><td>{r.item}</td><td className="r num">{fmt(r.hand, 2)}</td><td className="r num">{fmt(r.fem, 2)}</td><td className="r"><span className={`chip ${r.ok ? 'ok' : 'warn'}`}>{r.ok ? 'สอดคล้อง' : 'ตรวจ'}</span></td></tr>)}</tbody>
          </table>
        </details>
      )}
    </>
  );
}
