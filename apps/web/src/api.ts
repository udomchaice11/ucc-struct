import type { EngineeringDraft } from './components/EngineeringChecks';
import type { BuildingParams, Model, Op } from '@udomstr/solver';

export type Role = 'owner' | 'engineer' | 'reviewer';
export interface User {
  id: string;
  name: string;
  username: string;
  email: string;
  team: string;
  role: Role;
  isAdmin: boolean;
}

/** A user as the administrator sees it. */
export interface ManagedUser {
  id: string;
  username: string;
  name: string;
  email: string;
  role: Role;
  isAdmin: boolean;
  disabled: boolean;
  createdAt?: string;
  lastLogin?: string | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  mode: 'building' | 'general' | 'bridge';
  updatedAt: string;
}

export interface Project extends ProjectSummary {
  params: BuildingParams & { engineeringChecks?: EngineeringDraft };
  /** Model edits (divide, merge, releases, …) applied on top of the generated model */
  ops: Op[];
  /** Model read from a SAP2000 / ETABS / midas / IFC / DXF / CSV file; replaces the wizard model */
  model?: Model | null;
}

/** 'server' when the Cloudflare Worker API answers, 'demo' when running as a static page. */
export type Backend = 'server' | 'demo';

const LS_USERS = 'ucc.demo.users';
const LS_SESSION = 'udomstr.demo.session';
const LS_PROJECTS = 'udomstr.demo.projects'; // keys kept from the earlier name so saved demo work survives the rename

const ls = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* storage unavailable */
    }
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* storage unavailable */
    }
  },
};

let backend: Backend | null = null;

export async function detectBackend(): Promise<Backend> {
  if (backend) return backend;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('api/health', { signal: ctl.signal, credentials: 'include' });
    clearTimeout(t);
    const j = r.ok ? await r.json() : null;
    backend = j && j.ok === true && (j.service === 'ucc-struct' || j.service === 'udomstr') ? 'server' : 'demo';
  } catch {
    backend = 'demo';
  }
  return backend;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`api/${path}`, {
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    ...init,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || `HTTP ${r.status}`);
  return j as T;
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

interface DemoUser extends ManagedUser { pw: string }
const toUser = (u: DemoUser): User => ({ id: u.id, name: u.name, username: u.username, email: u.email, team: 'UCC (สาธิต)', role: u.role, isAdmin: u.isAdmin });

export const api = {
  async me(): Promise<User | null> {
    if ((await detectBackend()) === 'server') {
      try {
        return (await call<{ user: User }>('me')).user;
      } catch {
        return null;
      }
    }
    const me = ls.get<User | null>(LS_SESSION, null);
    return me && me.username ? me : null;
  },

  /** Server only: whether the first administrator still has to be created, and whether the AI key is set. */
  async setupStatus(): Promise<{ needed: boolean; ai: boolean }> {
    if ((await detectBackend()) !== 'server') return { needed: false, ai: false };
    try {
      return await call<{ needed: boolean; ai: boolean }>('setup');
    } catch {
      return { needed: false, ai: false };
    }
  },

  async setup(username: string, name: string, password: string): Promise<User> {
    return (await call<{ user: User }>('setup', { method: 'POST', body: JSON.stringify({ username, name, password }) })).user;
  },

  async login(username: string, password: string): Promise<User> {
    if ((await detectBackend()) === 'server') {
      return (await call<{ user: User }>('auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })).user;
    }
    const users = ls.get<DemoUser[]>(LS_USERS, []);
    const key = username.trim().toLowerCase();
    const u = users.find((x) => x.username === key || (x.email && x.email.toLowerCase() === key));
    if (!u || u.disabled || u.pw !== password) throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    const user = toUser(u);
    ls.set(LS_SESSION, user);
    return user;
  },

  /** Demo mode only: a local administrator so the whole app, including user management, can be tried. */
  async demoGuest(): Promise<User> {
    const users = ls.get<DemoUser[]>(LS_USERS, []);
    let g = users.find((x) => x.username === 'guest');
    if (!g) {
      g = { id: uid(), username: 'guest', name: 'ผู้ทดลองใช้', email: '', role: 'owner', isAdmin: true, disabled: false, pw: crypto.getRandomValues(new Uint32Array(4)).join('-'), createdAt: new Date().toISOString() };
      users.push(g);
      ls.set(LS_USERS, users);
    }
    const user = toUser(g);
    ls.set(LS_SESSION, user);
    return user;
  },

  async changePassword(current: string, next: string): Promise<void> {
    if ((await detectBackend()) === 'server') {
      await call('me/password', { method: 'POST', body: JSON.stringify({ current, next }) });
      return;
    }
    const me = ls.get<User | null>(LS_SESSION, null);
    const users = ls.get<DemoUser[]>(LS_USERS, []);
    const u = users.find((x) => x.id === me?.id);
    if (!u || u.pw !== current) throw new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง');
    if (next.length < 8) throw new Error('รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    u.pw = next;
    ls.set(LS_USERS, users);
  },

  async listUsers(): Promise<ManagedUser[]> {
    if ((await detectBackend()) === 'server') return (await call<{ users: ManagedUser[] }>('admin/users')).users;
    return ls.get<DemoUser[]>(LS_USERS, []).map(({ pw: _pw, ...u }) => u);
  },

  async createUser(u: { username: string; name: string; email: string; password: string; role: Role; isAdmin: boolean }): Promise<void> {
    if ((await detectBackend()) === 'server') {
      await call('admin/users', { method: 'POST', body: JSON.stringify(u) });
      return;
    }
    const users = ls.get<DemoUser[]>(LS_USERS, []);
    const username = u.username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error('ชื่อผู้ใช้ 3–32 ตัว ใช้ a-z 0-9 . _ -');
    if (users.some((x) => x.username === username)) throw new Error('ชื่อผู้ใช้นี้มีอยู่แล้ว');
    if (u.password.length < 8) throw new Error('รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    users.push({ id: uid(), username, name: u.name.trim(), email: u.email.trim(), role: u.role, isAdmin: u.isAdmin, disabled: false, pw: u.password, createdAt: new Date().toISOString() });
    ls.set(LS_USERS, users);
  },

  async updateUser(id: string, patch: Partial<Pick<ManagedUser, 'name' | 'role' | 'isAdmin' | 'disabled'>> & { password?: string }): Promise<void> {
    if ((await detectBackend()) === 'server') {
      await call(`admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
      return;
    }
    const me = ls.get<User | null>(LS_SESSION, null);
    if (me?.id === id && (patch.disabled === true || patch.isAdmin === false)) throw new Error('ปิดหรือถอดสิทธิ์ผู้ดูแลของบัญชีตัวเองไม่ได้');
    const users = ls.get<DemoUser[]>(LS_USERS, []);
    const u = users.find((x) => x.id === id);
    if (!u) throw new Error('ไม่พบผู้ใช้');
    if (patch.password !== undefined && patch.password.length < 8) throw new Error('รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    const { password, ...rest } = patch;
    Object.assign(u, rest, password !== undefined ? { pw: password } : {});
    ls.set(LS_USERS, users);
  },

  async logout(): Promise<void> {
    if ((await detectBackend()) === 'server') {
      await call('auth/logout', { method: 'POST' }).catch(() => undefined);
      return;
    }
    ls.del(LS_SESSION);
  },

  async listProjects(): Promise<ProjectSummary[]> {
    if ((await detectBackend()) === 'server') return (await call<{ projects: ProjectSummary[] }>('projects')).projects;
    return ls.get<Project[]>(LS_PROJECTS, []).map(({ params: _p, ops: _o, model: _m, ...s }) => s).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async getProject(id: string): Promise<Project> {
    if ((await detectBackend()) === 'server') {
      const p = (await call<{ project: Project }>(`projects/${encodeURIComponent(id)}`)).project;
      return { ...p, ops: p.ops ?? [] };
    }
    const p = ls.get<Project[]>(LS_PROJECTS, []).find((x) => x.id === id);
    if (!p) throw new Error('ไม่พบโปรเจกต์');
    return { ...p, ops: p.ops ?? [] };
  },

  async saveProject(p: { id?: string; requestId?: string; name: string; mode: Project['mode']; params: Project['params']; ops: Op[]; model?: Model }): Promise<Project> {
    if ((await detectBackend()) === 'server') {
      const path = p.id ? `projects/${encodeURIComponent(p.id)}` : 'projects';
      return (await call<{ project: Project }>(path, {
        method: p.id ? 'PUT' : 'POST', body: JSON.stringify(p), signal: AbortSignal.timeout(20_000),
      })).project;
    }
    const all = ls.get<Project[]>(LS_PROJECTS, []);
    const project: Project = { id: p.id ?? p.requestId ?? uid(), name: p.name, mode: p.mode, params: p.params, ops: p.ops, model: p.model ?? null, updatedAt: new Date().toISOString() };
    const i = all.findIndex((x) => x.id === project.id);
    if (i >= 0) all[i] = project;
    else all.push(project);
    localStorage.setItem(LS_PROJECTS, JSON.stringify(all));
    return project;
  },
};
