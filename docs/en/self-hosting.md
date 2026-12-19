# Self-hosting Toolstack

## Prerequisites

- Node.js 20+ and npm
- A Cloudflare account with Workers and D1 available
- A GitHub account if you want to enable the comment section

## 1. Install and configure

```bash
git clone https://github.com/onblog/toolstack.git
cd toolstack
npm install
```

Public contact metadata lives in `site.json`. Update `contactEmail`, `author`, and `externalLinks` there; the build-time site origin is supplied by `SITE_URL` and is never stored in source.

Copy `.env.example` to `.env` for local builds and set `SITE_URL`, or export it in your shell:

```bash
SITE_URL=https://example.com npm run build
```

## 2. D1 database

Create a D1 database (or reuse an existing one), then set the `database_name` and `database_id` in `wrangler.toml`. All Toolstack tables use the `toolstack_` prefix.

```bash
npx wrangler d1 execute <database_name> --local --file=./server/schema.sql
npx wrangler d1 execute <database_name> --remote --file=./server/schema.sql
```

For an existing installation that still uses the legacy prefix, run `server/migrations/2026-12-19-rename-prefix-to-toolstack.sql` once before deploying the new Worker.

## 3. GitHub OAuth (optional, enables comments)

1. Create a GitHub OAuth App.
2. Set the Authorization callback URL to `https://<your-domain>/api/client/auth/github/callback` (and `http://127.0.0.1:8787/api/client/auth/github/callback` for local work).
3. Put the client id in `wrangler.toml` under `[vars]` as `GITHUB_CLIENT_ID`.
4. Store the client secret with `npx wrangler secret put GITHUB_CLIENT_SECRET`.

For local testing use `GITHUB_STUB=1` instead of real OAuth credentials.

## 4. Worker secrets and local variables

```bash
printf '%s' "$(openssl rand -hex 32)" | npx wrangler secret put SESSION_SECRET
npx wrangler secret put GITHUB_CLIENT_SECRET
```

Local development reads variables from a git-ignored `.dev.vars`. A typical local setup uses:

```bash
SESSION_SECRET=local-only
ALLOWED_ORIGIN=http://example.com,http://127.0.0.1:8787
GITHUB_STUB=1
```

`ALLOWED_ORIGIN` must include the origin your local `wrangler dev` sees (including the host rewritten from your route, if any).

## 5. Local development

```bash
npm run db:local
npm run dev
```

The site and `/api/*` are served from the same Worker. Admin is available at `http://127.0.0.1:8787/admin`.

The first visit seeds admin credentials (`admin` / `admin`) with `must_change` set. Change them immediately from the admin console. The credentials live in the `toolstack_admin_credentials` table; the password is stored as a PBKDF2-SHA256 hash.

## 6. Deployment

Deployment is done with Cloudflare Workers Builds on pushes to `master`.

- Build command: `npm run check:server && npm run build`
- Deploy command: `npx wrangler deploy`
- Build environment variable: `SITE_URL=https://<your-domain>`
- Root directory: `/`

`workers_dev` and `preview_urls` are disabled in `wrangler.toml`. Bind the custom domain from the Cloudflare dashboard and make sure the zone-level `www` redirect (if used) points to your primary host.

## 7. Verification

```bash
npm run check
npm run verify:all
BASE=https://<your-domain> node scripts/smoke-api.mjs
```

Check that `/robots.txt`, `/sitemap.xml`, and `/favicon.ico` return 200, and that `https://<worker>.<subdomain>.workers.dev/` returns 404.

## Environment variables and secrets

| Name | Type | Purpose |
| --- | --- | --- |
| `SITE_URL` | build variable | Canonical origin used for sitemap/robots and canonical links |
| `GITHUB_CLIENT_ID` | `wrangler.toml` var | Public GitHub OAuth client id |
| `GITHUB_CLIENT_SECRET` | Worker secret | GitHub OAuth client secret |
| `SESSION_SECRET` | Worker secret | HMAC signing key for session and admin tokens |
| `ALLOWED_ORIGIN` | runtime var / `.dev.vars` | Comma-separated origins allowed for write requests |
| `GITHUB_STUB` | runtime var / `.dev.vars` | `"1"` uses the local OAuth stub |
| `PUBLIC_CF_ANALYTICS_TOKEN` | build variable | Optional Cloudflare Web Analytics token |
| `PUBLIC_ADSENSE_CLIENT` | build variable | Optional Google AdSense client id |

Never commit secrets, `.dev.vars`, or production credentials.
