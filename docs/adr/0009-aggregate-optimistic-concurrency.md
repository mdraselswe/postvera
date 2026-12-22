# ADR 0009 — Whole-aggregate optimistic concurrency

Decision: the organization aggregate (load → mutate in memory → scoped
upsert persist) is guarded by a per-organization revision row,
`postvera_aggregate_revisions`, instead of row-level versioning everywhere
or a long-lived advisory lock around load-mutate-persist.

## How it works

- `loadStateWithRevision` returns the state with the revision it was read
  at (revision read before and re-checked after the rows; reloads if a
  writer committed mid-load). State/action responses carry `revision`.
- `persistState(actor, state, expectedRevision)` compare-and-swaps the
  revision row as the first statement of the persist transaction.
  `expectedRevision: 0` means "aggregate must not exist yet" (onboarding
  creates revision 1). On mismatch it throws `409 state_conflict` and the
  transaction writes nothing — no partial writes, no silent overwrite of a
  concurrent edit/schedule/approval/worker update, no resurrection of
  deleted/revoked/cancelled rows by a stale aggregate.
- Strict user actions (edits, schedules, approvals, invites, disconnects,
  …) require the client's `expectedRevision` to still be current and fail
  with `state_conflict` before mutating. The web client tracks the
  revision, sends it on every action, and on 409 shows a localized
  message, refreshes state, and keeps the user's typed form input.
- Retryable actions are append-only/idempotent (notification read
  receipts, comments, media completion, social health): on conflict they
  reload and re-execute against fresh state instead of failing the user.
  Upload presign and OAuth callbacks (idempotent connection upserts) do
  the same; the provider token exchange is never repeated.
- Publishing never holds a lock across the provider call. Workers and
  publishing actions first claim rows atomically (revision bump +
  conditional `scheduled|failed|held|paused → publishing` update; exactly
  one claimant wins), call the provider unlocked, then persist the
  outcome. If a user edit committed meanwhile, the outcome is merged onto
  the fresh aggregate (`mergePublishingOutcome`: publication rows
  wholesale, attempts/quota/notifications/audit appended by id, only
  status fields for contents/connections) — the provider is never called
  twice and the concurrent edit is never reverted.
- Every direct writer of aggregate rows bumps the revision **first** in
  its transaction (`bumpAggregateRevision[s]`, sorted for multi-org):
  invitation accept and expiry, Meta data deletion, account deletion,
  worker publication claim and outbox dispatch. The revision row is
  therefore also the per-organization writer lock, with one consistent
  lock order (revision row before aggregate rows) that cannot deadlock
  against aggregate persists. Writers of non-aggregate tables only
  (credentials, OAuth states, deletion requests, telemetry) do not bump;
  aggregate persists never write those tables, and credential
  store/delete happens after the aggregate persist commits.
- Invitation email dispatch sits between two persists; if a concurrent
  write lands during dispatch, only the delivery fields merge onto fresh
  state (`mergeInvitationDelivery`) so the sent email's outcome is never
  lost and the concurrent write is never overwritten.
- Demo mode mirrors the contract in-process: loads are clones, persists
  CAS a single demo revision counter (the demo aggregate spans all demo
  organizations in one object), direct demo writers bump it, and demo
  publishing is serialized with an in-process lock since there are no row
  claims. Two concurrent demo requests on the same revision behave
  exactly like DB mode.
- Row-level guards in the persist upserts remain as defense in depth:
  revoked members/connections, non-pending invitations, cancelled/
  published/sent publications, archived media, dispatched outbox events,
  finished attempts and lower content versions can never be overwritten
  by an aggregate snapshot; variant media lists are only rewritten when
  the variant row itself was written. Notification rows and per-user read
  receipts are insert-only, so reads are never clobbered.

## Consequences

- Revision granularity is the organization: concurrent writes to
  different workspaces of one agency can conflict. Strict actions surface
  that as a refresh-and-retry; retryable/system paths absorb it. This is
  the right trade at pilot scale versus per-workspace revisions plus
  org-scoped rows (invitations, plan limits, members) needing a second
  coordination domain.
- A direct writer whose conditional update turns out to be a no-op (lost
  claim, already-expired invitation) may still bump the revision,
  causing a spurious conflict for a concurrent strict action. The client
  refreshes and retries; correctness is unaffected.
- Migration `0008_aggregate_revision` creates the table and backfills
  revision 1 for every onboarded organization. It must run before the
  new code serves traffic.
