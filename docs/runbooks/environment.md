# Environment runbook

Copy `.env.example` to `.env.local` for the web app (Next loads it). The worker
(`pnpm worker`, tsx) and `pnpm db:migrate` (drizzle-kit) do **not** load
`.env.local`; export variables in the shell first.

Bash:

```bash
set -a; source .env.local; set +a
pnpm db:migrate
pnpm worker
```

PowerShell:

```powershell
Get-Content .env.local | ForEach-Object { if ($_ -match '^([^#=]+)=(.*)$') { [Environment]::SetEnvironmentVariable($matches[1], $matches[2]) } }
pnpm db:migrate
pnpm worker
```

## Modes

- **Demo (local only):** `APP_ENV=local`, `POSTVERA_DEMO_MODE=true`, and blank
  `DATABASE_URL`/`BETTER_AUTH_SECRET`. Sample data + fake connectors, clearly
  labelled. Rejected outside local.
- **Real DB mode:** set `DATABASE_URL`, `BETTER_AUTH_SECRET` (32+ random chars),
  `BETTER_AUTH_URL` (public origin, no trailing path), `TOKEN_ENCRYPTION_KEY`.
  Generate secrets locally, never commit them:
  `openssl rand -hex 32` (auth secret), `openssl rand -base64 32` (token key,
  base64-encoded 32 bytes preferred; other values are SHA-256 hashed).

## Integration groups (all-or-nothing in production)

Email (`EMAIL_FROM/RESEND_API_KEY`, Resend with a verified sender domain) is
required in staging/production: email verification is mandatory there and
invitation accept links are delivered by email. Without it the app fails
startup validation, and invitation creation also fails closed with
`email_not_configured` before creating an undeliverable invite. Locally,
invitations without a provider record `not_configured`/`local_outbox`
delivery and return a clearly-labelled one-time dev accept link to the
inviter; that link is never returned outside `APP_ENV=local`.

Partial groups fail production startup validation: R2
(`R2_ACCOUNT_ID/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_BUCKET`), Meta
(`META_APP_ID/META_APP_SECRET/META_REDIRECT_URI`), TikTok
(`TIKTOK_CLIENT_KEY/TIKTOK_CLIENT_SECRET/TIKTOK_REDIRECT_URI`).
`TIKTOK_DIRECT_POST_ENABLED` stays `false` until the Direct Post audit passes.
`POSTVERA_PLATFORM_ADMIN_EMAILS` is a comma-separated allowlist for plan/admin
actions. Web and worker need the same `DATABASE_URL` and `TOKEN_ENCRYPTION_KEY`;
only the web app needs OAuth client secrets and `BETTER_AUTH_*`.

## Exact provider URLs (replace origin with the production domain)

- Meta OAuth redirect: `https://<domain>/api/postvera/oauth/meta/callback`
- TikTok OAuth redirect: `https://<domain>/api/postvera/oauth/tiktok/callback`
- Meta data-deletion callback: `https://<domain>/api/postvera/meta/data-deletion`
- Privacy / Terms / Data deletion: `https://<domain>/en/privacy/`,
  `/en/terms/`, `/en/data-deletion/` (Bangla at the unprefixed paths)

## Key rotation

`TOKEN_ENCRYPTION_KEY` rotation is not automated yet: rotating it makes stored
social tokens undecryptable and every client must reconnect. Plan rotation as
a maintenance event with client notice until re-encryption tooling exists.
