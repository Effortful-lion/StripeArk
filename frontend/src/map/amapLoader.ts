import AMapLoader from '@amap/amap-jsapi-loader';
import type { AMapSDK } from '@/types/amap';

export type AmapLoadErrorKind = 'MISSING_KEY' | 'AUTH_OR_NETWORK';

export class AmapLoadError extends Error {
  readonly kind: AmapLoadErrorKind;

  constructor(kind: AmapLoadErrorKind, message: string) {
    super(message);
    this.name = 'AmapLoadError';
    this.kind = kind;
  }
}

let loaderPromise: Promise<AMapSDK> | null = null;

/**
 * 边界 #1：严格保证在调用 AMapLoader.load 之前注入 window._AMapSecurityConfig
 * 若未配置 Key 或填错 Key 类型，抛出分类清晰的 AmapLoadError 供 UI 优雅降级
 */
export async function loadAmapSdk(): Promise<AMapSDK> {
  const jsKey = (import.meta.env.VITE_AMAP_JS_KEY ?? '').trim();
  const securityCode = (import.meta.env.VITE_AMAP_SECURITY_CODE ?? '').trim();
  const serviceHost = (import.meta.env.VITE_AMAP_SERVICE_HOST ?? '').trim();

  if (!jsKey || jsKey === 'your_amap_js_api_key_here') {
    throw new AmapLoadError(
      'MISSING_KEY',
      '尚未在 .env.local 中配置 VITE_AMAP_JS_KEY（高德 Web端 JS API Key）'
    );
  }

  if (loaderPromise) {
    return loaderPromise;
  }

  // 必须在脚本加载前挂载安全密钥配置
  if (serviceHost) {
    window._AMapSecurityConfig = { serviceHost };
  } else if (securityCode && securityCode !== 'your_amap_security_jscode_here') {
    window._AMapSecurityConfig = { securityJsCode: securityCode };
  }

  loaderPromise = AMapLoader.load({
    key: jsKey,
    version: '2.0',
    plugins: ['AMap.Scale', 'AMap.ToolBar'],
  })
    .then((AMap: unknown) => AMap as AMapSDK)
    .catch((err: unknown) => {
      loaderPromise = null;
      const raw = err instanceof Error ? err.message : String(err ?? '');
      throw new AmapLoadError(
        'AUTH_OR_NETWORK',
        raw
          ? `高德地图加载失败：${raw}（请确认使用的是“Web端(JS API)”类型 Key 并已配好安全密钥）`
          : '高德地图 SDK 加载失败，请检查网络连接与 VITE_AMAP_JS_KEY / VITE_AMAP_SECURITY_CODE 配置'
      );
    });

  return loaderPromise;
}
