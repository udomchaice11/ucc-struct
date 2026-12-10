import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, FolderOpen, LogOut, Moon, Plus, Sun, UserCog } from 'lucide-react';
import { analyze, benchmarks, defaultBuilding, designAll, generateBuilding, relErr } from '@udomstr/solver';
import { api, type Backend, type ProjectSummary, type User } from '../api';
import { Glyph, Wordmark } from '../components/Brand';
import Viewport from '../components/Viewport';
import { RATIO_CSS } from '../lib/colormap';
import { fmt } from '../lib/format';
import type { Theme } from '../lib/theme';

const MODES = [
  { id: 'building', name: 'อาคาร', like: 'ทำงานแบบ ETABS', color: 'var(--building)', points: ['วิซาร์ดขึ้นโมเดล กริด ชั้น พื้น น้ำหนัก ลม แผ่นดินไหว', 'รัน 3D ทั้งอาคาร หรือ XY ทีละชั้น', 'ออกแบบเหล็กเสริม คาน เสา พื้น ฐานราก พร้อมรายการคำนวณ'], ready: true },
  { id: 'general', name: 'โครงสร้างทั่วไป', like: 'แบบ SAP2000 / midas Gen', color: 'var(--general)', points: ['วาง node และ element ได้อิสระ', 'หลังคา ทรัส โกดัง', 'เหล็ก AISC 360-22 ASD / LRFD'], ready: false },
  { id: 'bridge', name: 'สะพาน', like: 'แบบ CSiBridge / midas Civil', color: 'var(--bridge)', points: ['Moving load, lane, influence', 'I-Girder, U-Girder, อัดแรง', 'AASHTO LRFD และ LFD'], ready: false },
];

const FEATURES: [string, string][] = [
  ['หน้าต่างแบบ SAP2000', 'เมนูครบ เปิด/ปิดหน้าต่าง 3-D และแปลนแยกกัน · แปลนทุกชั้น · คลิกชิ้นส่วนหรือจุดต่อดูข้อมูล'],
  ['ผู้ช่วย AI (Gemini)', 'สั่งแก้โมเดลเป็นภาษาไทย · อ่านแบบ PDF หรือรูป แล้วขึ้นโมเดล'],
  ['ตรวจสอบด้วยมือ', 'สมดุลแรง · แรงในเสาจากพื้นที่รับน้ำหนัก · statics ของคาน เทียบ FEM'],
  ['พื้น · จุดรองรับ', 'วาดพื้นในช่องคาน ถ่ายน้ำหนักลงคาน 45° · Fixed / Pinned / Roller'],
  ['ฐานรากเสาเข็ม · ฐานรากแผ่', 'เข็ม 1–9 ต้น · Mat แบบฐานรากแข็ง · เฉือนทะลุ เหล็กเสริม'],
  ['Import / Export', 'SAP2000 · ETABS · SAFE · midas Gen/Civil · CSiBridge · IFC · DXF · SketchUp (DAE) · CSV'],
  ['กริดและชั้นอิสระ · วาดคาน/เสา', 'แก้พิกัดและชื่อกริดเอง วาดชิ้นส่วนเพิ่มบนแปลน'],
  ['คานลดระดับ · สีชิ้นส่วน · กลุ่มออกแบบ', 'rigid offset จริง · mark B1, C1 ใช้เหล็กชุดเดียว'],
  ['Extrude · Shrink', 'ดูหน้าตัดจริงเป็นก้อน 3 มิติ หรือหดชิ้นส่วนเพื่อแยกจุดต่อ'],
  ['กริด · Story · XYZ', 'ป้ายกริด ระดับชั้น และแกนอ้างอิงตลอดเวลา'],
  ['แบ่ง · รวม · Mesh คาน', 'แก้โมเดลด้วยคำสั่ง ย้อนกลับได้ทุกขั้น'],
  ['ปลดแรง M2 · M3 · T', 'ตัดโมเมนต์หรือแรงบิดที่ปลายคาน'],
  ['เสาบนคาน · คานหงาย · บันได', 'กรณีที่เจอบ่อยในงานอาคารไทย'],
  ['ลม · แผ่นดินไหว ตามมาตรฐานไทย', 'กฎกระทรวง 2566 · มยผ. 1311-50 · มยผ. 1301/1302-61 · ตาราง LL ตามประเภทอาคาร'],
  ['การแอ่นตัวแบบ Extrude · Stress · อัตราส่วน', 'ดูรูปการเสียรูปเป็นก้อนหน้าตัดจริง เห็นจุดวิกฤตทั้งอาคาร'],
  ['รายการคำนวณ', 'สมการแทนค่าจริง พิมพ์เป็น PDF ได้'],
];

export default function Home({ user, backend, onOpen, onLogout, onAccount, theme, setTheme }: { user: User; backend: Backend; onOpen: (id?: string) => void; onLogout: () => void; onAccount: () => void; theme: Theme; setTheme: (t: Theme) => void }) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const model = useMemo(() => generateBuilding(defaultBuilding), []);
  const live = useMemo(() => {
    const r = analyze(model);
    const ds = designAll(model, r);
    const ratios = new Map<string, number>();
    ds.beams.forEach((b) => ratios.set(b.id, b.ratio));
    ds.columns.forEach((c) => ratios.set(c.id, c.ratio));
    let pass = 0;
    for (const b of benchmarks) if (b.run().every((i) => relErr(i.computed, i.expected) < 1e-4)) pass++;
    return { r, ds, ratios, pass };
  }, [model]);

  useEffect(() => {
    api.listProjects().then(setProjects).catch(() => setProjects([]));
  }, []);

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      <header style={{ position: 'sticky', top: 0, zIndex: 10, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 20px', padding: '12px max(4vw,16px)', background: 'var(--panel)', backdropFilter: 'blur(14px)', borderBottom: '1px solid var(--line)' }}>
        <Wordmark />
        <span className={`chip ${backend === 'server' ? 'ok' : 'warn'}`}><span className="dot" />{backend === 'server' ? 'Cloudflare' : 'โหมดสาธิต'}</span>
        <span style={{ flex: 1 }} />
        <span className="mute" style={{ fontSize: 14 }}>{user.name} · {user.team}</span>
        <button className="btn" onClick={onAccount} style={{ height: 38 }}><UserCog size={16} />{user.isAdmin ? 'จัดการผู้ใช้' : 'บัญชีของฉัน'}</button>
        <button className="icon-btn" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} aria-label="สลับโหมดสว่าง/มืด" title="สลับโหมดสว่าง/มืด">{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
        <button className="icon-btn" onClick={onLogout} aria-label="ออกจากระบบ" title="ออกจากระบบ"><LogOut size={18} /></button>
      </header>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 460px), 1fr))', gap: 28, alignItems: 'center', padding: 'clamp(24px,4vw,56px) max(4vw,16px) 24px', maxWidth: 1320, margin: '0 auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <h1 style={{ fontSize: 'clamp(30px,3.6vw,44px)', lineHeight: 1.15 }}>สวัสดี {user.name}</h1>
          <p className="mute" style={{ fontSize: 'clamp(17px,1.6vw,21px)', margin: '-6px 0 0', maxWidth: 560 }}>ขึ้นโมเดลอาคารด้วยวิซาร์ด รันแบบ 3D หรือทีละชั้น แล้วได้เหล็กเสริมพร้อมรายการคำนวณ</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button className="btn btn-primary btn-lg" onClick={() => onOpen()}><Plus size={18} />สร้างโปรเจกต์อาคาร</button>
            {projects && projects[0] && <button className="btn btn-lg" onClick={() => onOpen(projects[0].id)}><FolderOpen size={18} />เปิดงานล่าสุด</button>}
            <button className="btn btn-lg" onClick={() => { location.hash = 'design'; }}>UCC Design · ออกแบบรายชิ้น</button>
            <button className="btn btn-lg" onClick={() => { location.hash = 'design-precast'; }}>ผนังรับน้ำหนักสำเร็จรูป</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10, marginTop: 8 }}>
            {[
              { v: `${fmt(live.r.stats.ms + live.ds.ms, 0)} ms`, l: `วิเคราะห์ ${model.combos.length} combo และออกแบบ ${live.ds.beams.length + live.ds.columns.length} ชิ้น` },
              { v: String(live.r.stats.equations), l: 'สมการ แก้ในเบราว์เซอร์' },
              { v: `${live.pass}/${benchmarks.length}`, l: 'benchmark ผ่านเกณฑ์ 0.01%' },
            ].map((s) => (
              <div key={s.l} className="glass" style={{ padding: '14px 16px', borderRadius: 12, boxShadow: 'none' }}>
                <div className="num" style={{ fontSize: 'clamp(17px,2.4vw,28px)', color: 'var(--acc)', fontWeight: 500, whiteSpace: 'nowrap' }}>{s.v}</div>
                <div className="dim" style={{ fontSize: 13 }}>{s.l}</div>
              </div>
            ))}
          </div>
          <p className="dim" style={{ fontSize: 13, margin: 0 }}>ตัวเลขด้านบนคำนวณจริงตอนเปิดหน้านี้ จากอาคารตัวอย่างทางขวา</p>
        </div>
        <div className="glass" style={{ position: 'relative', height: 'clamp(320px, 42vw, 480px)', overflow: 'hidden', borderRadius: 18 }}>
          <Viewport model={model} result={live.r.combos.U2} display="design" hero theme={theme} ratios={live.ratios} opts={{ extrude: false, shrink: false, grid: false, stories: false, axes: false, slabs: false }} />
          <div style={{ position: 'absolute', left: 14, top: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="chip acc">อัตราส่วนออกแบบ คาน + เสา</span>
            <span className="chip">{model.members.length} ชิ้นส่วน</span>
          </div>
          <div style={{ position: 'absolute', left: 14, right: 14, bottom: 12, display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
            <span className="dim num">0</span>
            <span style={{ flex: 1, height: 7, borderRadius: 6, background: RATIO_CSS }} />
            <span className="dim num">1.0</span>
          </div>
        </div>
      </section>

      <section style={{ padding: '12px max(4vw,16px)', maxWidth: 1320, margin: '0 auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: 10 }}>
          {FEATURES.map(([t, d]) => (
            <div key={t} style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid var(--line)', background: 'var(--panel-solid)' }}>
              <div style={{ fontWeight: 600, fontSize: 14.5 }}>{t}</div>
              <div className="dim" style={{ fontSize: 13 }}>{d}</div>
            </div>
          ))}
        </div>
      </section>

      <section style={{ padding: '24px max(4vw,16px)', maxWidth: 1320, margin: '0 auto' }}>
        <h2 style={{ fontSize: 22, marginBottom: 14 }}>โหมดวิเคราะห์</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: 14 }}>
          {MODES.map((m) => (
            <article key={m.id} className="glass" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12, borderRadius: 16, boxShadow: 'none', borderColor: m.ready ? 'color-mix(in srgb, var(--acc) 35%, transparent)' : undefined }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <Glyph name={m.id} color={m.color} size={60} />
                <span className={`chip ${m.ready ? 'ok' : ''}`}><span className="dot" />{m.ready ? 'พร้อมใช้' : 'กำลังพัฒนา'}</span>
              </div>
              <div>
                <h3 style={{ fontSize: 22 }}>{m.name}</h3>
                <span style={{ color: m.color, fontSize: 14 }}>{m.like}</span>
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--mute)', fontSize: 14 }}>
                {m.points.map((p) => <li key={p}>{p}</li>)}
              </ul>
              <button className={`btn ${m.ready ? 'btn-primary' : ''}`} disabled={!m.ready} onClick={() => onOpen()} style={{ marginTop: 'auto' }}>
                {m.ready ? <>เปิดโหมดอาคาร <ArrowRight size={16} /></> : 'เร็ว ๆ นี้'}
              </button>
            </article>
          ))}
        </div>
      </section>

      <section style={{ padding: '24px max(4vw,16px) 56px', maxWidth: 1320, margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 14 }}>
        <div className="glass" style={{ padding: 20, borderRadius: 16, boxShadow: 'none' }}>
          <h2 style={{ fontSize: 18, marginBottom: 10 }}>โปรเจกต์ของคุณ</h2>
          {projects === null && <p className="dim">กำลังโหลด…</p>}
          {projects && projects.length === 0 && <p className="dim" style={{ margin: 0 }}>ยังไม่มีโปรเจกต์ กด "สร้างโปรเจกต์อาคาร" แล้วบันทึกจากหน้าโมเดล</p>}
          {projects?.slice(0, 6).map((p) => (
            <button key={p.id} onClick={() => onOpen(p.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '10px 4px', background: 'none', border: 0, borderBottom: '1px solid var(--line)', textAlign: 'left' }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: 'var(--building)' }} />
              <span style={{ flex: 1 }}>{p.name}</span>
              <span className="dim num" style={{ fontSize: 12 }}>{new Date(p.updatedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </button>
          ))}
        </div>
        <div className="glass" style={{ padding: 20, borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 10, boxShadow: 'none' }}>
          <h2 style={{ fontSize: 18 }}>มาตรฐาน</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {[['ACI 318-19 / วสท. วิธีกำลัง', true], ['กฎกระทรวง พ.ศ. 2566', true], ['คัดกรองกฎกระทรวงแผ่นดินไหว พ.ศ. 2564', true], ['มยผ. 1311-50', true], ['มยผ. 1301/1302-61 · วิธีสถิต', true], ['AISC 360-22 LRFD / ASD', false], ['AASHTO LRFD 10th', false], ['AASHTO Standard (LFD)', false]].map(([c, on]) => <span key={c as string} className={`chip ${on ? 'ok' : ''}`}>{c}</span>)}
          </div>
          <p className="dim" style={{ fontSize: 13, margin: 0 }}>สีเขียวคือใช้ออกแบบได้แล้ว ที่เหลือทยอยเพิ่มตามแผน ค่าลมและ Cs ให้ผู้ออกแบบคำนวณตาม มยผ. แล้วใส่ในวิซาร์ด</p>
        </div>
      </section>
    </div>
  );
}
