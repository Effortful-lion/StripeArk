import http from 'node:http';
import crypto from 'node:crypto';
import { closeCacheDb } from './cache/sqliteCache.ts';
import { closeUserDb } from './services/userStore.ts';
import { getConfig, isAmapReady, isLlmReady } from './config.ts';
import { dispatchApiRequest } from './routes/apiRoutes.ts';
import { applyCorsHeaders, sendApiError, setRequestId } from './utils/httpServer.ts';

const cfg = getConfig();

const server = http.createServer(async (req, res) => {
  // 每个请求分配关联 ID（响应头 X-Request-Id，错误日志同 ID）
  setRequestId(res, crypto.randomUUID());

  // 边界 #16：处理浏览器 CORS 预检请求
  if ((req.method || '').toUpperCase() === 'OPTIONS') {
    applyCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    await dispatchApiRequest(req, res);
  } catch (err) {
    sendApiError(res, err);
  }
});

server.listen(cfg.port, cfg.host, () => {
  console.log(
    `[trip-planner-backend] 已启动 -> http://localhost:${cfg.port} (AMAP_WEB_SERVICE_KEY: ${
      isAmapReady(cfg) ? '已就绪' : '待配置'
    }, LLM_API_KEY: ${isLlmReady(cfg) ? `已就绪 [${cfg.llmModel}]` : '待配置'})`
  );
});

// 边界 #18：进程退出优雅回收端口与 SQLite WAL 连接
function gracefulShutdown(sig: string) {
  console.log(`\n[trip-planner-backend] 收到 ${sig}，正在优雅关闭服务与 SQLite 缓存...`);
  server.close(() => {
    closeCacheDb();
    closeUserDb();
    process.exit(0);
  });
  setTimeout(() => {
    closeCacheDb();
    closeUserDb();
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
