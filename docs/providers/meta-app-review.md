# Meta App Review submission pack

Prerequisites (owner/external): Meta developer app, Business Verification with
OmniScope legal documents, production domain with HTTPS, privacy/terms/data
deletion URLs live (see environment.md for exact paths).

Scopes requested: `pages_show_list`, `pages_manage_posts`,
`pages_read_engagement`, `instagram_basic`, `instagram_content_publish`,
`pages_read_user_content`. Each maps to: list the client's Pages, publish
scheduled Page posts, read engagement for status, identify the linked
Instagram professional account, publish Instagram media, read Page content to
reconcile publish results. No ads, messaging, or personal-profile scopes.

Reviewer test instructions: create a test agency account, create a client
workspace, connect the supplied test Facebook Page + Instagram professional
account via OAuth, create one master content item with Facebook + Instagram
variants, schedule it in Direct mode, show per-platform status in the
publishing monitor, disconnect the account in Settings, export workspace data.

Screencast script (2-3 min, no real client data): sign in -> client workspace
-> Connect Facebook (OAuth consent, Page picker) -> Connect Instagram ->
composer with both variants -> schedule -> calendar -> publishing monitor
status -> disconnect + export. Narrate that approval is optional and Direct
is the default.

Data deletion: configure the callback URL
`https://<domain>/api/postvera/meta/data-deletion` in the Meta app. It
verifies the signed request, deletes tokens and Meta-derived data, and
returns `{url, confirmation_code}`; the status page is
`https://<domain>/en/data-deletion/` (Bangla unprefixed). See
docs/legal/data-retention-and-deletion.md. Reviewer flow addition: remove
the app from the test Facebook account, then show the confirmation-code
status page reporting completed and the connection revoked in Settings.

Known gaps before submission: 1024px app icon + reviewer screenshots to
capture from the deployed build; deauthorize callback decision; token-expiry
ops are manual health checks for pilot.
