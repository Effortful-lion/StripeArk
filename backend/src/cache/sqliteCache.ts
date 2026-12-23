import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getConfig } from '../config.ts';

let db: DatabaseSync | null = null;
let initAttempted = false;
const memoryFallback = new Map<string, { payload: string; expiresAt: number }>();

function ensureDb(): DatabaseSync | null {
  if (initAttempted) return db;
  initAttempted = true;
  try {
    const { sqliteCachePath } = getConfig();
    fs.mkdirSync(path.dirname(sqliteCachePath), { recursive: true });
    const instance = new DatabaseSync(sqliteCachePath);
    instance.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS amap_cache (
        cache_key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `);
    db = instance;
  } catch (err) {
    console.warn('[sqliteCache] SQLite 初始化失败，已自动降级为进程内存缓存:', err);
    db = null;
  }
  return db;
}

export function getCachedJson<T>(key: string): T | null {
  const now = Date.now();
  const database = ensureDb();

  if (database) {
    try {
      const stmt = database.prepare(
        'SELECT payload, expires_at FROM amap_cache WHERE cache_key = ?'
      );
      const row = stmt.get(key) as
        | { payload: string; expires_at: number }
        | undefined;
      if (!row) return null;
      if (row.expires_at <= now) {
        database.prepare('DELETE FROM amap_cache WHERE cache_key = ?').run(key);
        return null;
      }
      return JSON.parse(row.payload) as T;
    } catch {
      return null;
    }
  }

  const mem = memoryFallback.get(key);
  if (!mem) return null;
  if (mem.expiresAt <= now) {
    memoryFallback.delete(key);
    return null;
  }
  try {
    return JSON.parse(mem.payload) as T;
  } catch {
    return null;
  }
}

export function setCachedJson(
  key: string,
  value: unknown,
  ttlSeconds: number
): void {
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const payload = JSON.stringify(value);
  const database = ensureDb();

  if (database) {
    try {
      const stmt = database.prepare(`
        INSERT INTO amap_cache (cache_key, payload, expires_at)
        VALUES (?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          payload = excluded.payload,
          expires_at = excluded.expires_at
      `);
      stmt.run(key, payload, expiresAt);
      return;
    } catch {
      // fall through to memory cache
    }
  }

  if (memoryFallback.size > 2000) {
    const firstKey = memoryFallback.keys().next().value;
    if (firstKey) memoryFallback.delete(firstKey);
  }
  memoryFallback.set(key, { payload, expiresAt });
}

export function closeCacheDb(): void {
  if (db) {
    try {
      db.exec('PRAGMA optimize;');
      db.close();
    } catch {
      // ignore close errors
    }
    db = null;
  }
  initAttempted = false;
  memoryFallback.clear();
}
