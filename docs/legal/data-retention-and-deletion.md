# Data retention and deletion

Implemented behaviour (pre-launch legal review still applies to wording,
entity/contact details and retention periods — see launch-checklist.md).

## Meta data-deletion callback

- Endpoint: `POST /api/postvera/meta/data-deletion` (configure this URL in
  the Meta app). It verifies the `signed_request` HMAC-SHA256 signature
  (timing-safe), the `algorithm` field when present, and `issued_at`
  freshness (last 7 days, 5-minute clock skew). That window absorbs Meta
  retries while making a captured signed request useless against a later
  reconnect. Missing app secret or database returns 503 — the callback
  never acknowledges a deletion it cannot perform.
- Connections store only an HMAC hash of the granting Meta app-scoped user
  id (`provider_user_id_hash`, keyed by the app secret). The raw id is
  never stored or logged. `external_account_id` remains the Page/Instagram
  id. Meta connections created before this column existed have a null hash
  and must reconnect once to become callback-deletable; no production Meta
  connections exist yet, so this is a reconnect note, not a data loss.
  Rotating `META_APP_SECRET` orphans existing hashes the same way —
  reconnect after rotation.
- Execution is one transaction keyed by a unique
  `(kind, subject_hash, source_key)` deletion-request row, where
  `source_key` is the signed request's `issued_at`. Concurrent or retried
  callbacks for the same event return the same confirmation code and do
  not re-delete; a genuinely new deletion after reconnecting has a new
  `issued_at` and executes again.
- What is deleted/scrubbed for every matching Facebook/Instagram
  connection (fake/TikTok connections are untouched):
  - encrypted credentials are deleted;
  - the connection is tombstoned: status `revoked`, display name replaced,
    username/avatar/scopes/token expiry/provider hash cleared, external id
    replaced with a non-reversible placeholder. Tombstones (plus aggregate
    persist guards) stop a stale in-memory state write from resurrecting
    the connection; reconnecting creates a fresh row;
  - connection events are deleted; expired OAuth states are purged
    (states carry no Meta user id and live 10 minutes);
  - unpublished publications (scheduled/queued/waiting/paused/held/failed/
    in-flight) are cancelled and unlinked so they can never publish, and
    their pending outbox events are deleted. A post already in flight to
    Meta at that moment may still appear on Meta — we keep no record of
    its external id;
  - published history keeps platform + timestamps for quota/audit, with
    external post id/URL and the connection link removed; publication
    attempts lose provider request ids and error messages;
  - Meta-related workspace notifications are scrubbed to a generic title;
  - Better Auth social-login accounts for that Meta user are deleted if
    any exist (no social login is configured today).
- Retained: the deletion-request record (subject hash, status, timestamps,
  generic counts — no names/emails/external ids), per-organization audit
  entries with counts and a subject-hash prefix, internal comments and
  client content (not Meta-derived; Postvera ingests no Meta comments).
- Response is Meta's required JSON `{ url, confirmation_code }`. The code
  is HMAC-derived (unguessable, re-derivable on retry); only its SHA-256
  hash is stored. `GET /api/postvera/data-deletion/status?code=…` and the
  `/data-deletion` page (bn/en) show only status, timestamps and counts.

## User account deletion

- Settings → Delete account (authenticated; disabled in demo mode).
  Export links first (account export + per-workspace exports, token-free).
  Confirmation is typed account email plus password when a credential
  account exists (verified against Better Auth's stored hash).
- Default: scheduled after a 7-day grace period, cancellable in Settings,
  executed by the worker sweep. The user may choose immediate execution;
  a platform admin may execute a pending request early
  (`POST /api/postvera/account/deletion` `{action:"execute",requestId}`).
- Guard: a sole owner of an organization with other members is blocked
  (transfer ownership or remove members first), checked both at request
  and at execution time.
- Execution deletes sessions, credential/social accounts and the user row;
  removes organization memberships; revokes + scrubs workspace memberships;
  anonymizes attribution (comments, content/media/quota/version creators,
  audit actor) to a deleted-user tombstone; deletes the user's
  notifications, OAuth states, pending invitations to their email and
  verification rows. Shared organization/client records are preserved.
- A sole owner who is also the sole member deletes the organization, its
  workspaces and all workspace data (including social credentials and
  media objects, best-effort after commit) with the account.
- Retained: the generic deletion-request record (user id cleared on
  completion) and anonymized audit entries in surviving organizations.

## Runbook notes

- A failed Meta callback rolls back entirely; Meta's retry starts clean.
  Check `postvera_data_deletion_requests` by status for stuck `failed`
  user deletions (generic `error_code`, e.g. `sole_owner_blocked`).
- Worker must be running for grace-period deletions to execute; the sweep
  runs every 30 seconds with publishing. Monitor worker liveness as usual.
- Backups: deletion does not rewrite existing backups; they age out per
  the backup retention policy (owner decision, launch checklist).
