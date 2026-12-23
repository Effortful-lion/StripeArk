import type { ApiErrorCode, ApiResponse } from '@/types/protocol';

export class ApiRequestError extends Error {
  readonly code: ApiErrorCode | string;
  readonly status?: number;
  readonly isCancelled: boolean;

  constructor(
    message: string,
    options?: { code?: ApiErrorCode | string; status?: number; isCancelled?: boolean }
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = options?.code ?? 'INTERNAL_ERROR';
    this.status = options?.status;
    this.isCancelled = options?.isCancelled ?? false;
  }
}

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  retryOnRateLimit?: boolean;
  headers?: Record<string, string>;
}

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined>
): string {
  const prefix = BASE_URL ? `${BASE_URL}${path}` : path;
  if (!query) return prefix;
  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(query)) {
    if (val !== undefined && val !== '') {
      params.set(key, String(val));
    }
  }
  const qs = params.toString();
  return qs ? `${prefix}?${qs}` : prefix;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiRequestError('请求已取消', { isCancelled: true }));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new ApiRequestError('请求已取消', { isCancelled: true }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function requestApi<T>(
  path: string,
  options: HttpRequestOptions = {},
  attempt = 0
): Promise<T> {
  const {
    method = 'GET',
    query,
    body,
    signal: externalSignal,
    timeoutMs = 15_000,
    retryOnRateLimit = false,
  } = options;

  if (externalSignal?.aborted) {
    throw new ApiRequestError('请求已取消', { isCancelled: true });
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let bearerHeader: Record<string, string> = {};
  try {
    const savedToken = window.localStorage.getItem('trip_planner_auth_token');
    if (savedToken && !options.headers?.Authorization) {
      bearerHeader = { Authorization: `Bearer ${savedToken}` };
    }
  } catch {
    // ignore storage access errors
  }

  try {
    const response = await fetch(buildUrl(path, query), {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...bearerHeader,
        ...(options.headers ?? {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: Partial<ApiResponse<T>> & { detail?: unknown } = {};
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Partial<ApiResponse<T>> & { detail?: unknown };
      } catch {
        throw new ApiRequestError(`服务响应非 JSON 格式 (HTTP ${response.status})`, {
          status: response.status,
        });
      }
    }

    // 只有高德上游限流才自动退避重试；后端自身的配额/登录限流(429 RATE_LIMITED)直接提示用户
    const isAmapRateLimited =
      parsed.error_code === 'AMAP_RATE_LIMIT' ||
      (response.status === 429 && !parsed.error_code);

    // 边界 #12：遇到高德 3 QPS 限流自动延迟 1200ms 静默重试 1 次
    if (isAmapRateLimited && retryOnRateLimit && attempt < 1) {
      await sleep(1200, externalSignal);
      return requestApi<T>(path, options, attempt + 1);
    }

    if (!response.ok || parsed.success === false || parsed.data === undefined || parsed.data === null) {
      const detailMsg =
        typeof parsed.detail === 'string'
          ? parsed.detail
          : parsed.message || `请求失败 (HTTP ${response.status})`;
      throw new ApiRequestError(detailMsg, {
        code:
          parsed.error_code ??
          (isAmapRateLimited
            ? 'AMAP_RATE_LIMIT'
            : response.status === 401
              ? 'AUTH_REQUIRED'
              : response.status === 429
                ? 'RATE_LIMITED'
                : 'INTERNAL_ERROR'),
        status: response.status,
      });
    }

    return parsed.data as T;
  } catch (err) {
    if (err instanceof ApiRequestError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (timedOut) {
        throw new ApiRequestError(
          `请求超时（${Math.round(timeoutMs / 1000)}秒），请检查后端服务或稍后重试`,
          { code: 'INTERNAL_ERROR' }
        );
      }
      throw new ApiRequestError('已停止当前请求', { isCancelled: true });
    }
    const msg = err instanceof Error ? err.message : '网络连接异常，请确认后端服务已启动';
    throw new ApiRequestError(msg, { code: 'INTERNAL_ERROR' });
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
