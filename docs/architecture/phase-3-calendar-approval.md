# Phase 3 — Calendar, bulk scheduling, approval

- Master/client calendar is one scoped agenda with client/platform/status
  filters; mobile uses the same agenda list instead of a shrunk month grid.
- Drag-drop reschedule plus an accessible datetime form on every card.
- Posting slots (workspace-local weekday/time) generate 7/30-day bulk queues;
  schedule instants are stored UTC with workspace timezone snapshot.
- Direct (default) and Notify-only schedule immediately; Client Approval
  waits, approve releases, changes-requested blocks, editing an approved
  version returns it to waiting approval. Comments/version snapshots/audit.
- Pause-all per workspace; missed schedules become Held, never auto-publish.
- Quota reserve on schedule (master content = 1), override is owner-only and
  audited; duplicate media/account/time warning notification.
- Tables: publications, comments, content versions, posting slots,
  notifications, outbox (migration 0002). Worker dispatch is Phase 4.
