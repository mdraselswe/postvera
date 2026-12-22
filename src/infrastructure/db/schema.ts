import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * PostgreSQL schema. Better Auth owns user/session/account/verification and
 * organization/member/invitation; Postvera domain tables are prefixed
 * `postvera_` and always carry organization/workspace scope where relevant.
 * IDs are text so Better Auth and domain IDs share one format.
 */

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();

// --- Better Auth core ---
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
  },
  (table) => [index("session_user_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_idx").on(table.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// --- Better Auth organization plugin ---
export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  metadata: text("metadata"),
  createdAt: createdAt(),
  updatedAt: ts("updated_at"),
});

export const member = pgTable(
  "member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("member_org_user_unique").on(table.organizationId, table.userId),
    index("member_user_idx").on(table.userId),
  ],
);

export const invitation = pgTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull(),
    status: text("status").notNull().default("pending"),
    expiresAt: ts("expires_at"),
    createdAt: createdAt(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("invitation_org_email_idx").on(table.organizationId, table.email)],
);

// --- Postvera tenancy ---
export const postveraOrganizations = pgTable("postvera_organizations", {
  id: text("id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // agency | business
  plan: text("plan").notNull().default("starter"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Optimistic-concurrency revision for the whole organization aggregate.
 * Every aggregate persist compare-and-swaps this row inside its transaction;
 * every direct writer of aggregate rows (invitation accept, data deletion,
 * worker claim/outbox) bumps it first in its transaction, which also makes
 * the row the per-organization writer lock. See docs/adr/0009.
 */
export const postveraAggregateRevisions = pgTable("postvera_aggregate_revisions", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  revision: bigint("revision", { mode: "number" }).notNull().default(1),
  updatedAt: updatedAt(),
});

export const postveraWorkspaces = pgTable(
  "postvera_workspaces",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    industry: text("industry").notNull().default(""),
    country: text("country").notNull().default("BD"),
    timezone: text("timezone").notNull().default("Asia/Dhaka"),
    locale: text("locale").notNull().default("bn"),
    approvalMode: text("approval_mode").notNull().default("direct"),
    paused: boolean("paused").notNull().default(false),
    onboardingStep: integer("onboarding_step").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("workspace_org_slug_unique").on(table.organizationId, table.slug),
    index("workspace_org_idx").on(table.organizationId),
  ],
);

export const postveraWorkspaceMembers = pgTable(
  "postvera_workspace_members",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    email: text("email").notNull(),
    name: text("name").notNull().default(""),
    role: text("role").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("workspace_member_unique").on(table.workspaceId, table.userId),
    index("workspace_member_user_idx").on(table.userId),
    index("workspace_member_org_idx").on(table.organizationId),
  ],
);

export const postveraInvitations = pgTable(
  "postvera_invitations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id"),
    email: text("email").notNull(),
    role: text("role").notNull(),
    status: text("status").notNull().default("pending"),
    // SHA-256 of the single-use accept token; plaintext is never stored.
    tokenHash: text("token_hash").notNull(),
    invitedBy: text("invited_by"),
    deliveryStatus: text("delivery_status").notNull().default("pending"),
    deliveryProvider: text("delivery_provider"),
    deliveryErrorCode: text("delivery_error_code"),
    lastSentAt: ts("last_sent_at"),
    acceptedAt: ts("accepted_at"),
    acceptedByUserId: text("accepted_by_user_id"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("postvera_invitation_email_idx").on(table.email),
    uniqueIndex("postvera_invitation_token_hash_unique").on(table.tokenHash),
    index("postvera_invitation_org_status_idx").on(table.organizationId, table.status),
  ],
);

export const postveraBrandKits = pgTable("postvera_brand_kits", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
  logoMediaId: text("logo_media_id"),
  primaryColor: text("primary_color").notNull().default("#6D4AFF"),
  tone: text("tone").notNull().default(""),
  dos: text("dos").notNull().default(""),
  donts: text("donts").notNull().default(""),
  hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
  updatedAt: updatedAt(),
});

export const postveraPlanLimits = pgTable("postvera_plan_limits", {
  organizationId: text("organization_id").primaryKey(),
  plan: text("plan").notNull(),
  maxWorkspaces: integer("max_workspaces").notNull(),
  maxSocialAccounts: integer("max_social_accounts").notNull(),
  maxTeamMembers: integer("max_team_members").notNull(),
  maxStorageBytes: bigint("max_storage_bytes", { mode: "number" }).notNull(),
  maxMonthlyContents: integer("max_monthly_contents").notNull(),
  updatedAt: updatedAt(),
});

export const postveraAuditLogs = pgTable(
  "postvera_audit_logs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id"),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, string | number | boolean | null>>()
      .notNull()
      .default({}),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_org_created_idx").on(table.organizationId, table.createdAt),
    index("audit_workspace_idx").on(table.workspaceId),
  ],
);

// --- Phase 2: media, content, packages ---
export const postveraMediaAssets = pgTable(
  "postvera_media_assets",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
    uploaderId: text("uploader_id").notNull(),
    source: text("source").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    storageKey: text("storage_key").notNull(),
    checksum: text("checksum"),
    width: integer("width"),
    height: integer("height"),
    durationSeconds: integer("duration_seconds"),
    status: text("status").notNull().default("uploading"),
    note: text("note").notNull().default(""),
    linkedFromId: text("linked_from_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("media_workspace_status_idx").on(table.workspaceId, table.status),
    uniqueIndex("media_storage_key_unique").on(table.storageKey),
  ],
);

export const postveraMediaVariants = pgTable(
  "postvera_media_variants",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    mediaId: text("media_id")
      .notNull()
      .references(() => postveraMediaAssets.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // thumbnail | crop | compressed | cover
    storageKey: text("storage_key").notNull(),
    width: integer("width"),
    height: integer("height"),
    createdAt: createdAt(),
  },
  (table) => [index("media_variant_media_idx").on(table.mediaId)],
);

export const postveraPackagePeriods = pgTable(
  "postvera_package_periods",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    quotaTotal: integer("quota_total").notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("package_workspace_idx").on(table.workspaceId)],
);

export const postveraContents = pgTable(
  "postvera_contents",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    internalNote: text("internal_note").notNull().default(""),
    status: text("status").notNull().default("draft"),
    approvalMode: text("approval_mode").notNull().default("direct"),
    version: integer("version").notNull().default(1),
    approvedVersion: integer("approved_version"),
    packagePeriodId: text("package_period_id"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("content_workspace_status_idx").on(table.workspaceId, table.status)],
);

export const postveraContentVariants = pgTable(
  "postvera_content_variants",
  {
    id: text("id").primaryKey(),
    contentId: text("content_id")
      .notNull()
      .references(() => postveraContents.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id").notNull(),
    platform: text("platform").notNull(),
    socialConnectionId: text("social_connection_id"),
    caption: text("caption").notNull().default(""),
    hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
    firstComment: text("first_comment").notNull().default(""),
    coverMediaId: text("cover_media_id"),
    scheduledAtUtc: ts("scheduled_at_utc"),
    timezone: text("timezone").notNull().default("Asia/Dhaka"),
    options: jsonb("options").$type<Record<string, string | boolean>>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("variant_content_platform_unique").on(table.contentId, table.platform),
    index("variant_workspace_idx").on(table.workspaceId),
  ],
);

export const postveraContentVariantMedia = pgTable(
  "postvera_content_variant_media",
  {
    variantId: text("variant_id")
      .notNull()
      .references(() => postveraContentVariants.id, { onDelete: "cascade" }),
    mediaId: text("media_id")
      .notNull()
      .references(() => postveraMediaAssets.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (table) => [uniqueIndex("variant_media_unique").on(table.variantId, table.mediaId)],
);

export const postveraQuotaLedger = pgTable(
  "postvera_quota_ledger",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    packagePeriodId: text("package_period_id").notNull(),
    contentId: text("content_id").notNull(),
    type: text("type").notNull(), // reserve | consume | release | override
    amount: integer("amount").notNull().default(1),
    note: text("note").notNull().default(""),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("quota_period_idx").on(table.packagePeriodId),
    index("quota_content_idx").on(table.contentId),
  ],
);

// --- Phase 3: calendar, approval, publications ---
export const postveraPublications = pgTable(
  "postvera_publications",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    contentId: text("content_id")
      .notNull()
      .references(() => postveraContents.id, { onDelete: "cascade" }),
    variantId: text("variant_id")
      .notNull()
      .references(() => postveraContentVariants.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    socialConnectionId: text("social_connection_id"),
    status: text("status").notNull().default("scheduled"),
    scheduledAtUtc: ts("scheduled_at_utc").notNull(),
    timezone: text("timezone").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    externalPostId: text("external_post_id"),
    externalUrl: text("external_url"),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextRetryAtUtc: ts("next_retry_at_utc"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("publication_idempotency_unique").on(table.idempotencyKey),
    index("publication_due_idx").on(table.status, table.scheduledAtUtc),
    index("publication_workspace_idx").on(table.workspaceId),
  ],
);

export const postveraComments = pgTable(
  "postvera_comments",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    contentId: text("content_id")
      .notNull()
      .references(() => postveraContents.id, { onDelete: "cascade" }),
    authorId: text("author_id").notNull(),
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    kind: text("kind").notNull().default("comment"),
    createdAt: createdAt(),
  },
  (table) => [index("comment_content_idx").on(table.contentId)],
);

export const postveraContentVersions = pgTable(
  "postvera_content_versions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    contentId: text("content_id").notNull(),
    version: integer("version").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("content_version_unique").on(table.contentId, table.version)],
);

export const postveraPostingSlots = pgTable(
  "postvera_posting_slots",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    weekday: integer("weekday").notNull(),
    localTime: text("local_time").notNull(),
    platforms: jsonb("platforms").$type<string[]>().notNull().default([]),
    label: text("label").notNull().default(""),
  },
  (table) => [index("posting_slot_workspace_idx").on(table.workspaceId)],
);

export const postveraNotifications = pgTable(
  "postvera_notifications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id"),
    workspaceId: text("workspace_id"),
    userId: text("user_id"),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    readAt: ts("read_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index("notification_user_idx").on(table.userId, table.createdAt),
    index("notification_workspace_idx").on(table.workspaceId, table.createdAt),
    index("notification_org_idx").on(table.organizationId, table.createdAt),
  ],
);

/** Per-user read receipts for notifications (workspace notices are shared). */
export const postveraNotificationReads = pgTable(
  "postvera_notification_reads",
  {
    notificationId: text("notification_id")
      .notNull()
      .references(() => postveraNotifications.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    readAt: ts("read_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.notificationId, table.userId] }),
    index("notification_read_user_idx").on(table.userId),
  ],
);

export const postveraOutboxEvents = pgTable(
  "postvera_outbox_events",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    status: text("status").notNull().default("pending"),
    createdAt: createdAt(),
    dispatchedAt: ts("dispatched_at"),
  },
  (table) => [index("outbox_status_idx").on(table.status, table.createdAt)],
);

// --- Phase 4: publication attempts ---
export const postveraPublicationAttempts = pgTable(
  "postvera_publication_attempts",
  {
    id: text("id").primaryKey(),
    publicationId: text("publication_id")
      .notNull()
      .references(() => postveraPublications.id, { onDelete: "cascade" }),
    workspaceId: text("workspace_id").notNull(),
    attemptNumber: integer("attempt_number").notNull(),
    status: text("status").notNull(),
    providerRequestId: text("provider_request_id"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    retryable: boolean("retryable").notNull().default(false),
    startedAt: ts("started_at").notNull(),
    finishedAt: ts("finished_at"),
  },
  (table) => [
    uniqueIndex("attempt_publication_number_unique").on(table.publicationId, table.attemptNumber),
    index("attempt_workspace_idx").on(table.workspaceId),
  ],
);

// --- Phase 5/6: social connections and encrypted credentials ---
export const postveraSocialConnections = pgTable(
  "postvera_social_connections",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => postveraWorkspaces.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    externalAccountId: text("external_account_id").notNull(),
    // HMAC-SHA256 (keyed by META_APP_SECRET, domain-separated) of the Meta
    // app-scoped user id that granted access. externalAccountId is the
    // Page/Instagram id, NOT the user id, so the data-deletion callback
    // locates connections by this hash. The raw Meta user id is never
    // stored. Null for fake/TikTok and for Meta connections created before
    // this column existed (those must reconnect to become deletable by
    // callback; see docs/legal/data-retention-and-deletion.md).
    providerUserIdHash: text("provider_user_id_hash"),
    displayName: text("display_name").notNull(),
    username: text("username"),
    avatarUrl: text("avatar_url"),
    status: text("status").notNull().default("connected"),
    scopes: jsonb("scopes").$type<string[]>().notNull().default([]),
    tokenExpiresAt: ts("token_expires_at"),
    lastHealthCheckAt: ts("last_health_check_at"),
    mode: text("mode").notNull().default("fake"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("connection_workspace_platform_account_unique").on(
      table.workspaceId,
      table.platform,
      table.externalAccountId,
    ),
    index("connection_workspace_idx").on(table.workspaceId),
    index("connection_provider_user_idx").on(table.providerUserIdHash),
  ],
);

export const postveraSocialCredentials = pgTable("postvera_social_credentials", {
  connectionId: text("connection_id")
    .primaryKey()
    .references(() => postveraSocialConnections.id, { onDelete: "cascade" }),
  workspaceId: text("workspace_id").notNull(),
  encryptedAccessToken: text("encrypted_access_token").notNull(),
  encryptedRefreshToken: text("encrypted_refresh_token"),
  encryptionKeyVersion: integer("encryption_key_version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const postveraOauthStates = pgTable(
  "postvera_oauth_states",
  {
    id: text("id").primaryKey(),
    stateHash: text("state_hash").notNull().unique(),
    organizationId: text("organization_id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    userId: text("user_id").notNull(),
    platform: text("platform").notNull(),
    redirectTo: text("redirect_to"),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (table) => [index("oauth_state_expiry_idx").on(table.expiresAt)],
);

export const postveraConnectionEvents = pgTable(
  "postvera_connection_events",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
    connectionId: text("connection_id"),
    platform: text("platform").notNull(),
    event: text("event").notNull(),
    detail: text("detail").notNull().default(""),
    createdAt: createdAt(),
  },
  (table) => [index("connection_event_workspace_idx").on(table.workspaceId)],
);

// --- Data deletion requests (Meta callback + user account deletion) ---
export const postveraDataDeletionRequests = pgTable(
  "postvera_data_deletion_requests",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(), // meta | user
    // Meta: HMAC of the app-scoped user id (same value as
    // postvera_social_connections.provider_user_id_hash). User: SHA-256 of
    // the Postvera user id. Raw provider/user ids are not kept here.
    subjectHash: text("subject_hash").notNull(),
    // Idempotency discriminator: Meta signed_request issued_at (or payload
    // hash when absent), "account" for user deletion. A Meta retry of the
    // same event collides and returns the original confirmation code; a
    // genuinely new deletion after reconnecting has a new issued_at and
    // executes again.
    sourceKey: text("source_key").notNull(),
    // SHA-256 of the confirmation code. The code itself is derived by HMAC
    // from the app secret + subject + source, so it is unguessable, never
    // stored in plaintext, and a repeated callback re-derives the same code.
    confirmationCodeHash: text("confirmation_code_hash").notNull(),
    status: text("status").notNull().default("pending"), // pending | processing | completed | failed | cancelled
    // User deletion only: the account to delete at execution time. Cleared
    // when execution completes. Always null for Meta requests.
    userId: text("user_id"),
    // Generic aggregate counts only (connections, credentials, ...). No
    // names, emails, external ids or other personal data.
    counts: jsonb("counts").$type<Record<string, number>>().notNull().default({}),
    errorCode: text("error_code"),
    attempts: integer("attempts").notNull().default(0),
    requestedAt: ts("requested_at").notNull().defaultNow(),
    scheduledFor: ts("scheduled_for"),
    completedAt: ts("completed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("deletion_request_subject_unique").on(table.kind, table.subjectHash, table.sourceKey),
    uniqueIndex("deletion_request_code_unique").on(table.confirmationCodeHash),
    index("deletion_request_status_idx").on(table.status, table.scheduledFor),
    index("deletion_request_user_idx").on(table.userId),
  ],
);
