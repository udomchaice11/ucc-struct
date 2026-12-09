import { useEffect, useState } from 'react';
import { api, detectBackend, type Backend, type User } from './api';
import Home from './pages/Home';
import Login from './pages/Login';
import Workspace from './pages/Workspace';
import Account from './pages/Account';
import DesignModule from './pages/DesignModule';
import { useTheme } from './lib/theme';

type Route = 'login' | 'home' | 'building' | 'account' | 'design' | 'design-precast';
const readHash = (): Route => {
  const h = location.hash.replace('#', '');
  return (['home', 'building', 'login', 'account', 'design', 'design-precast'] as const).includes(h as Route) ? (h as Route) : 'home';
};

export default function App() {
  const [backend, setBackend] = useState<Backend | null>(null);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [route, setRoute] = useState<Route>(readHash());
  const [projectId, setProjectId] = useState<string | undefined>();
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    (async () => {
      setBackend(await detectBackend());
      setUser(await api.me());
    })();
    const onHash = () => setRoute(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (r: Route) => {
    if (location.hash !== `#${r}`) location.hash = r;
    setRoute(r);
  };

  if (!backend || user === undefined) {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--mute)' }}>กำลังเชื่อมต่อ…</div>;
  }
  if (!user || route === 'login') {
    return <Login backend={backend} theme={theme} onDone={(u) => { setUser(u); go('home'); }} />;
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
      onOpen={(id) => { setProjectId(id); go('building'); }}
      onAccount={() => go('account')}
      onLogout={async () => { await api.logout(); setUser(null); go('login'); }}
    />
  );
}
