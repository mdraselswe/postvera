# Pilot hardening runbook

## Before OmniScope pilot

- [ ] Production domain + HTTPS; staging separate from production
- [ ] Postgres backups enabled; restore drill completed
- [ ] R2 private bucket, versioning/lifecycle reviewed
- [ ] Email domain verified (SPF/DKIM/DMARC), EMAIL_FROM + RESEND_API_KEY set
- [ ] TOKEN_ENCRYPTION_KEY generated in secret manager; rotation owner named
- [ ] Meta Advanced Access + TikTok inbox/Direct Post status confirmed in writing
- [ ] Each client: Page admin, IG professional linked to Page, TikTok login owner present for OAuth
- [ ] Approval mode chosen per client (Direct default)
- [ ] One-week schedule loaded; failed/held alert owner named

## Operations

- Worker must run separately (`pnpm worker`) with same DATABASE_URL.
- Health: `/api/health` (no secrets). Queue/outbox: admin support view + worker logs.
- Backup: `DATABASE_URL=... scripts/backup-postgres.sh`; restore requires `CONFIRM_RESTORE=yes`.
- Disconnect deletes token and pauses scheduled posts. Export before offboarding; export never contains tokens.
- Telemetry allowlist only: coarse event names/counts, no captions/emails/tokens/client names.
- Sentry DSN is optional env; enable only with PII scrubbing reviewed.

## QA gate

360px mobile, tablet, desktop; keyboard-only composer/calendar; light/dark; Bangla/English; axe on app routes; Playwright request tests always, browser E2E when Chromium is available.
