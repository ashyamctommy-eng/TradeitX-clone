import './env.js';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import next from 'next';
import { buildApiApp } from './app.js';
import { prisma } from './db.js';
import { initRealtime } from './realtime.js';
import { startEngines } from './engine.js';
import { startTelegramPolling } from './telegram.js';
import { approveWithdrawal, completeWithdrawal, declineWithdrawal } from './services/treasury.js';
import { creditDeposit } from './services/deposits.js';
import { market } from './market.js';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function listen(server: http.Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function validateProductionEnv() {
  if (process.env.NODE_ENV !== 'production') return;

  const missing = ['DATABASE_URL', 'JWT_SECRET', 'PUBLIC_URL'].filter(
    (name) => !process.env[name]?.trim(),
  );
  if (missing.length) {
    throw new Error(
      `Missing required production config: ${missing.join(', ')}. Set them as Heroku config vars.`,
    );
  }

  if (!/^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL!)) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection string in production.');
  }

  if (!/^https:\/\//i.test(process.env.PUBLIC_URL!)) {
    console.warn('[gateway] PUBLIC_URL is not HTTPS; payment callbacks should use the HTTPS origin.');
  }
}

async function main() {
  validateProductionEnv();
  await market.reload();

  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid PORT value: ${process.env.PORT}`);
  }

  // Next runs on a loopback-only ephemeral port. Fastify owns the single
  // Heroku-facing port and proxies page requests to Next while serving /api
  // and /socket.io itself.
  const webPort = await getFreePort();
  const nextApp = next({
    dev: false,
    hostname: '127.0.0.1',
    port: webPort,
    dir: process.cwd(),
  });
  await nextApp.prepare();
  const handleNext = nextApp.getRequestHandler();

  const webServer = http.createServer((req, res) => {
    handleNext(req, res).catch((err) => {
      console.error('[web] request failed', err);
      if (!res.headersSent) res.statusCode = 500;
      if (!res.writableEnded) res.end('Internal Server Error');
    });
  });
  webServer.keepAliveTimeout = 65_000;
  webServer.headersTimeout = 66_000;
  await listen(webServer, webPort, '127.0.0.1');

  const app = await buildApiApp({ webUpstream: `http://127.0.0.1:${webPort}` });
  app.server.keepAliveTimeout = 65_000;
  app.server.headersTimeout = 66_000;

  const io = initRealtime(app.server);
  await app.listen({ port, host: '0.0.0.0' });

  console.log(`[gateway] listening on http://0.0.0.0:${port}`);
  console.log(`[gateway] Next.js upstream on http://127.0.0.1:${webPort}`);
  console.log(
    `[gateway] live payments ${process.env.ENABLE_LIVE_PAYMENTS === 'true' ? 'ENABLED' : 'disabled'}`,
  );

  startEngines();
  startTelegramPolling({ approveWithdrawal, declineWithdrawal, completeWithdrawal, creditDeposit });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[gateway] ${signal} received, shutting down`);
    const forceExit = setTimeout(() => process.exit(1), 8_000);
    forceExit.unref();

    try { io.close(); } catch { /* already closed */ }
    app.server.closeAllConnections?.();
    webServer.closeAllConnections?.();
    await Promise.allSettled([
      app.close(),
      new Promise<void>((resolve) => webServer.close(() => resolve())),
      nextApp.close(),
      prisma.$disconnect(),
    ]);

    clearTimeout(forceExit);
    process.exit(0);
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[gateway] fatal', err);
  process.exit(1);
});
