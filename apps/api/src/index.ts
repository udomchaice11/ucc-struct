// UCC STRUCT API — Cloudflare Worker. Serves /api/*; everything else is the SPA from static assets.
export interface Env {
  DB: D1Database;
  /** Optional. Without R2 the models are stored gzip-compressed in D1 (up to about 1.9 MB compressed each). */
  MODELS?: R2Bucket;
  ASSETS: Fetcher;
  /** Optional first administrator from settings. Without it, the first visitor creates the admin on the setup screen. */
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  /** Optional Google Gemini key (secret) for the AI assistant. */
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
}

type Role = 'owner' | 'engineer' | 'reviewer';
interface SessionUser {
  id: string;
  name: string;
  username: string;
  email: string;
  team: string;
  teamId: string;
  role: Role;
  isAdmin: number;
}

const ORG_TEAM = 'org';
const ORG_NAME = 'UCC';
const ROLES: Role[] = ['owner', 'engineer', 'reviewer'];
const LOCK_AFTER = 5;
const LOCK_IP_AFTER = 20;
const LOCK_MS = 15 * 60_000;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users ( id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, pw_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), username TEXT, is_admin INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0, last_login TEXT )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username COLLATE NOCASE)`,
  `CREATE TABLE IF NOT EXISTS teams ( id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')) )`,
  `CREATE TABLE IF NOT EXISTS team_members ( team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK (role IN ('owner', 'engineer', 'reviewer')), PRIMARY KEY (team_id, user_id) )`,
  `CREATE INDEX IF NOT EXISTS idx_members_user ON team_members(user_id)`,
  `CREATE TABLE IF NOT EXISTS sessions ( token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS projects ( id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, name TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('building', 'general', 'bridge')), created_by TEXT NOT NULL REFERENCES users(id), updated_at TEXT NOT NULL )`,
  `CREATE INDEX IF NOT EXISTS idx_projects_team ON projects(team_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS login_attempts ( key TEXT PRIMARY KEY, fails INTEGER NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL )`,
  `CREATE TABLE IF NOT EXISTS project_data ( id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, body BLOB NOT NULL )`,
];

let schemaReady: Promise<void> | null = null;
/** Creates the tables on a fresh D1 database (same statements as migrations/0001_init.sql). */
function ensureSchema(env: Env): Promise<void> {
  schemaReady ??= (async () => {
    const t = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_data'").first();
    if (t) return;
    await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
  })().catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

const COOKIE = 'udom_session';
const SESSION_DAYS = 30;
const PBKDF2_ITER = 100_000;
const MAX_BODY = 8 * 1024 * 1024;

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
const fail = (status: number, error: string) => json({ error }, status);

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomId = (bytes = 16) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITER);
  return `pbkdf2$${PBKDF2_ITER}$${b64(salt)}$${b64(hash)}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, iter, salt, hash] = stored.split('$');
  if (algo !== 'pbkdf2') return false;
  const got = await pbkdf2(password, unb64(salt), parseInt(iter, 10));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

async function readJson<T>(req: Request): Promise<T> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX_BODY) throw new HttpError(413, 'ข้อมูลใหญ่เกินไป');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'ข้อมูลใหญ่เกินไป');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'รูปแบบ JSON ไม่ถูกต้อง');
  }
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function cookie(token: string, maxAge: number) {
  return `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function readCookie(req: Request): string | null {
  const raw = req.headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

async function startSession(env: Env, userId: string): Promise<string> {
  const token = randomId(32);
  const expires = Date.now() + SESSION_DAYS * 86400_000;
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), userId, expires).run();
  return token;
}

async function currentUser(req: Request, env: Env): Promise<SessionUser | null> {
  const token = readCookie(req);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.username, u.email, u.is_admin AS isAdmin, t.name AS team, t.id AS teamId, m.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN team_members m ON m.user_id = u.id
       JOIN teams t ON t.id = m.team_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'engineer' THEN 1 ELSE 2 END
      LIMIT 1`,
  ).bind(await sha256(token), Date.now()).first<SessionUser>();
  return row ?? null;
}

const shownEmail = (e: string) => (e.endsWith('@local') ? '' : e);
const publicUser = (u: SessionUser) => ({ id: u.id, name: u.name, username: u.username, email: shownEmail(u.email), team: u.team, role: u.role, isAdmin: !!u.isAdmin });

function sameText(a: string, b: string) {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function lockedFor(env: Env, key: string): Promise<number> {
  const r = await env.DB.prepare('SELECT locked_until AS until FROM login_attempts WHERE key = ?').bind(key).first<{ until: number }>();
  return r && r.until > Date.now() ? r.until - Date.now() : 0;
}

async function recordFail(env: Env, key: string, limit: number) {
  const now = Date.now();
  const r = await env.DB.prepare('SELECT fails FROM login_attempts WHERE key = ?').bind(key).first<{ fails: number }>();
  const fails = (r?.fails ?? 0) + 1;
  const until = fails % limit === 0 ? now + LOCK_MS : 0;
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, fails, locked_until, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET fails = excluded.fails, locked_until = MAX(login_attempts.locked_until, excluded.locked_until), updated_at = excluded.updated_at`,
  ).bind(key, fails, until, now).run();
}

/** Creates the first administrator from the ADMIN_USERNAME / ADMIN_PASSWORD settings, once. */
async function bootstrapAdmin(env: Env, username: string, password: string): Promise<boolean> {
  const want = (env.ADMIN_USERNAME ?? 'admin').trim().toLowerCase();
  if (!env.ADMIN_PASSWORD || username !== want || !sameText(password, env.ADMIN_PASSWORD)) return false;
  const exists = await env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(want).first();
  if (exists) return false;
  const id = randomId();
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO teams (id, name) VALUES (?, ?)').bind(ORG_TEAM, ORG_NAME),
    env.DB.prepare('INSERT INTO users (id, email, name, pw_hash, username, is_admin) VALUES (?, ?, ?, ?, ?, 1)').bind(id, `${want}@local`, 'ผู้ดูแลระบบ', await hashPassword(password), want),
    env.DB.prepare("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'owner')").bind(ORG_TEAM, id),
  ]);
  return true;
}

async function requireAdmin(req: Request, env: Env): Promise<SessionUser> {
  const u = await requireUser(req, env);
  if (!u.isAdmin) throw new HttpError(403, 'เฉพาะผู้ดูแลระบบ');
  return u;
}

function checkPassword(p: unknown): string {
  const s = String(p ?? '');
  if (s.length < 8 || s.length > 200) throw new HttpError(400, 'รหัสผ่านอย่างน้อย 8 ตัวอักษร');
  return s;
}

async function requireUser(req: Request, env: Env): Promise<SessionUser> {
  const u = await currentUser(req, env);
  if (!u) throw new HttpError(401, 'กรุณาเข้าสู่ระบบ');
  return u;
}

async function memberRole(env: Env, userId: string, teamId: string): Promise<Role | null> {
  const r = await env.DB.prepare('SELECT role FROM team_members WHERE user_id = ? AND team_id = ?').bind(userId, teamId).first<{ role: Role }>();
  return r?.role ?? null;
}

interface ProjectBody {
  name?: string;
  mode?: string;
  params?: unknown;
  ops?: unknown;
  model?: unknown;
}

function checkProject(body: ProjectBody) {
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 120) throw new HttpError(400, 'ชื่อโปรเจกต์ต้องยาว 1–120 ตัวอักษร');
  const mode = body.mode ?? 'building';
  if (!['building', 'general', 'bridge'].includes(mode)) throw new HttpError(400, 'โหมดไม่ถูกต้อง');
  if (typeof body.params !== 'object' || body.params === null) throw new HttpError(400, 'ไม่มีข้อมูลโมเดล');
  const ops = Array.isArray(body.ops) ? body.ops : [];
  if (ops.length > 5000) throw new HttpError(400, 'รายการแก้ไขโมเดลเกิน 5,000 รายการ');
  const model = typeof body.model === 'object' && body.model !== null ? body.model : null;
  return { name, mode, params: body.params, ops, model };
}

const D1_MAX = 1_900_000;

async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

type ProjectData = { params: unknown; ops?: unknown[]; model?: unknown };

/** Project body: R2 when the MODELS bucket is bound, otherwise a gzip blob in D1. */
function dataWrite(env: Env, id: string, data: ProjectData, createOnly = false): Promise<D1PreparedStatement | null> {
  const text = JSON.stringify(data);
  if (env.MODELS) return env.MODELS.put(`projects/${id}.json`, text, {
    httpMetadata: { contentType: 'application/json' },
    onlyIf: createOnly ? new Headers({ 'if-none-match': '*' }) : undefined,
  }).then(() => null);
  return gzip(text).then((z) => {
    if (z.byteLength > D1_MAX) throw new HttpError(413, 'โมเดลใหญ่เกินที่ฐานข้อมูล D1 เก็บได้ (ประมาณ 2 MB หลังบีบอัด) ให้เปิดใช้ R2 แล้วเพิ่ม binding MODELS');
    return env.DB.prepare('INSERT INTO project_data (id, body) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body').bind(id, z);
  });
}

async function dataRead(env: Env, id: string): Promise<ProjectData> {
  if (env.MODELS) {
    const obj = await env.MODELS.get(`projects/${id}.json`);
    if (obj) return (await obj.json()) as ProjectData;
  }
  const row = await env.DB.prepare('SELECT body FROM project_data WHERE id = ?').bind(id).first<{ body: ArrayBuffer | number[] }>();
  if (!row) return { params: null, ops: [], model: null };
  const bytes = row.body instanceof ArrayBuffer ? new Uint8Array(row.body) : Uint8Array.from(row.body);
  return JSON.parse(await gunzip(bytes)) as ProjectData;
}

async function userCount(env: Env): Promise<number> {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return r?.n ?? 0;
}

const GEMINI_MAX = 18 * 1024 * 1024;

/**
 * Gemini generateContent with either kind of Google key: a Gemini API (AI Studio) key, or a
 * Vertex AI express-mode key (these start with "AQ."). The other endpoint is tried when the first refuses the key.
 */
async function gemini(key: string, modelName: string, body: string): Promise<Response> {
  const model = modelName.replace(/[^a-z0-9.\-]/gi, '');
  const headers = { 'content-type': 'application/json', 'x-goog-api-key': key };
  const studio = () => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers, body });
  const vertexModel = model.endsWith('-latest') ? 'gemini-2.5-flash' : model;
  const vertex = () => fetch(`https://aiplatform.googleapis.com/v1/publishers/google/models/${vertexModel}:generateContent`, { method: 'POST', headers, body });
  const [first, second] = key.startsWith('AQ.') ? [vertex, studio] : [studio, vertex];
  const r = await first();
  if (r.ok || ![400, 401, 403, 404].includes(r.status)) return r;
  const r2 = await second();
  return r2.ok ? r2 : r;
}

async function route(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const method = req.method;

  if (path === '/api/health') return json({ ok: true, service: 'ucc-struct', version: '0.4.0' });

  // First-run: no accounts yet and no ADMIN_PASSWORD secret → the first visitor creates the administrator.
  if (path === '/api/setup' && method === 'GET') {
    return json({ needed: !env.ADMIN_PASSWORD && (await userCount(env)) === 0, ai: !!env.GEMINI_API_KEY });
  }
  if (path === '/api/setup' && method === 'POST') {
    if (env.ADMIN_PASSWORD) throw new HttpError(403, 'ตั้งผู้ดูแลระบบไว้ใน Cloudflare แล้ว ให้เข้าสู่ระบบด้วยชื่อ ' + (env.ADMIN_USERNAME ?? 'admin'));
    const b = await readJson<{ username?: string; name?: string; password?: string }>(req);
    const username = String(b.username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new HttpError(400, 'ชื่อผู้ใช้ 3–32 ตัว ใช้ a-z 0-9 . _ -');
    const name = String(b.name ?? '').trim() || 'ผู้ดูแลระบบ';
    const password = String(b.password ?? '');
    if (password.length < 10 || password.length > 200) throw new HttpError(400, 'รหัสผู้ดูแลระบบอย่างน้อย 10 ตัวอักษร');
    const id = randomId();
    // One statement, so two visitors at the same moment cannot both become the first admin.
    const r = await env.DB.prepare(
      `INSERT INTO users (id, email, name, pw_hash, username, is_admin) SELECT ?, ?, ?, ?, ?, 1 WHERE NOT EXISTS (SELECT 1 FROM users)`,
    ).bind(id, `${username}@local`, name.slice(0, 80), await hashPassword(password), username).run();
    if (!r.meta.changes) throw new HttpError(409, 'มีผู้ดูแลระบบแล้ว กรุณาเข้าสู่ระบบ');
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO teams (id, name) VALUES (?, ?)').bind(ORG_TEAM, ORG_NAME),
      env.DB.prepare("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'owner')").bind(ORG_TEAM, id),
    ]);
    const token = await startSession(env, id);
    const u = await currentUser(new Request(req.url, { headers: { cookie: `${COOKIE}=${token}` } }), env);
    return json({ user: u && publicUser(u) }, 201, { 'set-cookie': cookie(token, SESSION_DAYS * 86400) });
  }

  // AI assistant: forwards a Gemini generateContent request with the server's key, so the key never reaches the browser.
  if (path === '/api/ai' && method === 'POST') {
    await requireUser(req, env);
    if (!env.GEMINI_API_KEY) throw new HttpError(503, 'ยังไม่ได้ตั้ง GEMINI_API_KEY ใน Cloudflare');
    const len = Number(req.headers.get('content-length') ?? 0);
    if (len > GEMINI_MAX) throw new HttpError(413, 'ไฟล์ใหญ่เกิน 18 MB');
    const body = await req.text();
    if (body.length > GEMINI_MAX) throw new HttpError(413, 'ไฟล์ใหญ่เกิน 18 MB');
    const r = await gemini(env.GEMINI_API_KEY, env.GEMINI_MODEL ?? 'gemini-flash-latest', body);
    return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }

  if (path === '/api/auth/register') {
    throw new HttpError(403, 'ปิดการสมัครเอง กรุณาติดต่อผู้ดูแลระบบเพื่อขอบัญชี');
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readJson<{ username?: string; email?: string; password?: string }>(req);
    const name = String(body.username ?? body.email ?? '').trim().toLowerCase().slice(0, 200);
    const password = String(body.password ?? '');
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
    const wait = Math.max(await lockedFor(env, `u:${name}`), await lockedFor(env, `ip:${ip}`));
    if (wait > 0) throw new HttpError(429, `ใส่รหัสผิดหลายครั้ง ลองใหม่ในอีก ${Math.ceil(wait / 60_000)} นาที`);
    await bootstrapAdmin(env, name, password);
    const row = await env.DB.prepare('SELECT id, pw_hash, disabled FROM users WHERE username = ? OR email = ?').bind(name, name).first<{ id: string; pw_hash: string; disabled: number }>();
    // Same message for unknown user, wrong password and disabled account
    if (!row || row.disabled || !(await verifyPassword(password, row.pw_hash))) {
      await recordFail(env, `u:${name}`, LOCK_AFTER);
      await recordFail(env, `ip:${ip}`, LOCK_IP_AFTER);
      throw new HttpError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(`u:${name}`),
      env.DB.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(new Date().toISOString(), row.id),
    ]);
    const token = await startSession(env, row.id);
    const req2 = new Request(req.url, { headers: { cookie: `${COOKIE}=${token}` } });
    const u = await currentUser(req2, env);
    return json({ user: u && publicUser(u) }, 200, { 'set-cookie': cookie(token, SESSION_DAYS * 86400) });
  }

  if (path === '/api/me/password' && method === 'POST') {
    const u = await requireUser(req, env);
    const body = await readJson<{ current?: string; next?: string }>(req);
    const row = await env.DB.prepare('SELECT pw_hash FROM users WHERE id = ?').bind(u.id).first<{ pw_hash: string }>();
    if (!row || !(await verifyPassword(String(body.current ?? ''), row.pw_hash))) throw new HttpError(400, 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    const next = checkPassword(body.next);
    const keep = await sha256(readCookie(req) ?? '');
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').bind(await hashPassword(next), u.id),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(u.id, keep),
    ]);
    return json({ ok: true });
  }

  if (path === '/api/admin/users' && method === 'GET') {
    await requireAdmin(req, env);
    const { results } = await env.DB.prepare(
      `SELECT u.id, u.username, u.name, u.email, u.is_admin AS isAdmin, u.disabled, u.created_at AS createdAt, u.last_login AS lastLogin,
              COALESCE((SELECT role FROM team_members m WHERE m.user_id = u.id AND m.team_id = ?), 'engineer') AS role
         FROM users u ORDER BY u.created_at`,
    ).bind(ORG_TEAM).all<{ email: string; isAdmin: number; disabled: number }>();
    return json({ users: results.map((r) => ({ ...r, email: shownEmail(r.email), isAdmin: !!r.isAdmin, disabled: !!r.disabled })) });
  }

  if (path === '/api/admin/users' && method === 'POST') {
    await requireAdmin(req, env);
    const b = await readJson<{ username?: string; name?: string; email?: string; password?: string; role?: Role; isAdmin?: boolean }>(req);
    const username = String(b.username ?? '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new HttpError(400, 'ชื่อผู้ใช้ 3–32 ตัว ใช้ a-z 0-9 . _ -');
    const name = String(b.name ?? '').trim();
    if (name.length < 1 || name.length > 80) throw new HttpError(400, 'กรอกชื่อ-นามสกุล');
    const email = String(b.email ?? '').trim().toLowerCase();
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)) throw new HttpError(400, 'รูปแบบอีเมลไม่ถูกต้อง');
    const role = ROLES.includes(b.role as Role) ? (b.role as Role) : 'engineer';
    const password = checkPassword(b.password);
    const dup = await env.DB.prepare('SELECT 1 FROM users WHERE username = ? OR (? != \'\' AND email = ?)').bind(username, email, email).first();
    if (dup) throw new HttpError(409, 'ชื่อผู้ใช้หรืออีเมลนี้มีอยู่แล้ว');
    const id = randomId();
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO teams (id, name) VALUES (?, ?)').bind(ORG_TEAM, ORG_NAME),
      env.DB.prepare('INSERT INTO users (id, email, name, pw_hash, username, is_admin) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email || `${username}@local`, name, await hashPassword(password), username, b.isAdmin ? 1 : 0),
      env.DB.prepare('INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, ?)').bind(ORG_TEAM, id, role),
    ]);
    return json({ user: { id, username, name, email, role, isAdmin: !!b.isAdmin, disabled: false } }, 201);
  }

  const au = path.match(/^\/api\/admin\/users\/([a-f0-9]{8,64})$/);
  if (au && method === 'PATCH') {
    const me = await requireAdmin(req, env);
    const id = au[1];
    const b = await readJson<{ name?: string; role?: Role; disabled?: boolean; isAdmin?: boolean; password?: string }>(req);
    const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(id).first();
    if (!target) throw new HttpError(404, 'ไม่พบผู้ใช้');
    if (id === me.id && (b.disabled === true || b.isAdmin === false)) throw new HttpError(400, 'ปิดหรือถอดสิทธิ์ผู้ดูแลของบัญชีตัวเองไม่ได้');
    const stmts: D1PreparedStatement[] = [];
    if (b.name !== undefined) {
      const n = String(b.name).trim();
      if (n.length < 1 || n.length > 80) throw new HttpError(400, 'กรอกชื่อ-นามสกุล');
      stmts.push(env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(n, id));
    }
    if (b.role !== undefined) {
      if (!ROLES.includes(b.role)) throw new HttpError(400, 'สิทธิ์ไม่ถูกต้อง');
      stmts.push(env.DB.prepare('INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT(team_id, user_id) DO UPDATE SET role = excluded.role').bind(ORG_TEAM, id, b.role));
    }
    if (b.isAdmin !== undefined) stmts.push(env.DB.prepare('UPDATE users SET is_admin = ? WHERE id = ?').bind(b.isAdmin ? 1 : 0, id));
    if (b.disabled !== undefined) stmts.push(env.DB.prepare('UPDATE users SET disabled = ? WHERE id = ?').bind(b.disabled ? 1 : 0, id));
    if (b.password !== undefined) stmts.push(env.DB.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').bind(await hashPassword(checkPassword(b.password)), id));
    if (b.disabled || b.password !== undefined) stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
    if (stmts.length) await env.DB.batch(stmts);
    return json({ ok: true });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const token = readCookie(req);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
  }

  if (path === '/api/me' && method === 'GET') {
    return json({ user: publicUser(await requireUser(req, env)) });
  }

  if (path === '/api/projects' && method === 'GET') {
    const u = await requireUser(req, env);
    const { results } = await env.DB.prepare(
      `SELECT p.id, p.name, p.mode, p.updated_at AS updatedAt FROM projects p
         JOIN team_members m ON m.team_id = p.team_id AND m.user_id = ?
        ORDER BY p.updated_at DESC LIMIT 200`,
    ).bind(u.id).all();
    return json({ projects: results });
  }

  if (path === '/api/projects' && method === 'POST') {
    const u = await requireUser(req, env);
    if (u.role === 'reviewer') throw new HttpError(403, 'ผู้ตรวจสร้างโปรเจกต์ไม่ได้');
    const body = await readJson<ProjectBody & { requestId?: string }>(req);
    const p = checkProject(body);
    const requestId = body.requestId;
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId))) throw new HttpError(400, 'รหัสคำขอบันทึกไม่ถูกต้อง');
    const id = requestId
      ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`project:${u.id}:${requestId}`)))].map((b) => b.toString(16).padStart(2, '0')).join('')
      : randomId(12);
    const findCreated = async () => {
      if (!requestId) return null;
      const row = await env.DB.prepare('SELECT id, name, mode, updated_at AS updatedAt FROM projects WHERE id = ? AND team_id = ? AND created_by = ?').bind(id, u.teamId, u.id).first();
      return row ? json({ project: { ...row, ...await dataRead(env, id) } }) : null;
    };
    const known = await findCreated();
    if (known) return known;
    const now = new Date().toISOString();
    const put = await dataWrite(env, id, { params: p.params, ops: p.ops, model: p.model }, !!requestId);
    try {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO projects (id, team_id, name, mode, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, u.teamId, p.name, p.mode, u.id, now),
        ...(put ? [put] : []),
      ]);
    } catch (error) {
      const existing = await findCreated();
      if (existing) return existing;
      throw error;
    }
    return json({ project: { id, name: p.name, mode: p.mode, updatedAt: now, params: p.params, ops: p.ops, model: p.model } }, 201);
  }

  const m = path.match(/^\/api\/projects\/([a-f0-9]{8,64})$/);
  if (m) {
    const u = await requireUser(req, env);
    const id = m[1];
    const row = await env.DB.prepare('SELECT id, team_id AS teamId, name, mode, updated_at AS updatedAt FROM projects WHERE id = ?').bind(id).first<{ id: string; teamId: string; name: string; mode: string; updatedAt: string }>();
    const role = row ? await memberRole(env, u.id, row.teamId) : null;
    if (!row || !role) throw new HttpError(404, 'ไม่พบโปรเจกต์');
    if (method === 'GET') {
      const data = await dataRead(env, id);
      return json({ project: { id: row.id, name: row.name, mode: row.mode, updatedAt: row.updatedAt, params: data.params, ops: data.ops ?? [], model: data.model ?? null } });
    }
    if (method === 'PUT') {
      if (role === 'reviewer') throw new HttpError(403, 'ผู้ตรวจแก้ไขโปรเจกต์ไม่ได้');
      const p = checkProject(await readJson<ProjectBody>(req));
      const now = new Date().toISOString();
      const put = await dataWrite(env, id, { params: p.params, ops: p.ops, model: p.model });
      await env.DB.batch([
        env.DB.prepare('UPDATE projects SET name = ?, mode = ?, updated_at = ? WHERE id = ?').bind(p.name, p.mode, now, id),
        ...(put ? [put] : []),
      ]);
      return json({ project: { id, name: p.name, mode: p.mode, updatedAt: now, params: p.params, ops: p.ops } });
    }
    if (method === 'DELETE') {
      if (role !== 'owner') throw new HttpError(403, 'เฉพาะเจ้าของทีมลบโปรเจกต์ได้');
      if (env.MODELS) await env.MODELS.delete(`projects/${id}.json`);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM project_data WHERE id = ?').bind(id),
        env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(id),
      ]);
      return json({ ok: true });
    }
  }

  return fail(404, 'ไม่พบ endpoint');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      if (url.pathname !== '/api/health') await ensureSchema(env);
      return await route(req, env, url);
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message);
      console.error(e);
      return fail(500, 'เกิดข้อผิดพลาดในระบบ');
    }
  },
} satisfies ExportedHandler<Env>;
