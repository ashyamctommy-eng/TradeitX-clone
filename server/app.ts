import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import httpProxy from '@fastify/http-proxy';
import { authRoutes } from './routes/auth.js';
import { tradingRoutes } from './routes/trading.js';
import { paymentRoutes } from './routes/payments.js';
import { adminRoutes } from './routes/admin.js';
import { aiTraderRoutes } from './routes/aiTrader.js';

export type ApiAppOptions = {
  /**
   * When present, every non-API request is reverse-proxied to this origin
   * (the in-process Next.js server). API and Socket.io traffic stay local.
   */
  webUpstream?: string;
};

export async function buildApiApp(options: ApiAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, trustProxy: true });

  await app.register(cookie, {});
  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.get('/api/health', async () => ({
    ok: true,
    service: 'tradeitx-api',
    ts: new Date().toISOString(),
  }));

  await app.register(authRoutes, { prefix: '/api' });
  await app.register(tradingRoutes, { prefix: '/api' });
  await app.register(paymentRoutes, { prefix: '/api' });
  await app.register(adminRoutes, { prefix: '/api' });
  await app.register(aiTraderRoutes, { prefix: '/api' });

  app.setErrorHandler((err, _req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) console.error('[api]', err);
    reply.code(status).send({ error: err.message || 'INTERNAL_ERROR' });
  });

  if (options.webUpstream) {
    // Keep unknown API routes as JSON 404s instead of letting the page proxy
    // turn them into an HTML Next.js 404.
    app.all('/api/*', async (_req, reply) => reply.code(404).send({ error: 'NOT_FOUND' }));

    await app.register(httpProxy, {
      upstream: options.webUpstream,
      prefix: '/',
      rewritePrefix: '/',
      replyOptions: {
        rewriteRequestHeaders: (originalReq, headers) => {
          const forwardedHost =
            originalReq.headers['x-forwarded-host'] ?? originalReq.headers.host;
          const forwardedProto =
            originalReq.headers['x-forwarded-proto'] ??
            ((originalReq.raw.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http');
          return {
            ...headers,
            ...(forwardedHost ? { 'x-forwarded-host': forwardedHost } : {}),
            'x-forwarded-proto': forwardedProto,
          };
        },
      },
    });
  }

  return app;
}
