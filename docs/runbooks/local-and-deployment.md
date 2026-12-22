# Local and deployment runbook

## Local web app

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

- Marketing home: <http://localhost:3000>
- English home: <http://localhost:3000/en>
- Agency foundation: <http://localhost:3000/app>
- Health: <http://localhost:3000/api/health>

Phase 0 needs no database, auth secret, storage bucket or social app.

## Verification before review

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm test:e2e
```

`pnpm check` runs typecheck, lint, format check, unit tests and build.

## Environment rules

- `.env.example` is the contract; `src/config/env.ts` validates it.
- This repository is public. Real secrets live only in the hosting
  provider's secret manager or a local untracked `.env.local`.
- `NEXT_PUBLIC_*` values are visible in the browser bundle. Never put a
  secret there.
- Staging and production use separate databases, buckets, OAuth apps,
  domains and secrets.

## Staging checklist (before Phase 1 goes live)

- [ ] Choose hosting for web + separate worker process.
- [ ] Choose production domain and set `NEXT_PUBLIC_SITE_URL`.
- [ ] Provision PostgreSQL with backups / point-in-time recovery.
- [ ] Provision private R2 buckets for staging and production.
- [ ] Set `APP_ENV`, `DATABASE_URL`, `BETTER_AUTH_SECRET`,
      `BETTER_AUTH_URL` and `TOKEN_ENCRYPTION_KEY` in the secret manager.
- [ ] Configure transactional email and sender authentication.
- [ ] Create Meta and TikTok developer apps with staging callbacks.
- [ ] Confirm OmniScope business-verification documents for Meta Advanced
      Access.
- [ ] Enable branch protection and required CI on `main`.
- [ ] Confirm `/api/health` is monitored without exposing secrets.

## Deployment rule

Do not deploy from a dirty or unverified tree. A release needs green CI,
database migration review (from Phase 1), worker health checks (from
Phase 4) and a rollback note.
