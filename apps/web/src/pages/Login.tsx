import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { analyze, defaultBuilding, generateBuilding } from '@udomstr/solver';
import { api, type Backend, type User } from '../api';
import { Wordmark } from '../components/Brand';
import Viewport from '../components/Viewport';
import type { Theme } from '../lib/theme';

export default function Login({ backend, onDone, theme }: { backend: Backend; onDone: (u: User) => void; theme: Theme }) {
  const [username, setUsername] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(false);
  const [name, setName] = useState('ผู้ดูแลระบบ');
  const [pw2, setPw2] = useState('');
  useEffect(() => {
    if (backend !== 'server') return;
    api.setupStatus().then((s) => { if (s.needed) { setSetup(true); setUsername('admin'); } });
  }, [backend]);
  const model = useMemo(() => generateBuilding({ ...defaultBuilding, storyHeights: [3.5, 3.5, 3.5, 3.5, 3.5, 3.5] }), []);
  const result = useMemo(() => analyze(model).combos.U3, [model]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!username.trim()) er.username = 'กรอกชื่อผู้ใช้';
    if (!pw) er.pw = 'กรอกรหัสผ่าน';
    setErr(er);
    if (setup) {
      if (pw.length < 10) er.pw = 'อย่างน้อย 10 ตัวอักษร';
      else if (pw !== pw2) er.pw2 = 'รหัสผ่านสองช่องไม่ตรงกัน';
    }
    if (Object.keys(er).length) return setErr(er);
    setBusy(true);
    try {
      onDone(setup ? await api.setup(username.trim().toLowerCase(), name, pw) : await api.login(username, pw));
    } catch (x) {
      setErr({ form: (x as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const guest = async () => {
    setBusy(true);
    try {
      onDone(await api.demoGuest());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ position: 'relative', minHeight: '100vh', display: 'flex', flexWrap: 'wrap', alignItems: 'stretch' }}>
      <div style={{ position: 'absolute', inset: 0, opacity: 0.9 }}>
        <Viewport model={model} result={result} display="M3" hero theme={theme} />
      </div>
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, color-mix(in srgb, var(--bg) 96%, transparent) 0%, color-mix(in srgb, var(--bg) 78%, transparent) 45%, color-mix(in srgb, var(--bg) 15%, transparent) 100%)', pointerEvents: 'none' }} />
      <section style={{ position: 'relative', flex: '1 1 520px', padding: 'clamp(28px,5vw,72px)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 40, pointerEvents: 'none' }}>
        <Wordmark />
        <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <h1 style={{ fontSize: 'clamp(32px,4vw,48px)', lineHeight: 1.12 }}>วิเคราะห์และออกแบบโครงสร้าง<br />บนเว็บ ตรวจสอบได้ทุกตัวเลข</h1>
          <p className="mute" style={{ fontSize: 17, margin: 0, maxWidth: 480 }}>ขึ้นโมเดลอาคารด้วยวิซาร์ด รันแบบ 3D หรือทีละชั้น ได้เหล็กเสริมคาน เสา พื้น ฐานราก และรายการคำนวณพร้อมพิมพ์</p>
        </div>
        <span className="dim" style={{ fontSize: 13 }}>ภาพพื้นหลังคือโมเดลจริง: อาคาร 6 ชั้น ไดอะแกรมโมเมนต์ภายใต้ 1.2D + 1.0L + 1.0WX คำนวณในเบราว์เซอร์นี้</span>
      </section>
      <section style={{ position: 'relative', flex: '1 1 420px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <form onSubmit={submit} noValidate className="glass fadein" style={{ width: '100%', maxWidth: 420, padding: 28, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 style={{ fontSize: 22 }}>{setup ? 'ตั้งค่าครั้งแรก: สร้างผู้ดูแลระบบ' : 'เข้าสู่ระบบ'}</h2>
          {setup && <p className="mute" style={{ margin: 0, fontSize: 14 }}>เว็บนี้ยังไม่มีบัญชีผู้ใช้ บัญชีที่สร้างตอนนี้จะเป็นผู้ดูแลระบบ ใช้เพิ่มผู้ใช้คนอื่นภายหลัง หน้านี้แสดงครั้งเดียว</p>}
          <div className="field">
            <label htmlFor="username">{setup ? 'ชื่อผู้ใช้ผู้ดูแลระบบ' : 'ชื่อผู้ใช้หรืออีเมล'}</label>
            <input id="username" className="input" value={username} onChange={(e) => { setUsername(e.target.value); setErr({ ...err, username: '' }); }} autoComplete="username" autoCapitalize="none" spellCheck={false} />
            {err.username && <span className="err">{err.username}</span>}
          </div>
          {setup && (
            <div className="field">
              <label htmlFor="fullname">ชื่อที่แสดง</label>
              <input id="fullname" className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label htmlFor="pw">{setup ? 'ตั้งรหัสผ่าน (อย่างน้อย 10 ตัว)' : 'รหัสผ่าน'}</label>
            <input id="pw" type="password" className="input" value={pw} onChange={(e) => { setPw(e.target.value); setErr({ ...err, pw: '' }); }} autoComplete={setup ? 'new-password' : 'current-password'} />
            {err.pw && <span className="err">{err.pw}</span>}
          </div>
          {setup && (
            <div className="field">
              <label htmlFor="pw2">ยืนยันรหัสผ่าน</label>
              <input id="pw2" type="password" className="input" value={pw2} onChange={(e) => { setPw2(e.target.value); setErr({ ...err, pw2: '' }); }} autoComplete="new-password" />
              {err.pw2 && <span className="err">{err.pw2}</span>}
            </div>
          )}
          {err.form && <span className="err">{err.form}</span>}
          <button className="btn btn-primary btn-lg" disabled={busy}>{setup ? 'สร้างผู้ดูแลระบบและเข้าใช้งาน' : 'เข้าสู่ระบบ'}</button>
          {backend === 'demo' && <button type="button" className="btn btn-lg" onClick={guest} disabled={busy}>ทดลองใช้ (โหมดสาธิต)</button>}
          <p className="dim" style={{ margin: 0, fontSize: 13, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
            {backend === 'demo'
              ? 'โหมดสาธิต: บัญชีและโปรเจกต์เก็บในเบราว์เซอร์นี้เท่านั้น ผู้ทดลองใช้เป็นผู้ดูแลระบบสาธิต จึงลองหน้าจัดการผู้ใช้ได้'
              : 'ยังไม่มีบัญชี? ผู้ดูแลระบบเป็นผู้เพิ่มผู้ใช้ให้ ติดต่อผู้ดูแลระบบของบริษัท'}
          </p>
        </form>
      </section>
    </div>
  );
}
