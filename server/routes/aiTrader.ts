import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth.js';
import { getAiTraderState, startAiTrader, stopAiTrader } from '../aiTrader.js';

export async function aiTraderRoutes(app: FastifyInstance) {
  app.get('/ai-trader/state', { preHandler: requireUser }, async (req) => getAiTraderState(req.user!.id));

  app.post('/ai-trader/start', { preHandler: requireUser }, async (req, reply) => {
    const body = z.object({
      amount: z.number().positive().max(1_000_000).optional(),
      symbol: z.string().trim().min(2).max(40).optional(),
      accountType: z.enum(['real', 'demo']).optional(),
    }).parse(req.body ?? {});
    try {
      return await startAiTrader(req.user!.id, body);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post('/ai-trader/stop', { preHandler: requireUser }, async (req) => stopAiTrader(req.user!.id));
}
