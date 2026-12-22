# Phase 4 — Publishing engine + fake connector

- pg-boss queues: publish (singleton per publication), outbox, media, health.
  Worker: `pnpm worker` (separate process, graceful shutdown).
- Transactional outbox rows are dispatched to pg-boss; due publications are
  also enqueued by a 30s sweep. Atomic claim scheduled→publishing.
- Idempotency key per variant+schedule; terminal states never republish;
  uncertain provider outcomes require reconcile before retry.
- Retry: exponential backoff for temporary/rate-limit, max 5 attempts;
  auth/permanent failures stop and alert; missed schedules Held; paused
  workspaces do not publish.
- Per-platform status is source of truth; master content shows Partially
  Published. Quota consumes on first successful platform only.
- Fake Facebook/Instagram/TikTok connector with deterministic failure
  simulation (`fakeOutcome` variant option) for demo/tests.
- Publication monitor UI with retry/cancel, attempts, notifications, audit.

External verification pending: worker against real Postgres, queue backlog
alerts, provider reconciliation with real Meta/TikTok accounts.
