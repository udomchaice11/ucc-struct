import { useEffect, useState } from 'react';
import { api, detectBackend, type Backend, type User } from './api';
import Home from './pages/Home';
import Login from './pages/Login';
import Workspace from './pages/Workspace';
import Account from './pages/Account';
import DesignModule from './pages/DesignModule';
import { DEVELOPER_NAME, Wordmark } from './components/Brand';
import { useTheme } from './lib/theme';

type Route = 'login' | 'home' | 'building' | 'account' | 'design' | 'design-precast';
const readHash = (): { route: Route; projectId?: string } => {
  const value = location.hash.slice(1);
  const project = /^building\/([a-z0-9]{8,64})$/.exec(value);
  if (project) return { route: 'building', projectId: project[1] };
  const route = (['home', 'building', 'login', 'account', 'design', 'design-precast'] as const)
    .find((candidate) => candidate === value) ?? 'home';
  return { route };
};

export default function App() {
  const [backend, setBackend] = useState<Backend | null>(null);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [{ route, projectId }, setLocation] = useState(readHash);
  const [theme, setTheme] = useTheme();
  const [acceptedFor, setAcceptedFor] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setBackend(await detectBackend());
      setUser(await api.me());
    })();
    const onHash = () => setLocation(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (route: Route, projectId?: string) => {
    const path = projectId && route === 'building' ? `building/${projectId}` : route;
    if (location.hash !== `#${path}`) location.hash = path;
    setLocation({ route, projectId });
  };

  if (!backend || user === undefined) {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--mute)' }}>กำลังเชื่อมต่อ…</div>;
  }
  if (!user || route === 'login') {
    return <Login backend={backend} theme={theme} onDone={(u) => { setUser(u); go('home'); }} />;
  }
  const noticeKey = `ucc.disclaimer.v1.${user.id}`;
  const accepted = acceptedFor === user.id || (() => {
    try { return sessionStorage.getItem(noticeKey) === 'accepted'; } catch { return false; }
  })();
  if (!accepted) {
    const acknowledge = () => {
      try { sessionStorage.setItem(noticeKey, 'accepted'); } catch { /* Keep acceptance in memory for this visit. */ }
      setAcceptedFor(user.id);
    };
    return (
      <main className="notice-screen">
        <section className="notice-card" aria-labelledby="notice-title">
          <Wordmark />
          <h1 id="notice-title">คำชี้แจงก่อนใช้งาน</h1>
          <p>UCC STRUCT เป็นเครื่องมือช่วยสร้างโมเดล วิเคราะห์ และตรวจออกแบบเบื้องต้น ผลคำนวณขึ้นอยู่กับข้อมูลที่ป้อน สมมติฐาน และวิธีที่โปรแกรมรองรับ</p>
          <p>ก่อนใช้ผลกับงานจริง ให้วิศวกรผู้รับผิดชอบตรวจหน่วย วัสดุ จุดรองรับ โหลด ชุดรวมน้ำหนัก และข้อกำหนดที่ใช้ รวมถึงยืนยันผลด้วยวิธีที่เหมาะกับโครงการ ห้ามใช้ผลจากโปรแกรมเพียงอย่างเดียวเพื่ออนุมัติแบบหรือก่อสร้าง</p>
          <p className="mute">พัฒนาโดย {DEVELOPER_NAME}</p>
          <button type="button" className="btn btn-primary" onClick={acknowledge}>รับทราบและเข้าใช้งาน</button>
        </section>
      </main>
    );
  }
  if (route === 'account') return <Account user={user} backend={backend} onBack={() => go('home')} />;
  if (route === 'design' || route === 'design-precast') return <DesignModule key={route} start={route === 'design-precast' ? 'wall' : undefined} onBack={() => (history.length > 1 ? history.back() : go('home'))} />;
  if (route === 'building') {
    return <Workspace key={projectId ?? 'new'} user={user} backend={backend} projectId={projectId} onHome={() => go('home')} theme={theme} setTheme={setTheme} />;
  }
  return (
    <Home
      user={user}
      backend={backend}
      theme={theme}
      setTheme={setTheme}
      onOpen={(id) => go('building', id)}
      onAccount={() => go('account')}
      onLogout={async () => { await api.logout(); setUser(null); go('login'); }}
    />
  );
}
