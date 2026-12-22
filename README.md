# Postvera

**Every client. Every platform. One calm calendar.**

Postvera is an Agency OS for social media: agencies and small businesses plan,
schedule and track Facebook, Instagram and TikTok content for every client from
one panel. Client approval is optional per client — Direct publishing is the
default, with Client Approval and Notify-only modes when needed.

## Current status: Phases 0–8 code complete locally

- Phase 1: Better Auth, organizations, client workspaces, invitations, roles, isolation.
- Phase 2: R2/local presigned uploads, raw inbox/library, master content + platform variants, quota ledger.
- Phase 3: Calendar/agenda, bulk 7/30-day scheduling, Direct/Approval/Notify-only, comments, pause/held.
- Phase 4: pg-boss worker, outbox, idempotent publishing engine, fake connectors, retry/monitor.
- Phase 5: Meta OAuth, encrypted tokens, Facebook Page + Instagram connector, legal/data-deletion routes.
- Phase 6: TikTok OAuth, inbox-upload fallback, Direct Post gated by audit/config.
- Phase 7: Pilot checklist, admin support view, export, telemetry allowlist, backup/restore runbooks.
- Phase 8: Usage/plan limits, manual onboarding, billing adapter boundary, phase-2 backlog.

Verified locally on 2026-12-22: migrations from an empty PostgreSQL 16
database, Better Auth signup/organization/workspace flow, approval gate,
workspace isolation, worker outbox/due processing, backup/restore drill, and
full browser E2E (desktop + mobile) in demo mode. External verification is
still pending: R2 bucket, Meta Advanced Access/business verification, TikTok
Direct Post audit, hosting/domain, real client onboarding, and billing
provider selection. Nothing here claims real Meta/TikTok publishing until
those are completed with test accounts.

Demo mode (local only): `APP_ENV=local`, `POSTVERA_DEMO_MODE=true`, blank
`DATABASE_URL`/`BETTER_AUTH_SECRET` — clearly labelled sample data and fake
connectors; rejected outside local. Real DB mode: set `DATABASE_URL`,
`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `TOKEN_ENCRYPTION_KEY`, export them
in your shell (worker/migrate do not read `.env.local`), then
`pnpm db:migrate`, `pnpm dev`, and separately `pnpm worker`.
See `docs/runbooks/environment.md`.

## Run locally

Requirements: Node 26 LTS (`.nvmrc`; Node 24 also works) and pnpm.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Open <http://localhost:3000>. Bangla is the default locale; English is under
`/en`. The agency foundation is at `/app` (or `/en/app`).

Demo mode builds with integration variables left blank. Never commit real
secrets: this repository is public.

## Verify

```bash
pnpm check
pnpm build
pnpm test:e2e
# against a running DB-mode server on localhost:
pnpm test:integration
curl http://localhost:3000/api/health
```

## Architecture

Postvera is a modular monolith: one Next.js web app, a separate pg-boss
background worker (`pnpm worker`), PostgreSQL for domain data and queue state, object
storage for media, and separate Meta/TikTok connector adapters.

- [Documentation index](docs/README.md)
- [Architecture notes, phases 0-8](docs/architecture/)
- [Runbooks](docs/runbooks/) · [Provider submission packs](docs/providers/)
- [Architecture decisions](docs/adr/)
- [Design system](docs/design-system.md)
- [Configuration map](docs/configuration.md)

## Product rules

- Agency accounts manage multiple client workspaces; business accounts manage
  their own workspace.
- Client approval is never mandatory by default.
- One master content item counts once against package quota, regardless of
  how many platforms it is published to.
- Each platform publication is tracked separately; failures retry without
  hiding successful platforms.
- Missed schedules are held, never auto-published late.
- Social accounts connect through official OAuth; Postvera never asks for
  social passwords.
