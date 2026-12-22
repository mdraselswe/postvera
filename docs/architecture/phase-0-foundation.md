# Phase 0 foundation

Date: 22 Dec 2026
Status: implemented locally; not deployed

## Decision

Postvera starts as a modular monolith in one Next.js repository. Phase 0
locks the parts that are expensive to change later and deliberately leaves
auth, database, queue, storage and social connectors for their own phases.

## Locked in Phase 0

- **Server mode only.** `site.render = "server"` and `renderLocked = true`.
  Static export cannot support auth, OAuth callbacks, route handlers or
  per-workspace data.
- **Calm Violet.** Warm canvas `#F7F3EC`, card `#FFFDF8`, ink `#171321`,
  sidebar `#1B1530` / `#2A2148`, violet `#6D4AFF`, mint `#35C99E`, amber
  `#F2A93B`, coral `#EF6461`.
- **Private app boundary.** `/app`, `/portal`, `/account`, `/admin`, `/api`
  and `/auth` are private paths: excluded from the sitemap and disallowed in
  robots.
- **No PWA cache.** The service worker and install prompt are disabled. A
  private SaaS must not store client workspace screens offline on shared
  devices. Revisit only after a private-data cache audit.
- **Sample data is isolated.** (Superseded: the Phase 0 seed and foundation
  screens were removed; the shell now reads the authorized scoped state
  from `/api/postvera/state`, with demo data only in explicit demo mode.)
- **Environment contract.** `src/config/env.ts` validates every variable.
  Phase 0 boots with no secrets; `assertProductionEnv` names the variables
  required before staging/production auth and database work is enabled.
- **Manual dependency review.** Auto-upgrade and Dependabot auto-merge are
  removed. Client-account and publishing code changes need human review.

## Route structure

```text
/[locale]/(marketing)/          public home + about
/[locale]/(app)/app/            agency home
/[locale]/(app)/app/calendar    master calendar foundation
/[locale]/(app)/app/clients     client workspaces foundation
/[locale]/(app)/app/content     composer foundation
/[locale]/(app)/app/media       raw media inbox foundation
/[locale]/(app)/app/publishing  publishing monitor foundation
/[locale]/(app)/app/settings    settings foundation
/api/health                     safe liveness endpoint
```

Bangla is unprefixed (`/app`); English is prefixed (`/en/app`).

## Future worker boundary

The worker is a separate long-running process, never a serverless function
inside the web request path. It will own:

- due-publication claiming and idempotent publish attempts;
- media thumbnail/variant processing;
- token health checks and refresh;
- notification delivery;
- retry, held-state and reconciliation jobs.

The web app writes domain state and outbox events transactionally; the worker
consumes them through the queue. Social SDKs stay behind connector adapters
in `src/infrastructure/connectors/` when those phases begin.

## Not in Phase 0

Better Auth, PostgreSQL schema, pg-boss, R2 uploads, email sending, Meta or
TikTok OAuth/publishing, billing and client portal data. Foundation screens
must say so plainly instead of pretending those systems are connected.
