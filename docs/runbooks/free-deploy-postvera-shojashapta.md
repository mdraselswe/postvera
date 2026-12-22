# Free no-card deploy — postvera.shojashapta.com

Chosen pilot stack (22 Dec 2026):

- **Web:** Render Free Docker web service. No card for the free service;
  it sleeps after idle and wakes on the next request, so the first visit
  after a quiet period can take about a minute.
- **Postgres:** Neon Free. Do not use Render Free Postgres for real data:
  it expires after 30 days.
- **Media:** Supabase Storage Free through its S3-compatible endpoint.
  Cloudflare R2 is not used initially because enabling R2 requires a
  payment method even inside its free allowance.
- **Email:** Resend Free with a verified sending domain/subdomain.
- **Worker:** GitHub Actions schedule every 5 minutes running
  `pnpm worker:once` against Neon. Public-repository Actions minutes are
  free; schedules can be delayed by GitHub, and scheduled posts are held
  rather than silently published late beyond the app's rules.
- **Domain:** `postvera.shojashapta.com`.

## DNS

At the DNS provider for `shojashapta.com`, add the exact CNAME Render shows
for `postvera.shojashapta.com` (normally pointing to the service's
`*.onrender.com` hostname). Remove conflicting A/AAAA records for the
`postvera` subdomain only. Do not change the root domain records.

Resend will show separate DKIM/SPF records for the chosen sending domain;
add those exactly as shown. Prefer a dedicated subdomain such as
`mail.shojashapta.com` if Resend offers it, with
`EMAIL_FROM=Postvera <noreply@mail.shojashapta.com>`.

## Environment

Render Blueprint: `render.yaml`. Required secret values:

- `DATABASE_URL` — Neon pooled connection string with SSL.
- `EMAIL_FROM`, `RESEND_API_KEY`
- `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY`, `S3_BUCKET=postvera-media`,
  `S3_FORCE_PATH_STYLE=true`
- `POSTVERA_PLATFORM_ADMIN_EMAILS` — Rasel's admin email.

Render generates `BETTER_AUTH_SECRET` and `TOKEN_ENCRYPTION_KEY`.
Copy the same values into GitHub Actions secrets for the worker:
`DATABASE_URL`, `BETTER_AUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`,
`EMAIL_FROM`, `RESEND_API_KEY`, and the `S3_*` values. Never commit them.

Meta/TikTok variables stay blank until their developer apps exist; the UI
then shows those connectors as unconfigured instead of failing.

## Release sequence

1. Push `main` to GitHub.
2. Create Neon project/database; run `pnpm db:migrate` with its
   `DATABASE_URL` (or let the Render start command migrate).
3. Create Supabase project + private `postvera-media` bucket + S3 keys.
4. Verify Resend sending domain and create API key.
5. Create Render Blueprint from this repository; enter secret env values.
6. Add the Render CNAME at the DNS provider; wait for TLS.
7. Add GitHub Actions secrets; manually run **Postvera worker** once.
8. Verify `https://postvera.shojashapta.com/api/health/`, sign-up email
   verification, sign-in, onboarding, media upload, fake/direct scheduling,
   and worker logs.

## Free-tier limits to watch

Render sleep/750 free hours, Neon compute/storage, Supabase 1 GB storage
and project pausing rules, Resend daily/monthly email caps, and GitHub
schedule delay. This is a pilot deployment, not a paid-production SLA.
Move web + worker to paid always-on hosting before selling plans that
promise exact-minute publishing.
