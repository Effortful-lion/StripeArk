import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getConfig } from '../config.ts';
import { BackendError } from '../utils/httpServer.ts';
import type {
  AuthData,
  AuthUser,
  ShareCreateData,
  TransportMode,
  TripPlan,
  TripRecord,
  UserProfile,
} from '../../../shared/protocol.ts';

let db: DatabaseSync | null = null;

function ensureDb(): DatabaseSync {
  if (db) return db;
  const { sqliteCachePath } = getConfig();
  // 用户数据与高德缓存同目录，独立库文件 user_data.sqlite
  const dbPath = path.join(path.dirname(sqliteCachePath), 'user_data.sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const instance = new DatabaseSync(dbPath);
  instance.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_profiles (
      user_id TEXT PRIMARY KEY,
      preferences TEXT NOT NULL DEFAULT '[]',
      accommodation TEXT NOT NULL DEFAULT '舒适型酒店',
      transportation TEXT NOT NULL DEFAULT 'driving',
      favorite_cities TEXT NOT NULL DEFAULT '[]',
      companion_note TEXT NOT NULL DEFAULT '',
      custom_prefs TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trips (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      plan_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_trips_user ON trips(user_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS shared_trips (
      code TEXT PRIMARY KEY,
      content_hash TEXT NOT NULL,
      plan_json TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_shared_trips_hash ON shared_trips(content_hash);
  `);
  // 旧库迁移：已有 user_profiles 表补 custom_prefs 列
  try {
    const cols = instance.prepare('PRAGMA table_info(user_profiles)').all() as { name: string }[];
    if (!cols.some((c) => c.name === 'custom_prefs')) {
      instance.exec("ALTER TABLE user_profiles ADD COLUMN custom_prefs TEXT NOT NULL DEFAULT '[]'");
    }
  } catch {
    // 迁移失败不阻塞启动；查询侧对缺列已有兜底策略
  }
  db = instance;
  return instance;
}

export function closeUserDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hex] = stored.split(':');
  if (!salt || !hex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function b64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function signJwt(userId: string): string {
  const { jwtSecret } = getConfig();
  if (!jwtSecret) {
    throw new BackendError('MISSING_CONFIG', '后端未配置 JWT_SECRET', 503);
  }
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({ sub: userId, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 30 * 86400 })
  );
  const sig = b64url(crypto.createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}

export function verifyJwt(token: string): string {
  const { jwtSecret } = getConfig();
  if (!jwtSecret) {
    throw new BackendError('MISSING_CONFIG', '后端未配置 JWT_SECRET', 503);
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new BackendError('INVALID_PARAMS', '登录已失效，请重新登录', 401);
  }
  const [header, payload, sig] = parts;
  const expected = b64url(crypto.createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new BackendError('INVALID_PARAMS', '登录凭证无效', 401);
  }
  let decoded: { sub?: string; exp?: number };
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as typeof decoded;
  } catch {
    throw new BackendError('INVALID_PARAMS', '登录凭证解析失败', 401);
  }
  if (!decoded.sub || !decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
    throw new BackendError('INVALID_PARAMS', '登录已过期，请重新登录', 401);
  }
  return decoded.sub;
}

export function extractBearerToken(req: { headers: Record<string, string | string[] | undefined> }): string {
  const raw = req.headers.authorization;
  const auth = Array.isArray(raw) ? raw[0] : raw || '';
  if (!auth.startsWith('Bearer ')) {
    throw new BackendError('INVALID_PARAMS', '请先登录', 401);
  }
  return auth.slice(7).trim();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function registerUser(email: string, password: string): AuthData {
  const normEmail = email.trim().toLowerCase();
  if (!EMAIL_RE.test(normEmail)) {
    throw new BackendError('INVALID_PARAMS', '邮箱格式不正确', 400);
  }
  if (password.length < 6 || password.length > 128) {
    throw new BackendError('INVALID_PARAMS', '密码长度须为 6–128 位', 400);
  }
  const database = ensureDb();
  const exists = database.prepare('SELECT id FROM users WHERE email = ?').get(normEmail);
  if (exists) {
    throw new BackendError('INVALID_PARAMS', '该邮箱已注册', 409);
  }
  const id = crypto.randomUUID();
  const createdAt = nowIso();
  database
    .prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(id, normEmail, hashPassword(password), createdAt);
  database
    .prepare('INSERT INTO user_profiles (user_id, updated_at) VALUES (?, ?)')
    .run(id, createdAt);
  const user: AuthUser = { id, email: normEmail, created_at: createdAt };
  return { token: signJwt(id), user };
}

export function loginUser(email: string, password: string): AuthData {
  const normEmail = email.trim().toLowerCase();
  const database = ensureDb();
  const row = database
    .prepare('SELECT id, email, password_hash, created_at FROM users WHERE email = ?')
    .get(normEmail) as
    | { id: string; email: string; password_hash: string; created_at: string }
    | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new BackendError('INVALID_PARAMS', '邮箱或密码错误', 401);
  }
  const user: AuthUser = { id: row.id, email: row.email, created_at: row.created_at };
  return { token: signJwt(row.id), user };
}

export function getUserById(userId: string): AuthUser {
  const row = ensureDb()
    .prepare('SELECT id, email, created_at FROM users WHERE id = ?')
    .get(userId) as AuthUser | undefined;
  if (!row) throw new BackendError('INVALID_PARAMS', '用户不存在', 404);
  return row;
}

const DEFAULT_PROFILE: UserProfile = {
  preferences: [],
  accommodation: '舒适型酒店',
  transportation: 'driving',
  favorite_cities: [],
  companion_note: '',
  custom_prefs: [],
  updated_at: '',
};

export function getProfile(userId: string): UserProfile {
  const row = ensureDb()
    .prepare('SELECT * FROM user_profiles WHERE user_id = ?')
    .get(userId) as
    | {
        preferences: string;
        accommodation: string;
        transportation: string;
        favorite_cities: string;
        companion_note: string;
        custom_prefs: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return { ...DEFAULT_PROFILE, updated_at: nowIso() };
  const parseArr = (s: string): string[] => {
    try {
      const v = JSON.parse(s);
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };
  return {
    preferences: parseArr(row.preferences),
    accommodation: row.accommodation,
    transportation: row.transportation as TransportMode,
    favorite_cities: parseArr(row.favorite_cities),
    companion_note: row.companion_note || undefined,
    custom_prefs: parseCustomPrefs(row.custom_prefs),
    updated_at: row.updated_at,
  };
}

function parseCustomPrefs(raw: string | undefined | null): { label: string; value: string }[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is { label?: unknown; value?: unknown } => Boolean(x) && typeof x === 'object')
      .map((x) => ({ label: String(x.label ?? '').trim(), value: String(x.value ?? '').trim() }))
      .filter((x) => x.label && x.value)
      .slice(0, 30);
  } catch {
    return [];
  }
}

export function updateProfile(
  userId: string,
  patch: Partial<Omit<UserProfile, 'updated_at'>>
): UserProfile {
  const current = getProfile(userId);
  const next: UserProfile = {
    ...current,
    ...patch,
    preferences: Array.isArray(patch.preferences) ? patch.preferences : current.preferences,
    favorite_cities: Array.isArray(patch.favorite_cities) ? patch.favorite_cities : current.favorite_cities,
    custom_prefs: Array.isArray(patch.custom_prefs) ? patch.custom_prefs : current.custom_prefs,
    updated_at: nowIso(),
  };
  ensureDb()
    .prepare(
      `INSERT INTO user_profiles (user_id, preferences, accommodation, transportation, favorite_cities, companion_note, custom_prefs, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         preferences=excluded.preferences, accommodation=excluded.accommodation,
         transportation=excluded.transportation, favorite_cities=excluded.favorite_cities,
         companion_note=excluded.companion_note, custom_prefs=excluded.custom_prefs,
         updated_at=excluded.updated_at`
    )
    .run(
      userId,
      JSON.stringify(next.preferences),
      next.accommodation,
      next.transportation,
      JSON.stringify(next.favorite_cities),
      next.companion_note || '',
      JSON.stringify(parseCustomPrefs(JSON.stringify(next.custom_prefs ?? []))),
      next.updated_at
    );
  return next;
}

function rowToTrip(row: {
  id: string;
  user_id: string;
  title: string;
  plan_json: string;
  created_at: string;
  updated_at: string;
}): TripRecord {
  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    plan: JSON.parse(row.plan_json) as TripPlan,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listTrips(userId: string): TripRecord[] {
  const rows = ensureDb()
    .prepare('SELECT * FROM trips WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as Parameters<typeof rowToTrip>[0][];
  return rows.map(rowToTrip);
}

export function getTrip(userId: string, tripId: string): TripRecord {
  const row = ensureDb()
    .prepare('SELECT * FROM trips WHERE id = ? AND user_id = ?')
    .get(tripId, userId) as Parameters<typeof rowToTrip>[0] | undefined;
  if (!row) throw new BackendError('INVALID_PARAMS', '行程不存在', 404);
  return rowToTrip(row);
}

export function saveTrip(
  userId: string,
  plan: TripPlan,
  title?: string
): TripRecord {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.days)) {
    throw new BackendError('INVALID_PARAMS', '行程数据不合法', 400);
  }
  const database = ensureDb();
  const existing = database
    .prepare('SELECT id, created_at FROM trips WHERE id = ? AND user_id = ?')
    .get(plan.plan_id, userId) as { id: string; created_at: string } | undefined;
  const now = nowIso();
  const tripTitle = (title || `${plan.city} ${plan.travel_days}天行程`).trim();
  if (existing) {
    database
      .prepare('UPDATE trips SET title = ?, plan_json = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(tripTitle, JSON.stringify(plan), now, plan.plan_id, userId);
    return {
      id: plan.plan_id,
      user_id: userId,
      title: tripTitle,
      plan,
      created_at: existing.created_at,
      updated_at: now,
    };
  }
  database
    .prepare('INSERT INTO trips (id, user_id, title, plan_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(plan.plan_id, userId, tripTitle, JSON.stringify(plan), now, now);
  return {
    id: plan.plan_id,
    user_id: userId,
    title: tripTitle,
    plan,
    created_at: now,
    updated_at: now,
  };
}

export function deleteTrip(userId: string, tripId: string): void {
  const result = ensureDb()
    .prepare('DELETE FROM trips WHERE id = ? AND user_id = ?')
    .run(tripId, userId);
  if (result.changes === 0) {
    throw new BackendError('INVALID_PARAMS', '行程不存在', 404);
  }
}

const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const MAX_SHARED_SNAPSHOTS = 5000;

function generateShortCode(len = 8): string {
  const bytes = crypto.randomBytes(len);
  let code = '';
  for (let i = 0; i < len; i++) {
    code += BASE62_ALPHABET[bytes[i] % BASE62_ALPHABET.length];
  }
  return code;
}

/** 创建或复用 8 位只读分享短码（相同行程内容 SHA-256 自动去重复用短码） */
export function createSharedTrip(
  plan: TripPlan,
  createdBy?: string | null
): ShareCreateData {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.days)) {
    throw new BackendError('INVALID_PARAMS', '分享的行程数据不合法', 400);
  }
  const database = ensureDb();
  const serialized = JSON.stringify(plan);
  const contentHash = crypto.createHash('sha256').update(serialized).digest('hex');

  const existing = database
    .prepare('SELECT code, created_at FROM shared_trips WHERE content_hash = ? LIMIT 1')
    .get(contentHash) as { code: string; created_at: string } | undefined;
  if (existing) {
    return { code: existing.code, created_at: existing.created_at };
  }

  const createdAt = nowIso();
  let code = generateShortCode(8);
  for (let tries = 0; tries < 5; tries++) {
    const collision = database
      .prepare('SELECT code FROM shared_trips WHERE code = ?')
      .get(code);
    if (!collision) break;
    code = generateShortCode(8);
  }

  database
    .prepare(
      'INSERT INTO shared_trips (code, content_hash, plan_json, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(code, contentHash, serialized, createdBy ?? null, createdAt);

  try {
    const countRow = database
      .prepare('SELECT COUNT(*) as cnt FROM shared_trips')
      .get() as { cnt: number } | undefined;
    if (countRow && countRow.cnt > MAX_SHARED_SNAPSHOTS) {
      database
        .prepare(
          `DELETE FROM shared_trips WHERE code IN (
             SELECT code FROM shared_trips ORDER BY created_at ASC LIMIT ?
           )`
        )
        .run(countRow.cnt - MAX_SHARED_SNAPSHOTS);
    }
  } catch {
    // ignore cleanup failure
  }

  return { code, created_at: createdAt };
}

/** 按 8 位短码免登录读取只读行程快照 */
export function getSharedTrip(code: string): TripPlan {
  const clean = (code || '').trim();
  if (!/^[0-9A-Za-z]{4,16}$/.test(clean)) {
    throw new BackendError('INVALID_PARAMS', '分享短码格式无效', 400);
  }
  const row = ensureDb()
    .prepare('SELECT plan_json FROM shared_trips WHERE code = ?')
    .get(clean) as { plan_json: string } | undefined;
  if (!row) {
    throw new BackendError('INVALID_PARAMS', '分享链接不存在或已过期', 404);
  }
  return JSON.parse(row.plan_json) as TripPlan;
}
