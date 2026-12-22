# Phase 2 — Media and content core

- R2/S3 presigned direct upload (`/api/postvera/uploads/presign`); local
  signed-upload fallback only for local/demo. Bucket stays private; downloads
  use short-lived signed URLs.
- Raw Media Inbox vs agency-final library, linked raw→final, archive,
  mime/size validation, storage plan limit, ready-state gate for composer.
- Image metadata via Sharp on completion (local); worker processing hook for
  R2 thumbnails/variants is Phase 4. Video duration/dimension fields are
  captured from client/worker metadata.
- Master content with Facebook/Instagram/TikTok variants, copy-to-all,
  per-variant caption/hashtags/media/cover/options, clone, preview cards.
- Brand kit (Phase 1) + package periods + quota ledger. One master content
  counts once; reserve/consume/release/override are ledger entries.
- DB tables: media assets/variants, contents, variants, variant-media join,
  package periods, quota ledger (migration 0001).

External verification pending: real R2 bucket credentials, browser direct
upload against R2, FFmpeg video processing in worker.
