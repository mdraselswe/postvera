# Phase 5 — Meta connector

Implemented: single-use hashed OAuth state (10 min), Facebook Login authorization URL, code → short-lived → long-lived token exchange, Page listing with linked Instagram professional account, encrypted Page-token storage (AES-256-GCM, key version), Facebook feed/photo/video publish, Instagram container → status → media_publish, health/disconnect, normalized Meta errors (190 auth, 4/17/32/613 rate limit, 100/200/10 permanent), privacy/terms/data-deletion pages (bn/en), signed data-deletion callback
that deletes credentials/Meta-derived data transactionally with an
idempotent hashed confirmation code and status lookup, hashed Meta
app-scoped user id stored per connection for callback matching, and
self-serve account deletion (docs/legal/data-retention-and-deletion.md).

External pending: Meta developer app, Business Verification, Advanced Access/App Review for pages_manage_posts and instagram_content_publish, test Page/IG professional account, production redirect/data-deletion URLs. No real Meta publishing is claimed.

## App Review checklist

- [ ] Business verification documents for the operating business
- [ ] App icon, privacy policy URL, terms URL, data-deletion URL
- [ ] Screencast: client connects own Page/IG, agency schedules in Direct mode, post publishes, disconnect deletes token
- [ ] Test user + test Page + IG professional account instructions for reviewers
- [ ] Permission-by-permission justification; request only scopes used
- [ ] Client audit: Page admin access, IG professional (Business/Creator), Page-IG link

Research note: evaluate Facebook Login for Business `config_id`/BISU tokens before App Review; filter Pages by CREATE_CONTENT task; IG containers expire in 24h so create just-in-time; send tokens via Authorization header with appsecret_proof in production hardening.
