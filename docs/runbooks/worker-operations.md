# Worker operations

Run one worker process per deployment to start: `pnpm worker` (export env
first, see environment.md). It drains the outbox and due publications at
startup, then every 30 seconds, and processes pg-boss publish jobs with an
atomic `scheduled -> publishing` claim, so extra workers are safe but not yet
needed at pilot scale.

- Health: worker logs `Postvera worker started`; there is no HTTP health
  endpoint yet — monitor process liveness + the publishing monitor screen.
- Stuck `publishing`: a crash mid-provider-call can leave a publication in
  `publishing`. Do not blind-retry: check the platform first (the post may
  exist), then cancel/retry from the monitor. Uncertain outcomes block retry
  in the engine until reconciled.
- Backlog signals: growing `postvera_outbox_events` pending rows or pg-boss
  jobs older than a few minutes means the worker is down or the DB is slow.
- Version skew: deploy web and worker from the same commit; run migrations
  before starting either.
- Media/health queues exist in code but have no consumer yet; token refresh
  and periodic health checks are manual (Settings -> check connection) until
  that worker lands. This is a known pilot limitation, not silent behaviour.
- Account deletions past their 7-day grace period execute on the same
  30-second sweep (`executeDueAccountDeletions`); if the worker is down,
  deletions wait — check `postvera_data_deletion_requests` for pending rows
  past `scheduled_for` (see docs/legal/data-retention-and-deletion.md).
- Logs: stdout, one line per event; retain per host policy, never log tokens.
