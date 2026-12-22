# Migrations and rollback

- Migrations live in `drizzle/` (0000-0004 at audit time). Apply with
  `pnpm db:migrate` after exporting `DATABASE_URL` (see environment.md).
  Verified from an empty PostgreSQL 16 database on 2026-12-22.
- Always: backup first, migrate, then start web + worker from the same commit.
- There are no down-migrations. Rollback = restore the pre-migration backup
  and redeploy the previous commit. That loses writes since the backup, so
  prefer forward-fix migrations for additive changes.
- CI does not yet run migrations against a real Postgres; run the local
  integration check (`scripts/integration-check.mjs`) against a throwaway DB
  before releases that touch schema/auth.
- Release tagging: tag `vX.Y.Z` on the deployed commit once hosting exists;
  record the tag in the deployment log.
