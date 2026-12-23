import type { TripPlan } from '@/types/protocol';
import { createShortShare } from '@/services/api';

/** 极简短链分享前缀（如 #s=k9Xm2pQ7，防微信/短信截断，后端 SQLite 快照存储） */
export const SHARE_SHORT_HASH_PREFIX = '#s=';

/** 离线完整长链前缀（把 TripPlan 压缩编码进 URL hash，无需后端即可查看） */
export const SHARE_HASH_PREFIX = '#share=';

const TAG_DEFLATE = 'z';
const TAG_RAW = 'r';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function deflateBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(cs);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function inflateBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encodeSharePlan(plan: TripPlan): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(plan));
  try {
    const packed = await deflateBytes(raw);
    return TAG_DEFLATE + bytesToBase64Url(packed);
  } catch {
    return TAG_RAW + bytesToBase64Url(raw);
  }
}

export async function decodeSharePlan(encoded: string): Promise<TripPlan | null> {
  try {
    if (!encoded) return null;
    const tag = encoded[0];
    const payload = base64UrlToBytes(encoded.slice(1));
    let raw = payload;
    if (tag === TAG_DEFLATE) raw = await inflateBytes(payload);
    else if (tag !== TAG_RAW) return null;
    const json = new TextDecoder().decode(raw);
    const plan = JSON.parse(json) as TripPlan;
    if (!plan || typeof plan !== 'object' || !Array.isArray(plan.days)) return null;
    return plan;
  } catch {
    return null;
  }
}

export async function buildShareUrl(plan: TripPlan): Promise<string> {
  const code = await encodeSharePlan(plan);
  return `${window.location.origin}${window.location.pathname}${SHARE_HASH_PREFIX}${code}`;
}

export function formatShortShareUrl(
  code: string,
  origin = window.location.origin,
  pathname = window.location.pathname
): string {
  return `${origin}${pathname}${SHARE_SHORT_HASH_PREFIX}${code.trim()}`;
}

export function extractShortShareCode(hash: string): string | null {
  if (!hash || !hash.startsWith(SHARE_SHORT_HASH_PREFIX)) return null;
  const code = hash.slice(SHARE_SHORT_HASH_PREFIX.length).trim();
  return /^[0-9A-Za-z]{4,16}$/.test(code) ? code : null;
}

export async function buildShortShareUrl(
  plan: TripPlan,
  signal?: AbortSignal
): Promise<{ url: string; code: string }> {
  const res = await createShortShare(plan, signal);
  return {
    code: res.code,
    url: formatShortShareUrl(res.code),
  };
}

export function clearShareHash(): void {
  const h = window.location.hash;
  if (h.startsWith(SHARE_SHORT_HASH_PREFIX) || h.startsWith(SHARE_HASH_PREFIX)) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}
