import './env.js';
import { buildApiApp } from './app.js';
import { initRealtime } from './realtime.js';
import { startEngines } from './engine.js';
import { startTelegramPolling } from './telegram.js';
import { approveWithdrawal, completeWithdrawal, declineWithdrawal } from './services/treasury.js';
import { creditDeposit } from './services/deposits.js';
import { market } from './market.js';

async function main() {
  await market.reload();
  const app = await buildApiApp();
  initRealtime(app.server);

  const port = Number(process.env.API_PORT || 4000);
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`[api] listening on http://0.0.0.0:${port}`);

  startEngines();
  startTelegramPolling({ approveWithdrawal, declineWithdrawal, completeWithdrawal, creditDeposit });
}

main().catch((e) => { console.error('[api] fatal', e); process.exit(1); });
