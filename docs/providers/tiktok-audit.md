# TikTok review + Direct Post audit pack

Prerequisites (owner/external): TikTok developer app, production domain,
privacy/terms URLs, app review for posting scopes, then the separate Direct
Post audit. Until the audit passes, `TIKTOK_DIRECT_POST_ENABLED=false` and
Postvera uses inbox upload: the video arrives as a draft in the client's
TikTok inbox (`sent_to_inbox`, explicitly not "published") and the client
posts from the TikTok app.

Scopes requested: `user.info.basic`, `user.info.profile`, `video.upload`,
`video.publish`. Note `video.publish` is requested at connect time even in
inbox-only mode so clients do not need to reconnect after the audit; state
this in the review justification, or split scopes if reviewers object.

Audit screencast script: sign in -> client workspace -> Connect TikTok (OAuth)
-> composer TikTok variant with privacy + brand/AIGC disclosure toggles ->
schedule -> publishing monitor shows `sent_to_inbox` (pre-audit) -> client
TikTok inbox draft -> publish in app. Post-audit, repeat showing direct
publish status.

Checklist: domain verification, redirect URI exact match
(`/api/postvera/oauth/tiktok/callback`), privacy/terms live, test account
ready, disclosure toggles visible in UI, no watermark/engagement bait.
