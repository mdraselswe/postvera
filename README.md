# Postvera

**Every client. Every platform. One calm calendar.**

Postvera is an Agency OS for social media: agencies and small businesses plan,
schedule and track Facebook, Instagram and TikTok content for every client from
one panel. Client approval is optional per client — Direct publishing is the
default, with Client Approval and Notify-only modes when needed.

## Current status: Phase 0 foundation

This repository currently contains the buildable Phase 0 foundation:

- Next.js 16 server mode, locked — static export is not supported.
- Calm Violet design system, Bangla/English UI, light/dark themes.
- Responsive agency shell: desktop sidebar, tablet icon rail, mobile bottom
  navigation and agenda-style home.
- Foundation screens for Home, Calendar, Clients, Content, Media inbox,
  Publishing and Settings using isolated sample data.
- Typed environment schema and a safe `/api/health` endpoint.
- PWA/offline caching disabled so private workspace data is never cached by a
  service worker.
- CI for typecheck, lint, format, unit tests, production build and Playwright.
  Dependency updates are manual-review only; nothing auto-merges.

Auth, database, media upload, queue/worker and Meta/TikTok connectors are
later phases. Phase 0 does not fake those integrations.

## Run locally

Requirements: Node 24+ (`.nvmrc` pins the project Node line) and pnpm.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Open <http://localhost:3000>. Bangla is the default locale; English is under
`/en`. The agency foundation is at `/app` (or `/en/app`).

Phase 0 builds with integration variables left blank. Never commit real
secrets: this repository is public.

## Verify

```bash
pnpm check
pnpm build
pnpm test:e2e
curl http://localhost:3000/api/health
```

## Architecture

Postvera is a modular monolith: one Next.js web app now, a separate
background worker later, PostgreSQL for domain data and queue state, object
storage for media, and separate Meta/TikTok connector adapters.

- [Phase 0 architecture note](docs/architecture/phase-0-foundation.md)
- [Local and deployment runbook](docs/runbooks/local-and-deployment.md)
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
