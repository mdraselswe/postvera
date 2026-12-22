export const PLATFORMS = ["facebook", "instagram", "tiktok"] as const;
export type Platform = (typeof PLATFORMS)[number];

export type OrganizationType = "agency" | "business";
export type ApprovalMode = "direct" | "approval" | "notify";

export type PostveraRole =
  | "platform_admin"
  | "agency_owner"
  | "agency_manager"
  | "content_creator"
  | "client_owner"
  | "client_approver"
  | "client_viewer"
  | "business_owner";

export type Permission =
  | "organization.manage"
  | "workspace.create"
  | "workspace.view"
  | "workspace.manage"
  | "member.invite"
  | "member.manage"
  | "social.connect"
  | "social.disconnect"
  | "media.upload"
  | "media.manage"
  | "content.create"
  | "content.edit"
  | "content.schedule"
  | "content.publish"
  | "content.approve"
  | "content.comment"
  | "quota.manage"
  | "quota.override"
  | "publishing.retry"
  | "publishing.pause"
  | "data.export"
  | "admin.support";

export interface ActorContext {
  userId: string;
  email: string;
  name: string;
  organizationId: string;
  organizationType: OrganizationType;
  role: PostveraRole;
  /** Empty means organization-wide access for owners/admins only. */
  workspaceIds: readonly string[];
  /**
   * True when the actor's organization membership itself is org-wide
   * (owner, platform admin, or an org-wide manager). A workspace-scoped
   * manager/creator/client has this false even if their role name matches.
   */
  orgWide?: boolean;
  /** Per-workspace role overrides; prevents a role in one client leaking to another. */
  workspaceRoles?: Readonly<Record<string, PostveraRole>>;
  demo: boolean;
}

export type ContentStatus =
  | "idea"
  | "draft"
  | "internal_ready"
  | "waiting_approval"
  | "changes_requested"
  | "scheduled"
  | "partially_published"
  | "published"
  | "failed"
  | "held"
  | "paused"
  | "archived";

export type PublicationStatus =
  | "draft"
  | "waiting_approval"
  | "scheduled"
  | "queued"
  | "publishing"
  | "processing"
  | "published"
  | "sent_to_inbox"
  | "failed"
  | "held"
  | "paused"
  | "cancelled";

export type ConnectionStatus =
  "connected" | "expiring" | "disconnected" | "revoked" | "error" | "needs_reconnect";

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  plan: string;
  createdAt: string;
}

export interface WorkspaceRecord {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  industry: string;
  country: string;
  timezone: string;
  locale: "bn" | "en";
  approvalMode: ApprovalMode;
  paused: boolean;
  onboardingStep: number;
  createdAt: string;
}

export interface MemberRecord {
  id: string;
  organizationId: string;
  workspaceId: string | null;
  userId: string;
  email: string;
  name: string;
  role: PostveraRole;
  status: "active" | "invited" | "revoked";
  createdAt: string;
}

export type InvitationDeliveryStatus = "pending" | "sent" | "failed" | "not_configured" | "local_outbox";

export interface InvitationRecord {
  id: string;
  organizationId: string;
  workspaceId: string | null;
  email: string;
  role: PostveraRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  /**
   * SHA-256 hash of the single-use accept token. Server-internal only:
   * scopedState strips it, so it never reaches the browser or exports.
   * The plaintext token exists only in the invitation email (or the
   * clearly-labelled local dev outbox link returned once to the inviter).
   */
  tokenHash?: string;
  invitedBy: string | null;
  deliveryStatus: InvitationDeliveryStatus;
  deliveryProvider: "resend" | "unconfigured" | "local_outbox" | null;
  deliveryErrorCode: string | null;
  lastSentAt: string | null;
  acceptedAt: string | null;
  acceptedByUserId: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface BrandKitRecord {
  workspaceId: string;
  logoMediaId: string | null;
  primaryColor: string;
  tone: string;
  dos: string;
  donts: string;
  hashtags: string[];
}

export interface SocialConnectionRecord {
  id: string;
  workspaceId: string;
  platform: Platform;
  externalAccountId: string;
  /**
   * Server-internal HMAC of the granting Meta app-scoped user id (see
   * schema). scopedState strips it; it never reaches the browser/export.
   */
  providerUserIdHash?: string | null;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  status: ConnectionStatus;
  scopes: string[];
  tokenExpiresAt: string | null;
  lastHealthCheckAt: string | null;
  mode: "fake" | "meta" | "tiktok_inbox" | "tiktok_direct";
  createdAt: string;
}

export type MediaSource = "client_raw" | "agency_final" | "imported";
export type MediaStatus = "uploading" | "processing" | "ready" | "failed" | "archived";

export interface MediaRecord {
  id: string;
  workspaceId: string;
  uploaderId: string;
  source: MediaSource;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  checksum: string | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  status: MediaStatus;
  note: string;
  linkedFromId: string | null;
  createdAt: string;
}

export interface ContentRecord {
  id: string;
  workspaceId: string;
  title: string;
  internalNote: string;
  status: ContentStatus;
  approvalMode: ApprovalMode;
  version: number;
  approvedVersion: number | null;
  packagePeriodId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContentVariantRecord {
  id: string;
  contentId: string;
  workspaceId: string;
  platform: Platform;
  socialConnectionId: string | null;
  caption: string;
  hashtags: string[];
  firstComment: string;
  mediaIds: string[];
  coverMediaId: string | null;
  scheduledAtUtc: string | null;
  timezone: string;
  options: Record<string, string | boolean>;
}

export interface PublicationRecord {
  id: string;
  workspaceId: string;
  contentId: string;
  variantId: string;
  platform: Platform;
  socialConnectionId: string | null;
  status: PublicationStatus;
  scheduledAtUtc: string;
  timezone: string;
  idempotencyKey: string;
  externalPostId: string | null;
  externalUrl: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  attemptCount: number;
  nextRetryAtUtc: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicationAttemptRecord {
  id: string;
  publicationId: string;
  workspaceId: string;
  attemptNumber: number;
  status: "started" | "published" | "processing" | "sent_to_inbox" | "failed" | "uncertain";
  providerRequestId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  retryable: boolean;
  startedAt: string;
  finishedAt: string | null;
}

export interface CommentRecord {
  id: string;
  workspaceId: string;
  contentId: string;
  authorId: string;
  authorName: string;
  body: string;
  kind: "comment" | "changes_requested" | "approved" | "rejected";
  createdAt: string;
}

export interface PackagePeriodRecord {
  id: string;
  workspaceId: string;
  label: string;
  startsAt: string;
  endsAt: string;
  quotaTotal: number;
}

export type QuotaEntryType = "reserve" | "consume" | "release" | "override";
export interface QuotaLedgerRecord {
  id: string;
  workspaceId: string;
  packagePeriodId: string;
  contentId: string;
  type: QuotaEntryType;
  amount: number;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface PostingSlotRecord {
  id: string;
  workspaceId: string;
  weekday: number; // 0 Sunday .. 6 Saturday, workspace-local
  localTime: string; // HH:mm
  platforms: Platform[];
  label: string;
}

export interface NotificationRecord {
  id: string;
  /** Owning organization; null only for legacy rows scoped by workspace/user. */
  organizationId: string | null;
  workspaceId: string | null;
  /** Personal notification when set: visible to that user only. */
  userId: string | null;
  kind: string;
  title: string;
  body: string;
  /**
   * Legacy/shared read marker. scopedState resolves the per-actor read
   * state from notificationReads; this field only counts when it was set
   * by a scrub (data deletion) or on a personal notification.
   */
  readAt: string | null;
  createdAt: string;
}

/** Per-user read receipt: one user reading never hides it for others. */
export interface NotificationReadRecord {
  notificationId: string;
  userId: string;
  readAt: string;
}

export interface AuditRecord {
  id: string;
  organizationId: string;
  workspaceId: string | null;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface OutboxRecord {
  id: string;
  workspaceId: string;
  type: string;
  payload: Record<string, string | number | boolean | null>;
  status: "pending" | "dispatched" | "failed";
  createdAt: string;
}

export interface PlanLimitRecord {
  organizationId: string;
  plan: string;
  maxWorkspaces: number;
  maxSocialAccounts: number;
  maxTeamMembers: number;
  maxStorageBytes: number;
  maxMonthlyContents: number;
}

export interface PostveraState {
  organizations: OrganizationRecord[];
  workspaces: WorkspaceRecord[];
  members: MemberRecord[];
  invitations: InvitationRecord[];
  brandKits: BrandKitRecord[];
  connections: SocialConnectionRecord[];
  media: MediaRecord[];
  contents: ContentRecord[];
  variants: ContentVariantRecord[];
  publications: PublicationRecord[];
  attempts: PublicationAttemptRecord[];
  comments: CommentRecord[];
  packagePeriods: PackagePeriodRecord[];
  quotaLedger: QuotaLedgerRecord[];
  postingSlots: PostingSlotRecord[];
  notifications: NotificationRecord[];
  notificationReads: NotificationReadRecord[];
  auditLogs: AuditRecord[];
  outbox: OutboxRecord[];
  planLimits: PlanLimitRecord[];
}
