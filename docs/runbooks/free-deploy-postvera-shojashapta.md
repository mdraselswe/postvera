# Free no-card deploy — postvera.onrender.com

Chosen pilot stack (22 Dec 2026):

- **Web:** Render Free Docker web service. No card for the free service;
  it sleeps after idle and wakes on the next request, so the first visit
  after a quiet period can take about a minute.
- **Postgres:** Neon Free. Do not use Render Free Postgres for real data:
  it expires after 30 days.
- **Media:** Backblaze B2 Free private bucket `postvera-media` through
  its S3-compatible endpoint (bucket-restricted key, free caps set).
  Cloudflare R2 is not used initially because enabling R2 requires a
  payment method even inside its free allowance.
- **Email:** Resend Free with a verified sending domain/subdomain.
- **Worker:** GitHub Actions schedule every 5 minutes running
  `pnpm worker:once` against Neon. Public-repository Actions minutes are
  free; schedules can be delayed by GitHub, and scheduled posts are held
  rather than silently published late beyond the app's rules.
- **Domain:** `postvera.onrender.com`.

## DNS

No custom domain for the pilot (Rasel, 22 Dec 2026): the app stays on
`postvera.onrender.com`, and all site/auth/OAuth URLs point there.

Email still needs a verified Resend sending domain before verification
and invitation mail can reach real users. Add Resend's DKIM/SPF records
for `mail.shojashapta.com` at Hostinger when ready, with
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
3. Create Backblaze B2 private `postvera-media` bucket + restricted key.
4. Verify Resend sending domain and create API key.
5. Create Render Blueprint from this repository; enter secret env values.
6. No custom-domain DNS for the pilot; add Resend records when email
   sending to real users is needed.
7. Add GitHub Actions secrets; manually run **Postvera worker** once.
8. Verify `https://postvera.onrender.com/api/health/`, sign-up email
   verification, sign-in, onboarding, media upload, fake/direct scheduling,
   and worker logs.

## Free-tier limits to watch

Render sleep/750 free hours, Neon compute/storage, Backblaze B2 10 GB
storage and download caps, Resend daily/monthly email caps, and GitHub
schedule delay. This is a pilot deployment, not a paid-production SLA.
Move web + worker to paid always-on hosting before selling plans that
promise exact-minute publishing.
