import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Plus, ShieldCheck, UserX, UserCheck } from 'lucide-react';
import { api, type Backend, type ManagedUser, type Role, type User } from '../api';
import { Wordmark } from '../components/Brand';

const ROLE_TH: Record<Role, string> = { owner: 'เจ้าของโปรเจกต์', engineer: 'วิศวกรออกแบบ', reviewer: 'ผู้ตรวจ (อ่านอย่างเดียว)' };

function PasswordForm({ onSubmit, label, needCurrent }: { onSubmit: (cur: string, next: string) => Promise<void>; label: string; needCurrent: boolean }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (next.length < 8) return setMsg({ ok: false, t: 'รหัสผ่านใหม่อย่างน้อย 8 ตัวอักษร' });
    if (next !== again) return setMsg({ ok: false, t: 'รหัสผ่านใหม่สองช่องไม่ตรงกัน' });
    try {
      await onSubmit(cur, next);
      setMsg({ ok: true, t: 'เปลี่ยนรหัสผ่านแล้ว' });
      setCur(''); setNext(''); setAgain('');
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };
  return (
    <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: needCurrent ? 'repeat(3, minmax(0,1fr)) auto' : 'repeat(2, minmax(0,1fr)) auto', gap: 10, alignItems: 'end' }}>
      {needCurrent && <div className="field"><label htmlFor="pw-cur">รหัสผ่านปัจจุบัน</label><input id="pw-cur" type="password" className="input" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" /></div>}
      <div className="field"><label htmlFor={`pw-new-${label}`}>รหัสผ่านใหม่</label><input id={`pw-new-${label}`} type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></div>
      <div className="field"><label htmlFor={`pw-again-${label}`}>ยืนยันรหัสผ่านใหม่</label><input id={`pw-again-${label}`} type="password" className="input" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></div>
      <button className="btn btn-primary"><KeyRound size={16} />{label}</button>
      {msg && <span className={msg.ok ? '' : 'err'} style={{ gridColumn: '1 / -1', color: msg.ok ? 'var(--ok)' : undefined, fontSize: 13 }}>{msg.t}</span>}
    </form>
  );
}

export default function Account({ user, backend, onBack }: { user: User; backend: Backend; onBack: () => void }) {
  const [users, setUsers] = useState<ManagedUser[] | null>(null);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ username: '', name: '', email: '', password: '', role: 'engineer' as Role, isAdmin: false });
  const [resetFor, setResetFor] = useState<ManagedUser | null>(null);
  const load = () => api.listUsers().then(setUsers).catch((e) => setErr(e.message));
  useEffect(() => { if (user.isAdmin) load(); }, [user.isAdmin]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await api.createUser(form);
      setForm({ username: '', name: '', email: '', password: '', role: 'engineer', isAdmin: false });
      load();
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  const patch = async (u: ManagedUser, p: Parameters<typeof api.updateUser>[1]) => {
    setErr('');
    try {
      await api.updateUser(u.id, p);
      load();
    } catch (x) {
      setErr((x as Error).message);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 32px', background: 'var(--panel)', borderBottom: '1px solid var(--line)' }}>
        <button className="btn" onClick={onBack}><ArrowLeft size={16} />กลับ</button>
        <Wordmark small />
        <span style={{ flex: 1 }} />
        <span className="mute">{user.name} · {user.username}{user.isAdmin && ' · ผู้ดูแลระบบ'}</span>
      </header>
      <main style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 32px 60px', display: 'flex', flexDirection: 'column', gap: 22 }}>
        <section className="glass" style={{ padding: 22, boxShadow: 'none', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={{ fontSize: 20 }}>บัญชีของฉัน</h2>
          <PasswordForm label="เปลี่ยนรหัสผ่าน" needCurrent onSubmit={(c, n) => api.changePassword(c, n)} />
        </section>

        {user.isAdmin && (
          <section className="glass" style={{ padding: 22, boxShadow: 'none', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <ShieldCheck size={22} color="var(--acc)" />
              <h2 style={{ fontSize: 20 }}>จัดการผู้ใช้</h2>
              <span className="chip">{users?.length ?? 0} บัญชี</span>
              {backend === 'demo' && <span className="chip warn">โหมดสาธิต: เก็บในเบราว์เซอร์นี้</span>}
            </div>
            <p className="dim" style={{ margin: 0, fontSize: 13.5 }}>ปิดการสมัครเอง ผู้ใช้ทุกคนอยู่ในทีมเดียวกันและเห็นโปรเจกต์ของทีม สิทธิ์ "ผู้ตรวจ" เปิดดูได้แต่แก้ไขไม่ได้</p>

            <form onSubmit={add} style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr 1.3fr 1fr 1fr auto auto', gap: 10, alignItems: 'end', padding: 14, borderRadius: 12, background: 'var(--bg2)', border: '1px solid var(--line)' }}>
              <div className="field"><label htmlFor="nu-user">ชื่อผู้ใช้</label><input id="nu-user" className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoCapitalize="none" spellCheck={false} placeholder="somchai" /></div>
              <div className="field"><label htmlFor="nu-name">ชื่อ-นามสกุล</label><input id="nu-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="nu-mail">อีเมล (ไม่บังคับ)</label><input id="nu-mail" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="field"><label htmlFor="nu-pw">รหัสผ่านเริ่มต้น</label><input id="nu-pw" type="password" className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" /></div>
              <div className="field"><label htmlFor="nu-role">สิทธิ์</label><select id="nu-role" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{(Object.keys(ROLE_TH) as Role[]).map((r) => <option key={r} value={r}>{ROLE_TH[r]}</option>)}</select></div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, height: 40, whiteSpace: 'nowrap' }}><input type="checkbox" checked={form.isAdmin} onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} style={{ width: 18, height: 18, accentColor: 'var(--acc)' }} />ผู้ดูแล</label>
              <button className="btn btn-primary"><Plus size={16} />เพิ่มผู้ใช้</button>
            </form>
            {err && <span className="err">{err}</span>}

            <table className="table">
              <thead><tr><th>ชื่อผู้ใช้</th><th>ชื่อ</th><th>สิทธิ์</th><th>ผู้ดูแล</th><th>สถานะ</th><th>เข้าใช้ล่าสุด</th><th className="r">จัดการ</th></tr></thead>
              <tbody>
                {users?.map((u) => (
                  <tr key={u.id} style={{ opacity: u.disabled ? 0.55 : 1 }}>
                    <td className="num">{u.username}</td>
                    <td>{u.name}{u.email && <div className="dim" style={{ fontSize: 12 }}>{u.email}</div>}</td>
                    <td><select className="input" aria-label={`สิทธิ์ของ ${u.username}`} value={u.role} onChange={(e) => patch(u, { role: e.target.value as Role })} style={{ height: 34, fontSize: 13 }}>{(Object.keys(ROLE_TH) as Role[]).map((r) => <option key={r} value={r}>{ROLE_TH[r]}</option>)}</select></td>
                    <td><input type="checkbox" aria-label={`${u.username} เป็นผู้ดูแลระบบ`} checked={u.isAdmin} disabled={u.id === user.id} onChange={(e) => patch(u, { isAdmin: e.target.checked })} style={{ width: 18, height: 18, accentColor: 'var(--acc)' }} /></td>
                    <td>{u.disabled ? <span className="chip bad">ปิดใช้งาน</span> : <span className="chip ok">ใช้งาน</span>}</td>
                    <td className="dim num" style={{ fontSize: 12 }}>{u.lastLogin ? new Date(u.lastLogin).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '–'}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn" style={{ height: 34 }} onClick={() => setResetFor(u)}><KeyRound size={14} />ตั้งรหัสใหม่</button>{' '}
                      {u.id !== user.id && (u.disabled
                        ? <button className="btn" style={{ height: 34 }} onClick={() => patch(u, { disabled: false })}><UserCheck size={14} />เปิดใช้</button>
                        : <button className="btn" style={{ height: 34 }} onClick={() => patch(u, { disabled: true })}><UserX size={14} />ปิดใช้</button>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {resetFor && (
              <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--line2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>ตั้งรหัสผ่านใหม่ให้ {resetFor.username}</strong><button className="btn" style={{ height: 32 }} onClick={() => setResetFor(null)}>ปิด</button></div>
                <PasswordForm label="บันทึกรหัสใหม่" needCurrent={false} onSubmit={async (_c, n) => { await api.updateUser(resetFor.id, { password: n }); setResetFor(null); }} />
                <span className="dim" style={{ fontSize: 12.5 }}>ผู้ใช้คนนั้นจะถูกออกจากระบบทุกเครื่อง และต้องเข้าด้วยรหัสใหม่</span>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
