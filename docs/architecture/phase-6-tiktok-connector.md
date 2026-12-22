# Phase 6 — TikTok connector

Implemented: Login Kit OAuth with single-use state, token exchange + refresh helper, user-info lookup, encrypted access/refresh tokens, inbox-upload fallback (`sent_to_inbox`, explicitly not published), Direct Post init gated by `TIKTOK_DIRECT_POST_ENABLED`, privacy/duet/comment/stitch options, status fetch/reconcile, validation (video required, caption limit), normalized errors.

External pending: TikTok developer app, Login Kit + Content Posting API review, Direct Post audit. Until audit passes keep `TIKTOK_DIRECT_POST_ENABLED=false`; clients publish inbox drafts from the TikTok app. No real TikTok publishing is claimed.

## Audit checklist

- [ ] Verified domain + redirect URI + privacy/terms URLs
- [ ] Screencast: connect, schedule, inbox draft arrives, client publishes in app
- [ ] Direct Post demo with privacy selector and interaction settings
- [ ] Explain commercial-content disclosure handling if used

Research note: unaudited Direct Post is private-only with max 5 posting users/24h; use returned expires_in (docs conflict 2h vs 24h), refresh tokens rotate; query creator info before Direct Post, privacy manually selected with no default, brand toggles explicit; PULL_FROM_URL needs verified domain/prefix and no redirects.
