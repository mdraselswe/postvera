# Backup and restore

- Backup: `DATABASE_URL=... bash scripts/backup-postgres.sh` writes a custom
  format dump + SHA-256 checksum to `backups/` (gitignored; never commit dumps
  to this public repo). Requires `pg_dump` client tools matching the server
  major version.
- Restore: stop web + worker, then
  `CONFIRM_RESTORE=yes DATABASE_URL=... bash scripts/restore-postgres.sh backups/<file>.dump`.
  The script echoes host/db (never the password), verifies the checksum, and
  restores with `--clean`. Verify row counts, sign-in and `/api/health`
  before restarting web + worker.
- Media in R2/object storage is **not** in the DB dump; enable bucket
  versioning/replication separately once R2 is provisioned.
- Targets for pilot: daily backup, keep 14 daily + 4 weekly, encrypted
  off-site copy, restore drill quarterly. Record each drill date/result here.
- Drill log: 2026-12-22 local drill passed (dump + checksum + restore into a
  throwaway database, workspace row count verified).
- PITR/WAL archiving is a hosting decision; enable it if the chosen Postgres
  provider offers it within budget.
