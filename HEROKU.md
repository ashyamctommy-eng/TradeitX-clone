# Heroku deployment (Eco dyno)

This guide deploys TradeitX as a single web process on one Heroku Eco dyno (512 MB). Fastify owns the public `$PORT`, serves `/api/*` and `/socket.io/*` directly, and reverse-proxies all page requests to an in-process Next.js server bound to loopback. No Nginx or second dyno is involved.

For the later Oracle VM deployment, see [DEPLOYMENT.md](DEPLOYMENT.md).

---

## 1. Prerequisites

| Item | Value |
|---|---|
| Heroku app | Eco dyno, one web dyno |
| Node.js | `22.x` (declared in `package.json`) |
| Database | Neon Postgres free tier (direct connection string), or Heroku Postgres |
| Heroku CLI | Logged in with `heroku login` |
| Repo access | A local clone with the Heroku changes committed |

`Procfile` defines:

```text
release: npm run db:migrate && npm run db:seed
web: node --import tsx server/gateway.ts
```

The release phase applies Prisma migrations and seeds the minimum required data. The web command starts `server/gateway.ts` directly (the same entrypoint as `npm start`), which listens on `0.0.0.0:$PORT`.

---

## 2. Create the Heroku app

From the repository root:

```bash
heroku create <app-name>
heroku git:remote -a <app-name>    # only if the app already exists
heroku ps:scale web=1:eco
```

Do not set `API_PORT` or `API_URL` on Heroku. They are local-development variables; the gateway ignores them for public binding. Do not set `NEXT_PUBLIC_SOCKET_URL` either, because the browser client now defaults to same-origin and a stale build-time value would point sockets at the wrong host.

---

## 3. Create the PostgreSQL database

### Option A: Neon free tier (recommended)

1. Create a project and database at Neon.
2. Copy the **direct** connection string. For Prisma migrations, use the host without `-pooler` (for example `ep-xxxx.us-east-2.aws.neon.tech`).
3. Keep SSL parameters such as `?sslmode=require` and `channel_binding=require` if present.

Example shape:

```text
postgresql://USER:PASSWORD@ep-xxxx.region.aws.neon.tech/neondb?sslmode=require
```

A single dyno does not need Neon's pooled endpoint. If the Neon password contains URL-reserved characters, use the connection string Neon provides or URL-encode them.

### Option B: Heroku Postgres

```bash
heroku addons:create heroku-postgresql:essential-0 -a <app-name>
```

Heroku sets `DATABASE_URL` automatically. Essential-0 is a separate paid add-on; Neon free tier avoids that extra cost.

---

## 4. Configure environment variables

Set every value below with `heroku config:set`. Generate a fresh JWT secret and strong seed passwords; never reuse the old development credentials.

```bash
heroku config:set NODE_ENV=production -a <app-name>
heroku config:set JWT_SECRET="$(openssl rand -hex 32)" -a <app-name>
heroku config:set DATABASE_URL="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require" -a <app-name>
heroku config:set PUBLIC_URL="https://<app-name>.herokuapp.com" -a <app-name>
heroku config:set ENABLE_LIVE_PAYMENTS=false -a <app-name>
heroku config:set SEED_ADMIN_EMAIL="admin@example.com" -a <app-name>
heroku config:set SEED_ADMIN_USERNAME="Brabicana" -a <app-name>
heroku config:set SEED_ADMIN_PASSWORD="<strong-admin-password>" -a <app-name>
```

Optional demo trader (omit `SEED_TRADER_PASSWORD` in production if you do not want one):

```bash
heroku config:set SEED_TRADER_EMAIL="trader@example.com" -a <app-name>
heroku config:set SEED_TRADER_PASSWORD="<strong-trader-password>" -a <app-name>
```

Notes:

- `JWT_SECRET` must be at least 32 characters. The app refuses to start in production without `DATABASE_URL`, `JWT_SECRET`, and `PUBLIC_URL`.
- `SEED_ADMIN_PASSWORD` must be at least 12 characters. The release seed updates the admin password from this config var on every deploy, so changing it and redeploying rotates the admin password. Rotate `JWT_SECRET` too if you need to invalidate all existing sessions.
- If `SEED_TRADER_PASSWORD` is not set, an existing demo trader is locked to a random password and no new demo trader is created. Legacy accounts that used the old published development emails are retired when you configure different seed emails. No passwords are printed in release logs.
- `PUBLIC_URL` must be the public HTTPS origin. It is used for payment callback URLs and enables `Secure` session cookies.
- `ENABLE_LIVE_PAYMENTS` stays `false` until licensing, KYC, and payment-provider onboarding are complete. Real-money endpoints return `LIVE_PAYMENTS_DISABLED` while it is false. You can also configure payment keys later in `/brabicana -> Gateways`; leave `PALPLUSS_API_KEY` and `NOWPAYMENTS_API_KEY` unset for now.
- Do not set `COOKIE_SECURE`; it is derived from an `https://` `PUBLIC_URL`.

---

## 5. Deploy

Commit the prepared changes and push the branch that contains them:

```bash
git add .
git commit -m "Prepare for Heroku single-port deployment"
git push heroku main
```

What happens:

1. Heroku installs dependencies and runs `npm run build` (`prisma generate && next build`).
2. Heroku prunes development dependencies. `tsx`, `prisma`, `next`, and `@prisma/client` are production dependencies, so runtime and release commands keep working.
3. The release phase runs `npm run db:migrate` (`prisma migrate deploy`) and `npm run db:seed`.
4. The web dyno starts `node --import tsx server/gateway.ts` (`npm start` uses the same command).

Watch the release and boot:

```bash
heroku logs --tail -a <app-name>
```

You should see the gateway listening on Heroku's `$PORT` and a loopback Next.js upstream, for example:

```text
[gateway] listening on http://0.0.0.0:12345
[gateway] Next.js upstream on http://127.0.0.1:40241
[gateway] live payments disabled
```

Verify from your machine:

```bash
curl -sS https://<app-name>.herokuapp.com/api/health
curl -I https://<app-name>.herokuapp.com/auth
```

Then sign in at `https://<app-name>.herokuapp.com/brabicana` with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`. Do not use any password from the repository's history.

---

## 6. Point the custom subdomain from cPanel DNS

1. Add the custom hostname to Heroku:

   ```bash
   heroku domains:add trade.example.com -a <app-name>
   heroku domains -a <app-name>
   ```

2. In cPanel's **Zone Editor**, create a **CNAME** record for the subdomain:

   | Field | Value |
   |---|---|
   | Name | `trade` (or the full subdomain if cPanel asks) |
   | Type | `CNAME` |
   | Record / Target | The exact DNS target Heroku prints, typically `<haiku>.herokudns.com` |
   | TTL | Default or 300 seconds |

   Use the `.herokudns.com` target Heroku shows, not a guessed `*.herokuapp.com` value. If the DNS zone is proxied through a third-party proxy, set it to DNS-only while validating the certificate.

3. Wait for DNS propagation, then enable or confirm Heroku Automated Certificate Management (ACM) in the app's **Settings -> Domains and certificates** (ACM is available for Eco dynos):

   ```bash
   heroku certs:auto:enable -a <app-name>
   heroku certs:auto -a <app-name>
   ```

4. Update `PUBLIC_URL` to the custom origin:

   ```bash
   heroku config:set PUBLIC_URL="https://trade.example.com" -a <app-name>
   ```

   This restarts the dyno. The browser's Socket.io connection follows the page origin automatically; no rebuild or `NEXT_PUBLIC_SOCKET_URL` change is needed.

5. Update payment provider callback URLs if they were already registered:

   | Provider | URL |
   |---|---|
   | PalPluss STK | `https://trade.example.com/api/webhooks/palpluss/stk` |
   | PalPluss B2C | `https://trade.example.com/api/webhooks/palpluss/b2c` |
   | NOWPayments IPN | `https://trade.example.com/api/webhooks/nowpayments` |

   The `/brabicana -> Gateways` panel also displays the callback base derived from `PUBLIC_URL`.

---

## 7. Keep the Eco dyno awake

Eco dynos sleep after 30 minutes without traffic. Point an external HTTP monitor (UptimeRobot, Better Stack, cron-job.org, or a cron job on another host) at:

```text
GET https://<app-name>.herokuapp.com/api/health
```

Every 10 to 14 minutes, expecting HTTP 200. `/api/health` is served directly by Fastify and does not depend on rendering Next.js or querying PostgreSQL, so it is safe for wake-up checks. Heroku Scheduler on the same app is not a substitute because it runs on the dyno itself.

---

## 8. Operations and limits

- **Single dyno only.** Socket.io uses the in-memory adapter and background loops run inside the web process. Keep `web=1`; scaling horizontally would require a Redis adapter and a separate worker process for settlement loops.
- **Memory.** Eco dynos have 512 MB. The gateway runs Fastify and Next.js in one Node process to avoid a third process's overhead. Monitor with `heroku logs --tail` and `heroku ps`.
- **Database backups.** Use Neon branches or point-in-time restore for Neon. If you use Heroku Postgres, use the add-on's backups or `heroku pg:backups`.
- **Deploys.** Every `git push heroku main` runs migrations and the idempotent seed. Seeded instruments, strategies, copy traders, and the admin account are updated; user data is preserved.
- **Later move to Oracle.** The same Postgres schema, migrations, environment variables, and API/web code apply. On Oracle, keep the existing PM2 + Nginx layout in [DEPLOYMENT.md](DEPLOYMENT.md), or run the single-port gateway directly behind Nginx.

---

## 9. Troubleshooting

| Symptom | Check |
|---|---|
| Release fails with `SEED_ADMIN_PASSWORD is required` | Set `SEED_ADMIN_PASSWORD` (and the other config vars) before pushing. |
| Boot fails with `Missing required production config` | Set `NODE_ENV=production` plus `DATABASE_URL`, `JWT_SECRET`, and `PUBLIC_URL`. |
| `prisma migrate deploy` cannot connect (`P1001`) | Use the Neon direct/unpooled host and keep `sslmode=require`; verify the password and that the database exists. |
| Release seed logs `demo trader account skipped` | Expected when `SEED_TRADER_PASSWORD` is omitted; the public site only needs the admin account. |
| Socket.io tries port 4000 in the browser | A stale `NEXT_PUBLIC_SOCKET_URL` was present at build time. Unset it, then rebuild and redeploy. |
| Custom domain shows a certificate error | The cPanel CNAME must point to the exact `*.herokudns.com` target from `heroku domains`; wait for ACM status `Cert issued`. |
| Login cookie is missing on HTTPS | Ensure `PUBLIC_URL` starts with `https://` and that you are using the matching hostname. |
| `R10` boot timeout or `H10` app crashed | Run `heroku logs --tail`; the gateway logs the failing configuration variable or startup error. |
| First request after idle is slow | Normal Eco wake-up behavior. Configure the 10 to 14 minute health ping. |
