import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '..');

function loadDotEnvFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

// 优先加载 backend/.env.local，其次加载 backend/.env
loadDotEnvFile(path.join(BACKEND_ROOT, '.env.local'));
loadDotEnvFile(path.join(BACKEND_ROOT, '.env'));

const PLACEHOLDERS = new Set([
  '',
  'your_amap_web_service_key_here',
  'your_llm_api_key_here',
  'your-api-key-here',
]);

export interface AppConfig {
  host: string;
  port: number;
  amapKey: string;
  amapSigSecret: string;
  llmApiKey: string;
  llmBaseUrl: string;
  llmModel: string;
  sqliteCachePath: string;
}

export function getConfig(): AppConfig {
  const rawPort = Number(process.env.PORT || 8000);
  const cacheRel = (process.env.SQLITE_CACHE_PATH || './data/amap_cache.sqlite').trim();
  return {
    host: (process.env.HOST || '0.0.0.0').trim(),
    port: Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 8000,
    amapKey: (process.env.AMAP_WEB_SERVICE_KEY || '').trim(),
    amapSigSecret: (process.env.AMAP_SIG_SECRET || '').trim(),
    llmApiKey: (process.env.LLM_API_KEY || '').trim(),
    llmBaseUrl: (process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1')
      .trim()
      .replace(/\/$/, ''),
    llmModel: (process.env.LLM_MODEL || 'deepseek-chat').trim(),
    sqliteCachePath: path.isAbsolute(cacheRel)
      ? cacheRel
      : path.resolve(BACKEND_ROOT, cacheRel),
  };
}

export function isAmapReady(cfg = getConfig()): boolean {
  return Boolean(cfg.amapKey && !PLACEHOLDERS.has(cfg.amapKey));
}

export function isLlmReady(cfg = getConfig()): boolean {
  return Boolean(cfg.llmApiKey && !PLACEHOLDERS.has(cfg.llmApiKey));
}
