import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { isDemoMode, serverEnv } from "@/config/env";
import {
  canViewInvitation,
  isOrgWideActor,
  PostveraError,
  requirePermission,
} from "@/domain/postvera/permissions";
import type {
  ActorContext,
  ApprovalMode,
  OrganizationType,
  PostveraRole,
  PostveraState,
} from "@/domain/postvera/types";
import { getDb, schema, type PostveraDb } from "@/infrastructure/db/client";
import { createDemoState, DEMO_ACTORS } from "./seed";

/**
 * Whole-aggregate optimistic concurrency (docs/adr/0009). The organization
 * aggregate is loaded, mutated in memory and persisted as scoped upserts, so
 * every persist compare-and-swaps the organization's revision row first,
 * inside the same transaction: a writer based on a stale revision gets a
 * 409 `state_conflict` and writes nothing, instead of silently overwriting
 * a concurrent edit/schedule/approval/worker update. Direct writers of
 * aggregate rows bump the revision first in their transaction (see
 * bumpAggregateRevision), which also serializes them against persists.
 */
export const STATE_CONFLICT_CODE = "state_conflict";

export function stateConflictError(): PostveraError {
  return new PostveraError(
    STATE_CONFLICT_CODE,
    "This data changed while you were working. Refresh and try again.",
    409,
  );
}

export function isStateConflict(error: unknown): boolean {
  return error instanceof PostveraError && error.code === STATE_CONFLICT_CODE;
}

export type DbTx = Parameters<Parameters<PostveraDb["transaction"]>[0]>[0];

/**
 * Bump an organization's aggregate revision inside a direct writer's
 * transaction. Call this BEFORE touching any aggregate row: the revision
 * row lock then orders this writer against aggregate persists (which CAS
 * the same row first), so neither can clobber or resurrect the other's
 * rows and the lock order can never deadlock. Returns the new revision.
 */
export async function bumpAggregateRevision(tx: DbTx, organizationId: string): Promise<number> {
  const [row] = await tx
    .insert(schema.postveraAggregateRevisions)
    .values({ organizationId, revision: 1 })
    .onConflictDoUpdate({
      target: schema.postveraAggregateRevisions.organizationId,
      set: {
        revision: sql`${schema.postveraAggregateRevisions.revision} + 1`,
        updatedAt: new Date(),
      },
    })
    .returning({ revision: schema.postveraAggregateRevisions.revision });
  if (!row) throw stateConflictError();
  return row.revision;
}

/** Bump several organizations in sorted order (deadlock-free lock order). */
export async function bumpAggregateRevisions(tx: DbTx, organizationIds: Iterable<string>): Promise<void> {
  for (const organizationId of [...new Set(organizationIds)].sort()) {
    await bumpAggregateRevision(tx, organizationId);
  }
}

export const id = (prefix: string) => `${prefix}-${randomUUID()}`;
export const nowIso = () => new Date().toISOString();
export const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "workspace";
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

// Demo state lives in-process only. It is never used outside local demo mode.
// It mirrors the DB aggregate contract: loads hand out a clone, persists
// compare-and-swap a revision counter and replace the stored state, so two
// concurrent demo requests based on the same revision behave exactly like
// DB mode (one wins, the other gets state_conflict, nothing half-applies).
// The demo aggregate spans every demo organization in one object, so its
// revision is a single counter rather than per-organization.
const globalDemo = globalThis as typeof globalThis & {
  __postveraDemoState?: PostveraState;
  __postveraDemoRevision?: number;
};
export function demoState(): PostveraState {
  globalDemo.__postveraDemoState ??= createDemoState();
  return globalDemo.__postveraDemoState;
}
export function demoRevision(): number {
  globalDemo.__postveraDemoRevision ??= 1;
  return globalDemo.__postveraDemoRevision;
}
/** Direct demo writers (invitation accept) bump like DB direct writers. */
export function bumpDemoRevision(): number {
  globalDemo.__postveraDemoRevision = demoRevision() + 1;
  return globalDemo.__postveraDemoRevision;
}
export function resetDemoState(): PostveraState {
  globalDemo.__postveraDemoState = createDemoState();
  globalDemo.__postveraDemoRevision = 1;
  return globalDemo.__postveraDemoState;
}

export function demoActor(actorId: string | null): ActorContext {
  const actor = DEMO_ACTORS.find((item) => item.userId === actorId);
  if (actor) return actor;
  // Members created by accepting a demo invitation become switchable demo
  // actors, so the full invite → accept → work flow is usable locally.
  if (actorId) {
    const state = demoState();
    const rows = state.members.filter((item) => item.userId === actorId && item.status === "active");
    const first = rows[0];
    if (first) {
      const orgWideRow = rows.find((item) => item.workspaceId === null);
      const organization = state.organizations.find((item) => item.id === first.organizationId);
      return {
        userId: first.userId,
        email: first.email,
        name: first.name,
        organizationId: first.organizationId,
        organizationType: organization?.type ?? "agency",
        role: orgWideRow?.role ?? first.role,
        workspaceIds: rows.flatMap((item) => (item.workspaceId ? [item.workspaceId] : [])),
        workspaceRoles: Object.fromEntries(
          rows.flatMap((item) => (item.workspaceId ? [[item.workspaceId, item.role] as const] : [])),
        ),
        orgWide: Boolean(orgWideRow),
        demo: true,
      };
    }
  }
  const fallback = DEMO_ACTORS[0];
  if (!fallback) throw new PostveraError("unauthorized", "Demo actor missing", 401);
  return fallback;
}

export function audit(
  state: PostveraState,
  actor: ActorContext,
  action: string,
  entityType: string,
  entityId: string,
  workspaceId: string | null = null,
  metadata: Record<string, string | number | boolean | null> = {},
): void {
  state.auditLogs.unshift({
    id: id("audit"),
    organizationId: actor.organizationId,
    workspaceId,
    actorId: actor.userId,
    action,
    entityType,
    entityId,
    metadata,
    createdAt: nowIso(),
  });
}

export function notify(
  state: PostveraState,
  workspaceId: string | null,
  userId: string | null,
  kind: string,
  title: string,
  body: string,
  organizationId?: string | null,
): void {
  state.notifications.unshift({
    id: id("notification"),
    organizationId:
      organizationId ??
      state.workspaces.find((workspace) => workspace.id === workspaceId)?.organizationId ??
      null,
    workspaceId,
    userId,
    kind,
    title,
    body,
    readAt: null,
    createdAt: nowIso(),
  });
}

/**
 * Who may see a notification. Personal (userId set) is that user only —
 * never other workspace members. Workspace notifications go to everyone
 * who can see the workspace. Org-wide (no workspace, no user) goes to
 * org-wide actors of that organization only.
 */
export function isNotificationVisible(
  actor: ActorContext,
  notification: PostveraState["notifications"][number],
  visibleWorkspaceIds: ReadonlySet<string>,
): boolean {
  if (notification.organizationId && notification.organizationId !== actor.organizationId) {
    return notification.userId === actor.userId;
  }
  if (notification.userId) return notification.userId === actor.userId;
  if (notification.workspaceId) return visibleWorkspaceIds.has(notification.workspaceId);
  return Boolean(notification.organizationId) && isOrgWideActor(actor);
}

/** Mark notifications read for this actor only (per-user receipts). */
export function markNotificationsRead(
  state: PostveraState,
  actor: ActorContext,
  notificationId?: string,
): { marked: number } {
  const visibleIds = new Set(scopedState(state, actor).workspaces.map((workspace) => workspace.id));
  const targets = state.notifications.filter(
    (item) =>
      isNotificationVisible(actor, item, visibleIds) &&
      (notificationId === undefined || item.id === notificationId),
  );
  if (notificationId !== undefined && targets.length === 0) {
    throw new PostveraError("not_found", "Notification not found", 404);
  }
  let marked = 0;
  for (const target of targets) {
    if (
      state.notificationReads.some(
        (read) => read.notificationId === target.id && read.userId === actor.userId,
      )
    ) {
      continue;
    }
    state.notificationReads.push({
      notificationId: target.id,
      userId: actor.userId,
      readAt: nowIso(),
    });
    marked += 1;
  }
  return { marked };
}

/** Invitation copy safe to send to clients: token hash removed. */
export function stripInvitationTokenHash<T extends { tokenHash?: string }>(invitation: T): T {
  const copy = { ...invitation };
  delete copy.tokenHash;
  return copy;
}

/** Connection copy safe to send to clients: provider user hash removed. */
export function stripConnectionProviderHash<T extends { providerUserIdHash?: string | null }>(
  connection: T,
): T {
  const copy = { ...connection };
  delete copy.providerUserIdHash;
  return copy;
}

/** Filter a full state down to what the actor may see. Server-side always. */
export function scopedState(state: PostveraState, actor: ActorContext): PostveraState {
  const orgWorkspaces = state.workspaces.filter(
    (workspace) => workspace.organizationId === actor.organizationId,
  );
  const visible = orgWorkspaces.filter(
    (workspace) => isOrgWideActor(actor) || actor.workspaceIds.includes(workspace.id),
  );
  const visibleIds = new Set(visible.map((workspace) => workspace.id));
  const inScope = <T extends { workspaceId: string }>(rows: T[]) =>
    rows.filter((row) => visibleIds.has(row.workspaceId));
  return {
    organizations: state.organizations.filter((org) => org.id === actor.organizationId),
    workspaces: visible,
    members: state.members.filter(
      (member) =>
        member.organizationId === actor.organizationId &&
        (member.workspaceId === null || visibleIds.has(member.workspaceId)),
    ),
    // Invitations are manager-only data and the token hash never leaves
    // the server, even to the inviter.
    invitations: state.invitations
      .filter((invite) => canViewInvitation(actor, invite))
      .map(stripInvitationTokenHash),
    brandKits: inScope(state.brandKits),
    connections: inScope(state.connections).map(stripConnectionProviderHash),
    media: inScope(state.media),
    contents: inScope(state.contents),
    variants: inScope(state.variants),
    publications: inScope(state.publications),
    attempts: inScope(state.attempts),
    comments: inScope(state.comments),
    packagePeriods: inScope(state.packagePeriods),
    quotaLedger: inScope(state.quotaLedger),
    postingSlots: inScope(state.postingSlots),
    notifications: state.notifications
      .filter((item) => isNotificationVisible(actor, item, visibleIds))
      .map((item) => ({
        ...item,
        // Per-actor read state: own receipt wins; the shared readAt only
        // counts for personal rows or data-deletion scrubs.
        readAt:
          state.notificationReads.find(
            (read) => read.notificationId === item.id && read.userId === actor.userId,
          )?.readAt ?? (item.userId === null || item.userId === actor.userId ? item.readAt : null),
      })),
    notificationReads: state.notificationReads.filter(
      (read) =>
        read.userId === actor.userId &&
        state.notifications.some(
          (item) => item.id === read.notificationId && isNotificationVisible(actor, item, visibleIds),
        ),
    ),
    auditLogs: state.auditLogs.filter(
      (item) =>
        item.organizationId === actor.organizationId &&
        (item.workspaceId === null || visibleIds.has(item.workspaceId)),
    ),
    outbox: inScope(state.outbox),
    planLimits: state.planLimits.filter((item) => item.organizationId === actor.organizationId),
  };
}

const emptyState = (): PostveraState => ({
  organizations: [],
  workspaces: [],
  members: [],
  invitations: [],
  brandKits: [],
  connections: [],
  media: [],
  contents: [],
  variants: [],
  publications: [],
  attempts: [],
  comments: [],
  packagePeriods: [],
  quotaLedger: [],
  postingSlots: [],
  notifications: [],
  notificationReads: [],
  auditLogs: [],
  outbox: [],
  planLimits: [],
});

const iso = (value: Date | string | null) =>
  value instanceof Date ? value.toISOString() : (value ?? nowIso());

/** Load the actor organization's state from PostgreSQL. */
export async function loadDbState(actor: ActorContext): Promise<PostveraState> {
  const db = getDb();
  const state = emptyState();
  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.id, actor.organizationId));
  const [profile] = await db
    .select()
    .from(schema.postveraOrganizations)
    .where(eq(schema.postveraOrganizations.id, actor.organizationId));
  if (org) {
    state.organizations.push({
      id: org.id,
      name: org.name,
      slug: org.slug,
      type: (profile?.type as OrganizationType) ?? actor.organizationType,
      plan: profile?.plan ?? "starter",
      createdAt: iso(org.createdAt),
    });
  }
  const workspaces = await db
    .select()
    .from(schema.postveraWorkspaces)
    .where(eq(schema.postveraWorkspaces.organizationId, actor.organizationId));
  state.workspaces = workspaces.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    slug: row.slug,
    industry: row.industry,
    country: row.country,
    timezone: row.timezone,
    locale: row.locale === "en" ? "en" : "bn",
    approvalMode: row.approvalMode as ApprovalMode,
    paused: row.paused,
    onboardingStep: row.onboardingStep,
    createdAt: iso(row.createdAt),
  }));
  const workspaceIds = state.workspaces.map((workspace) => workspace.id);
  const members = await db
    .select()
    .from(schema.postveraWorkspaceMembers)
    .where(eq(schema.postveraWorkspaceMembers.organizationId, actor.organizationId));
  state.members = members.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    workspaceId: row.workspaceId,
    userId: row.userId,
    email: row.email,
    name: row.name,
    role: row.role as PostveraRole,
    status: row.status as "active" | "invited" | "revoked",
    createdAt: iso(row.createdAt),
  }));
  const invitations = await db
    .select()
    .from(schema.postveraInvitations)
    .where(eq(schema.postveraInvitations.organizationId, actor.organizationId));
  state.invitations = invitations.map((row) => ({
    id: row.id,
    organizationId: row.organizationId,
    workspaceId: row.workspaceId,
    email: row.email,
    role: row.role as PostveraRole,
    status: row.status as "pending" | "accepted" | "revoked" | "expired",
    tokenHash: row.tokenHash,
    invitedBy: row.invitedBy,
    deliveryStatus: row.deliveryStatus as PostveraState["invitations"][number]["deliveryStatus"],
    deliveryProvider: row.deliveryProvider as PostveraState["invitations"][number]["deliveryProvider"],
    deliveryErrorCode: row.deliveryErrorCode,
    lastSentAt: row.lastSentAt ? iso(row.lastSentAt) : null,
    acceptedAt: row.acceptedAt ? iso(row.acceptedAt) : null,
    acceptedByUserId: row.acceptedByUserId,
    expiresAt: iso(row.expiresAt),
    createdAt: iso(row.createdAt),
  }));
  if (workspaceIds.length > 0) {
    const brandKits = await db
      .select()
      .from(schema.postveraBrandKits)
      .where(inArray(schema.postveraBrandKits.workspaceId, workspaceIds));
    state.brandKits = brandKits.map((row) => ({
      workspaceId: row.workspaceId,
      logoMediaId: row.logoMediaId,
      primaryColor: row.primaryColor,
      tone: row.tone,
      dos: row.dos,
      donts: row.donts,
      hashtags: row.hashtags,
    }));
  }
  if (workspaceIds.length > 0) {
    const media = await db
      .select()
      .from(schema.postveraMediaAssets)
      .where(inArray(schema.postveraMediaAssets.workspaceId, workspaceIds));
    state.media = media.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      uploaderId: row.uploaderId,
      source: row.source as PostveraState["media"][number]["source"],
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      storageKey: row.storageKey,
      checksum: row.checksum,
      width: row.width,
      height: row.height,
      durationSeconds: row.durationSeconds,
      status: row.status as PostveraState["media"][number]["status"],
      note: row.note,
      linkedFromId: row.linkedFromId,
      createdAt: iso(row.createdAt),
    }));
    const periods = await db
      .select()
      .from(schema.postveraPackagePeriods)
      .where(inArray(schema.postveraPackagePeriods.workspaceId, workspaceIds));
    state.packagePeriods = periods.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      label: row.label,
      startsAt: iso(row.startsAt),
      endsAt: iso(row.endsAt),
      quotaTotal: row.quotaTotal,
    }));
    const contents = await db
      .select()
      .from(schema.postveraContents)
      .where(inArray(schema.postveraContents.workspaceId, workspaceIds));
    state.contents = contents.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })) as PostveraState["contents"];
    const variants = await db
      .select()
      .from(schema.postveraContentVariants)
      .where(inArray(schema.postveraContentVariants.workspaceId, workspaceIds));
    const variantMedia = variants.length
      ? await db
          .select()
          .from(schema.postveraContentVariantMedia)
          .where(
            inArray(
              schema.postveraContentVariantMedia.variantId,
              variants.map((variant) => variant.id),
            ),
          )
      : [];
    state.variants = variants.map((row) => ({
      id: row.id,
      contentId: row.contentId,
      workspaceId: row.workspaceId,
      platform: row.platform as PostveraState["variants"][number]["platform"],
      socialConnectionId: row.socialConnectionId,
      caption: row.caption,
      hashtags: row.hashtags,
      firstComment: row.firstComment,
      mediaIds: variantMedia
        .filter((item) => item.variantId === row.id)
        .sort((a, b) => a.position - b.position)
        .map((item) => item.mediaId),
      coverMediaId: row.coverMediaId,
      scheduledAtUtc: row.scheduledAtUtc ? iso(row.scheduledAtUtc) : null,
      timezone: row.timezone,
      options: row.options,
    }));
    const ledger = await db
      .select()
      .from(schema.postveraQuotaLedger)
      .where(inArray(schema.postveraQuotaLedger.workspaceId, workspaceIds));
    state.quotaLedger = ledger.map((row) => ({
      ...row,
      type: row.type as PostveraState["quotaLedger"][number]["type"],
      createdAt: iso(row.createdAt),
    }));
  }
  if (workspaceIds.length > 0) {
    const publications = await db
      .select()
      .from(schema.postveraPublications)
      .where(inArray(schema.postveraPublications.workspaceId, workspaceIds));
    state.publications = publications.map((row) => ({
      ...row,
      platform: row.platform as PostveraState["publications"][number]["platform"],
      status: row.status as PostveraState["publications"][number]["status"],
      scheduledAtUtc: iso(row.scheduledAtUtc),
      nextRetryAtUtc: row.nextRetryAtUtc ? iso(row.nextRetryAtUtc) : null,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    }));
    const comments = await db
      .select()
      .from(schema.postveraComments)
      .where(inArray(schema.postveraComments.workspaceId, workspaceIds));
    state.comments = comments.map((row) => ({
      ...row,
      kind: row.kind as PostveraState["comments"][number]["kind"],
      createdAt: iso(row.createdAt),
    }));
    const slots = await db
      .select()
      .from(schema.postveraPostingSlots)
      .where(inArray(schema.postveraPostingSlots.workspaceId, workspaceIds));
    state.postingSlots = slots.map((row) => ({
      ...row,
      platforms: row.platforms as PostveraState["postingSlots"][number]["platforms"],
    }));
    const outbox = await db
      .select()
      .from(schema.postveraOutboxEvents)
      .where(inArray(schema.postveraOutboxEvents.workspaceId, workspaceIds));
    state.outbox = outbox.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      type: row.type,
      payload: row.payload,
      status: row.status as PostveraState["outbox"][number]["status"],
      createdAt: iso(row.createdAt),
    }));
  }
  if (workspaceIds.length > 0) {
    const attempts = await db
      .select()
      .from(schema.postveraPublicationAttempts)
      .where(inArray(schema.postveraPublicationAttempts.workspaceId, workspaceIds));
    state.attempts = attempts.map((row) => ({
      ...row,
      status: row.status as PostveraState["attempts"][number]["status"],
      startedAt: iso(row.startedAt),
      finishedAt: row.finishedAt ? iso(row.finishedAt) : null,
    }));
  }
  if (workspaceIds.length > 0) {
    const connections = await db
      .select()
      .from(schema.postveraSocialConnections)
      .where(inArray(schema.postveraSocialConnections.workspaceId, workspaceIds));
    state.connections = connections.map((row) => ({
      ...row,
      platform: row.platform as PostveraState["connections"][number]["platform"],
      status: row.status as PostveraState["connections"][number]["status"],
      mode: row.mode as PostveraState["connections"][number]["mode"],
      tokenExpiresAt: row.tokenExpiresAt ? iso(row.tokenExpiresAt) : null,
      lastHealthCheckAt: row.lastHealthCheckAt ? iso(row.lastHealthCheckAt) : null,
      createdAt: iso(row.createdAt),
    }));
  }
  const notifications = await db
    .select()
    .from(schema.postveraNotifications)
    .where(
      or(
        workspaceIds.length > 0 ? inArray(schema.postveraNotifications.workspaceId, workspaceIds) : undefined,
        eq(schema.postveraNotifications.userId, actor.userId),
        and(
          eq(schema.postveraNotifications.organizationId, actor.organizationId),
          isNull(schema.postveraNotifications.workspaceId),
          isNull(schema.postveraNotifications.userId),
        ),
      ),
    );
  state.notifications = notifications.map((row) => ({
    ...row,
    readAt: row.readAt ? iso(row.readAt) : null,
    createdAt: iso(row.createdAt),
  }));
  const notificationReads = await db
    .select()
    .from(schema.postveraNotificationReads)
    .where(eq(schema.postveraNotificationReads.userId, actor.userId));
  state.notificationReads = notificationReads.map((row) => ({
    notificationId: row.notificationId,
    userId: row.userId,
    readAt: iso(row.readAt),
  }));
  const [limits] = await db
    .select()
    .from(schema.postveraPlanLimits)
    .where(eq(schema.postveraPlanLimits.organizationId, actor.organizationId));
  if (limits) state.planLimits.push(limits);
  const audits = await db
    .select()
    .from(schema.postveraAuditLogs)
    .where(eq(schema.postveraAuditLogs.organizationId, actor.organizationId));
  state.auditLogs = audits.map((row) => ({ ...row, createdAt: iso(row.createdAt) }));
  return state;
}

/** Current aggregate revision for an organization (0 = not created yet). */
export async function loadDbRevision(organizationId: string): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ revision: schema.postveraAggregateRevisions.revision })
    .from(schema.postveraAggregateRevisions)
    .where(eq(schema.postveraAggregateRevisions.organizationId, organizationId));
  return row?.revision ?? 0;
}

/**
 * Load state together with the revision it was read at. The revision is
 * read before the rows and re-checked after: if a writer committed during
 * the load, reload so the returned pair is consistent (a persist based on
 * it then only conflicts on a genuinely newer write, never on load skew).
 */
export async function loadDbStateWithRevision(
  actor: ActorContext,
): Promise<{ state: PostveraState; revision: number }> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const revision = await loadDbRevision(actor.organizationId);
    const state = await loadDbState(actor);
    if ((await loadDbRevision(actor.organizationId)) === revision) {
      return { state, revision };
    }
  }
  const revision = await loadDbRevision(actor.organizationId);
  return { state: await loadDbState(actor), revision };
}

/**
 * Persist the actor organization's aggregate in one transaction.
 * Pilot-scale upsert sync: domain service remains the single writer and
 * every row is organization/workspace scoped before it reaches here.
 *
 * The first statement compare-and-swaps the aggregate revision: if any
 * other writer (user action, worker, invitation accept, deletion) has
 * committed since `expectedRevision` was loaded, this throws
 * state_conflict and the transaction writes nothing. expectedRevision 0
 * means "aggregate must not exist yet" (onboarding) and creates revision 1.
 * Returns the new revision.
 */
export async function persistDbState(
  actor: ActorContext,
  state: PostveraState,
  expectedRevision: number,
): Promise<number> {
  const db = getDb();
  const scoped = scopedState(state, actor);
  return db.transaction(async (tx) => {
    let revision: number;
    if (expectedRevision === 0) {
      const [created] = await tx
        .insert(schema.postveraAggregateRevisions)
        .values({ organizationId: actor.organizationId, revision: 1 })
        .onConflictDoNothing({ target: schema.postveraAggregateRevisions.organizationId })
        .returning({ revision: schema.postveraAggregateRevisions.revision });
      if (!created) throw stateConflictError();
      revision = created.revision;
    } else {
      const [updated] = await tx
        .update(schema.postveraAggregateRevisions)
        .set({ revision: expectedRevision + 1, updatedAt: new Date() })
        .where(
          and(
            eq(schema.postveraAggregateRevisions.organizationId, actor.organizationId),
            eq(schema.postveraAggregateRevisions.revision, expectedRevision),
          ),
        )
        .returning({ revision: schema.postveraAggregateRevisions.revision });
      if (!updated) throw stateConflictError();
      revision = updated.revision;
    }
    for (const org of scoped.organizations) {
      await tx
        .insert(schema.postveraOrganizations)
        .values({ id: org.id, type: org.type, plan: org.plan })
        .onConflictDoUpdate({
          target: schema.postveraOrganizations.id,
          set: { type: org.type, plan: org.plan, updatedAt: new Date() },
        });
    }
    for (const workspace of scoped.workspaces) {
      const values = {
        id: workspace.id,
        organizationId: workspace.organizationId,
        name: workspace.name,
        slug: workspace.slug,
        industry: workspace.industry,
        country: workspace.country,
        timezone: workspace.timezone,
        locale: workspace.locale,
        approvalMode: workspace.approvalMode,
        paused: workspace.paused,
        onboardingStep: workspace.onboardingStep,
      };
      await tx
        .insert(schema.postveraWorkspaces)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraWorkspaces.id,
          set: { ...values, updatedAt: new Date() },
        });
    }
    for (const member of scoped.members) {
      if (!member.workspaceId) continue;
      const values = {
        id: member.id,
        organizationId: member.organizationId,
        workspaceId: member.workspaceId,
        userId: member.userId,
        email: member.email,
        name: member.name,
        role: member.role,
        status: member.status,
      };
      await tx
        .insert(schema.postveraWorkspaceMembers)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraWorkspaceMembers.id,
          set: values,
          // A stale aggregate must not resurrect a membership revoked by
          // account deletion.
          setWhere: sql`${schema.postveraWorkspaceMembers.status} <> 'revoked' or excluded.status = 'revoked'`,
        });
    }
    // Invitations persist from the unscoped state: scopedState strips the
    // token hash for the browser, and only invitations this actor may
    // manage are written (persist never deletes rows it cannot see).
    for (const invite of state.invitations.filter((item) => canViewInvitation(actor, item))) {
      // Legacy rows created before real tokens existed get an unusable
      // random hash; resend rotates in a real token. Never hash the id.
      invite.tokenHash ??= hashToken(randomUUID());
      const values = {
        id: invite.id,
        organizationId: invite.organizationId,
        workspaceId: invite.workspaceId,
        email: invite.email,
        role: invite.role,
        status: invite.status,
        tokenHash: invite.tokenHash,
        invitedBy: invite.invitedBy,
        deliveryStatus: invite.deliveryStatus,
        deliveryProvider: invite.deliveryProvider,
        deliveryErrorCode: invite.deliveryErrorCode,
        lastSentAt: invite.lastSentAt ? new Date(invite.lastSentAt) : null,
        acceptedAt: invite.acceptedAt ? new Date(invite.acceptedAt) : null,
        acceptedByUserId: invite.acceptedByUserId,
        expiresAt: new Date(invite.expiresAt),
        updatedAt: new Date(),
      };
      await tx
        .insert(schema.postveraInvitations)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraInvitations.id,
          set: values,
          // A stale aggregate must never resurrect an invitation that was
          // concurrently accepted/revoked/expired through the accept flow.
          setWhere: sql`${schema.postveraInvitations.status} = 'pending' or excluded.status <> 'pending'`,
        });
    }
    for (const kit of scoped.brandKits) {
      await tx
        .insert(schema.postveraBrandKits)
        .values(kit)
        .onConflictDoUpdate({
          target: schema.postveraBrandKits.workspaceId,
          set: { ...kit, updatedAt: new Date() },
        });
    }
    for (const limits of scoped.planLimits) {
      await tx
        .insert(schema.postveraPlanLimits)
        .values(limits)
        .onConflictDoUpdate({
          target: schema.postveraPlanLimits.organizationId,
          set: { ...limits, updatedAt: new Date() },
        });
    }
    for (const media of scoped.media) {
      const values = { ...media, createdAt: new Date(media.createdAt), updatedAt: new Date() };
      await tx
        .insert(schema.postveraMediaAssets)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraMediaAssets.id,
          set: values,
          // Archived is terminal for a media row; never resurrect it.
          setWhere: sql`${schema.postveraMediaAssets.status} <> 'archived' or excluded.status = 'archived'`,
        });
    }
    for (const period of scoped.packagePeriods) {
      const values = {
        ...period,
        startsAt: new Date(period.startsAt),
        endsAt: new Date(period.endsAt),
      };
      await tx
        .insert(schema.postveraPackagePeriods)
        .values(values)
        .onConflictDoUpdate({ target: schema.postveraPackagePeriods.id, set: values });
    }
    for (const content of scoped.contents) {
      const values = {
        ...content,
        createdAt: new Date(content.createdAt),
        updatedAt: new Date(content.updatedAt),
      };
      await tx
        .insert(schema.postveraContents)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraContents.id,
          set: values,
          // Content edits bump `version`; a lower version is always stale.
          setWhere: sql`excluded.version >= ${schema.postveraContents.version}`,
        });
    }
    for (const variant of scoped.variants) {
      const { mediaIds, ...rest } = variant;
      const values = {
        ...rest,
        scheduledAtUtc: variant.scheduledAtUtc ? new Date(variant.scheduledAtUtc) : null,
        updatedAt: new Date(),
      };
      const [writtenVariant] = await tx
        .insert(schema.postveraContentVariants)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraContentVariants.id,
          set: values,
          // Never re-link a variant to a connection tombstoned by data
          // deletion from a stale aggregate snapshot.
          setWhere: sql`excluded.social_connection_id is null or not exists (select 1 from postvera_social_connections c where c.id = excluded.social_connection_id and c.status = 'revoked')`,
        })
        .returning({ id: schema.postveraContentVariants.id });
      // Only rewrite the media list when the variant row itself was
      // written; a guard-skipped variant keeps its stored media order.
      if (!writtenVariant) continue;
      await tx
        .delete(schema.postveraContentVariantMedia)
        .where(eq(schema.postveraContentVariantMedia.variantId, variant.id));
      for (const [position, mediaId] of mediaIds.entries()) {
        await tx
          .insert(schema.postveraContentVariantMedia)
          .values({ variantId: variant.id, mediaId, position })
          .onConflictDoNothing();
      }
    }
    for (const entry of scoped.quotaLedger) {
      await tx
        .insert(schema.postveraQuotaLedger)
        .values({ ...entry, createdAt: new Date(entry.createdAt) })
        .onConflictDoNothing();
    }
    for (const publication of scoped.publications) {
      const values = {
        ...publication,
        scheduledAtUtc: new Date(publication.scheduledAtUtc),
        nextRetryAtUtc: publication.nextRetryAtUtc ? new Date(publication.nextRetryAtUtc) : null,
        createdAt: new Date(publication.createdAt),
        updatedAt: new Date(publication.updatedAt),
      };
      await tx
        .insert(schema.postveraPublications)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraPublications.id,
          set: values,
          // Cancelled/published/sent_to_inbox are terminal (incl.
          // data-deletion cancels): a stale aggregate must never move a
          // publication out of a terminal status.
          setWhere: sql`${schema.postveraPublications.status} not in ('cancelled', 'published', 'sent_to_inbox') or excluded.status = ${schema.postveraPublications.status}`,
        });
    }
    for (const comment of scoped.comments) {
      await tx
        .insert(schema.postveraComments)
        .values({ ...comment, createdAt: new Date(comment.createdAt) })
        .onConflictDoNothing();
    }
    for (const slot of scoped.postingSlots) {
      await tx
        .insert(schema.postveraPostingSlots)
        .values(slot)
        .onConflictDoUpdate({ target: schema.postveraPostingSlots.id, set: slot });
    }
    for (const notification of scoped.notifications) {
      await tx
        .insert(schema.postveraNotifications)
        .values({
          ...notification,
          readAt: notification.readAt ? new Date(notification.readAt) : null,
          createdAt: new Date(notification.createdAt),
        })
        .onConflictDoNothing();
    }
    for (const read of scoped.notificationReads) {
      await tx
        .insert(schema.postveraNotificationReads)
        .values({ ...read, readAt: new Date(read.readAt) })
        .onConflictDoNothing();
    }
    for (const event of scoped.outbox) {
      await tx
        .insert(schema.postveraOutboxEvents)
        .values({ ...event, createdAt: new Date(event.createdAt) })
        .onConflictDoUpdate({
          target: schema.postveraOutboxEvents.id,
          set: { status: event.status },
          // The worker marks events dispatched directly; a stale aggregate
          // must never move one back to pending (double dispatch).
          setWhere: sql`${schema.postveraOutboxEvents.status} <> 'dispatched' or excluded.status = 'dispatched'`,
        });
    }
    for (const content of scoped.contents.filter((item) =>
      ["scheduled", "waiting_approval", "published", "partially_published"].includes(item.status),
    )) {
      await tx
        .insert(schema.postveraContentVersions)
        .values({
          id: `version-${content.id}-${content.version}`,
          workspaceId: content.workspaceId,
          contentId: content.id,
          version: content.version,
          snapshot: {
            title: content.title,
            status: content.status,
            approvalMode: content.approvalMode,
            variants: scoped.variants
              .filter((variant) => variant.contentId === content.id)
              .map((variant) => ({
                platform: variant.platform,
                caption: variant.caption,
                hashtags: variant.hashtags,
                mediaIds: variant.mediaIds,
              })),
          },
          createdBy: content.createdBy,
        })
        .onConflictDoNothing();
    }
    for (const attempt of scoped.attempts) {
      await tx
        .insert(schema.postveraPublicationAttempts)
        .values({
          ...attempt,
          startedAt: new Date(attempt.startedAt),
          finishedAt: attempt.finishedAt ? new Date(attempt.finishedAt) : null,
        })
        .onConflictDoUpdate({
          target: schema.postveraPublicationAttempts.id,
          set: {
            status: attempt.status,
            providerRequestId: attempt.providerRequestId,
            errorCode: attempt.errorCode,
            errorMessage: attempt.errorMessage,
            retryable: attempt.retryable,
            finishedAt: attempt.finishedAt ? new Date(attempt.finishedAt) : null,
          },
          // A finished attempt never goes back to started.
          setWhere: sql`${schema.postveraPublicationAttempts.status} = 'started' or excluded.status <> 'started'`,
        });
    }
    // Connections persist from the unscoped state: scopedState strips the
    // provider user hash for the browser. Only visible workspaces write.
    const visibleWorkspaceIds = new Set(scoped.workspaces.map((workspace) => workspace.id));
    for (const connection of state.connections.filter((item) => visibleWorkspaceIds.has(item.workspaceId))) {
      const values = {
        ...connection,
        tokenExpiresAt: connection.tokenExpiresAt ? new Date(connection.tokenExpiresAt) : null,
        lastHealthCheckAt: connection.lastHealthCheckAt ? new Date(connection.lastHealthCheckAt) : null,
        createdAt: new Date(connection.createdAt),
        updatedAt: new Date(),
      };
      await tx
        .insert(schema.postveraSocialConnections)
        .values(values)
        .onConflictDoUpdate({
          target: schema.postveraSocialConnections.id,
          set: values,
          // A connection tombstoned by data deletion stays revoked with its
          // identifiers wiped, whatever a stale aggregate snapshot holds.
          // Reconnecting creates a fresh connection row instead.
          setWhere: sql`${schema.postveraSocialConnections.status} <> 'revoked' or excluded.status = 'revoked'`,
        });
    }
    for (const log of scoped.auditLogs.slice(0, 200)) {
      await tx
        .insert(schema.postveraAuditLogs)
        .values({ ...log, createdAt: new Date(log.createdAt) })
        .onConflictDoNothing();
    }
    return revision;
  });
}

/**
 * Load a detached copy of the aggregate plus its revision. Demo loads are
 * clones: mutating the returned state never leaks into the stored demo
 * aggregate until persistState compare-and-swaps it back in.
 */
export async function loadStateWithRevision(
  actor: ActorContext,
): Promise<{ state: PostveraState; revision: number }> {
  if (actor.demo) return { state: structuredClone(demoState()), revision: demoRevision() };
  return loadDbStateWithRevision(actor);
}

/** Read-only load (export, previews). Mutating callers must use the revision pair. */
export async function loadState(actor: ActorContext): Promise<PostveraState> {
  return (await loadStateWithRevision(actor)).state;
}

/**
 * Persist a mutated aggregate based on `expectedRevision`. Throws
 * state_conflict (409) without writing anything when another writer has
 * committed in between. Returns the new revision.
 */
export async function persistState(
  actor: ActorContext,
  state: PostveraState,
  expectedRevision: number,
): Promise<number> {
  if (!actor.demo) return persistDbState(actor, state, expectedRevision);
  if (demoRevision() !== expectedRevision) throw stateConflictError();
  globalDemo.__postveraDemoState = structuredClone(state);
  return bumpDemoRevision();
}

export function assertDemoAllowed(): void {
  if (!isDemoMode(serverEnv())) {
    throw new PostveraError("demo_disabled", "Demo mode is disabled", 403);
  }
}

export function getWorkspace(state: PostveraState, actor: ActorContext, workspaceId: string) {
  const workspace = state.workspaces.find(
    (item) => item.id === workspaceId && item.organizationId === actor.organizationId,
  );
  if (!workspace) throw new PostveraError("not_found", "Workspace not found", 404);
  requirePermission(actor, "workspace.view", workspaceId);
  return workspace;
}

export interface CreateWorkspaceInput {
  name: string;
  industry?: string;
  country?: string;
  timezone?: string;
  locale?: "bn" | "en";
  approvalMode?: ApprovalMode;
  quotaTotal?: number;
}

export function createWorkspace(state: PostveraState, actor: ActorContext, input: CreateWorkspaceInput) {
  requirePermission(actor, "workspace.create");
  const limits = state.planLimits.find((item) => item.organizationId === actor.organizationId);
  const count = state.workspaces.filter((item) => item.organizationId === actor.organizationId).length;
  if (limits && count >= limits.maxWorkspaces) {
    throw new PostveraError("plan_limit", "Workspace plan limit reached", 403);
  }
  const workspace = {
    id: id("ws"),
    organizationId: actor.organizationId,
    name: input.name.trim(),
    slug: `${slugify(input.name)}-${randomUUID().slice(0, 6)}`,
    industry: input.industry ?? "",
    country: input.country ?? "BD",
    timezone: input.timezone ?? "Asia/Dhaka",
    locale: input.locale ?? "bn",
    approvalMode: input.approvalMode ?? "direct",
    paused: false,
    onboardingStep: 1,
    createdAt: nowIso(),
  };
  state.workspaces.push(workspace);
  state.brandKits.push({
    workspaceId: workspace.id,
    logoMediaId: null,
    primaryColor: "#6D4AFF",
    tone: "",
    dos: "",
    donts: "",
    hashtags: [],
  });
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCMilliseconds(-1);
  state.packagePeriods.push({
    id: id("period"),
    workspaceId: workspace.id,
    label: start.toISOString().slice(0, 7),
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    quotaTotal: input.quotaTotal ?? 12,
  });
  audit(state, actor, "workspace.created", "workspace", workspace.id, workspace.id);
  return workspace;
}

export function updateWorkspace(
  state: PostveraState,
  actor: ActorContext,
  workspaceId: string,
  patch: Partial<{
    name: string;
    industry: string;
    timezone: string;
    approvalMode: ApprovalMode;
    paused: boolean;
    onboardingStep: number;
  }>,
) {
  requirePermission(actor, "workspace.manage", workspaceId);
  const workspace = getWorkspace(state, actor, workspaceId);
  // Ignore explicit undefined patch values (optional action fields).
  Object.assign(
    workspace,
    Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)),
  );
  audit(state, actor, "workspace.updated", "workspace", workspaceId, workspaceId);
  return workspace;
}

export function updateBrandKit(
  state: PostveraState,
  actor: ActorContext,
  workspaceId: string,
  patch: Partial<{ primaryColor: string; tone: string; dos: string; donts: string; hashtags: string[] }>,
) {
  requirePermission(actor, "workspace.manage", workspaceId);
  getWorkspace(state, actor, workspaceId);
  let kit = state.brandKits.find((item) => item.workspaceId === workspaceId);
  if (!kit) {
    kit = {
      workspaceId,
      logoMediaId: null,
      primaryColor: "#6D4AFF",
      tone: "",
      dos: "",
      donts: "",
      hashtags: [],
    };
    state.brandKits.push(kit);
  }
  Object.assign(kit, Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)));
  audit(state, actor, "brand_kit.updated", "brand_kit", workspaceId, workspaceId);
  return kit;
}

/**
 * Merge a finished publishing run's outcome onto a fresher aggregate.
 *
 * Publishing calls the provider outside any lock, so a user edit can commit
 * while a post is in flight and the outcome persist then conflicts. The
 * provider call must not be repeated, so instead of re-executing, only the
 * rows/fields the run actually changed (diffed against `before`) are
 * applied onto `fresh`: publication rows wholesale (the outcome record),
 * attempt/quota/notification/audit rows appended by id, and for contents
 * and connections only the status fields publishing owns — a concurrent
 * caption/title edit in `fresh` is never reverted. Idempotent: merging
 * the same outcome twice changes nothing the second time.
 */
export function mergePublishingOutcome(
  fresh: PostveraState,
  before: PostveraState,
  after: PostveraState,
): void {
  const changed = <T extends { id: string }>(rows: T[], base: T[]): T[] =>
    rows.filter((row) => {
      const previous = base.find((item) => item.id === row.id);
      return !previous || JSON.stringify(previous) !== JSON.stringify(row);
    });
  for (const publication of changed(after.publications, before.publications)) {
    const target = fresh.publications.find((item) => item.id === publication.id);
    if (target) Object.assign(target, structuredClone(publication));
    else fresh.publications.push(structuredClone(publication));
  }
  for (const attempt of changed(after.attempts, before.attempts)) {
    const target = fresh.attempts.find((item) => item.id === attempt.id);
    if (target) Object.assign(target, structuredClone(attempt));
    else fresh.attempts.unshift(structuredClone(attempt));
  }
  for (const content of changed(after.contents, before.contents)) {
    const target = fresh.contents.find((item) => item.id === content.id);
    if (target) {
      target.status = content.status;
      target.updatedAt = content.updatedAt;
    }
  }
  for (const connection of changed(after.connections, before.connections)) {
    const target = fresh.connections.find((item) => item.id === connection.id);
    if (target && connection.status === "needs_reconnect") {
      target.status = connection.status;
    }
  }
  for (const entry of changed(after.quotaLedger, before.quotaLedger)) {
    if (fresh.quotaLedger.some((item) => item.id === entry.id)) continue;
    // Quota consume is once per content, whoever recorded it first.
    if (
      entry.type === "consume" &&
      fresh.quotaLedger.some((item) => item.contentId === entry.contentId && item.type === "consume")
    ) {
      continue;
    }
    fresh.quotaLedger.push(structuredClone(entry));
  }
  for (const notification of changed(after.notifications, before.notifications)) {
    if (!fresh.notifications.some((item) => item.id === notification.id)) {
      fresh.notifications.unshift(structuredClone(notification));
    }
  }
  for (const log of changed(after.auditLogs, before.auditLogs)) {
    if (!fresh.auditLogs.some((item) => item.id === log.id)) {
      fresh.auditLogs.unshift(structuredClone(log));
    }
  }
}

/**
 * Merge invitation delivery outcome fields onto a fresher aggregate (the
 * email dispatch happens between two persists; a concurrent edit in that
 * window must not lose the delivery status, nor be overwritten by it).
 */
export function mergeInvitationDelivery(
  fresh: PostveraState,
  invitation: PostveraState["invitations"][number],
  auditLogs: PostveraState["auditLogs"],
): void {
  const target = fresh.invitations.find((item) => item.id === invitation.id);
  if (target) {
    target.deliveryStatus = invitation.deliveryStatus;
    target.deliveryProvider = invitation.deliveryProvider;
    target.deliveryErrorCode = invitation.deliveryErrorCode;
    target.lastSentAt = invitation.lastSentAt;
  }
  for (const log of auditLogs) {
    if (!fresh.auditLogs.some((item) => item.id === log.id)) {
      fresh.auditLogs.unshift(structuredClone(log));
    }
  }
}
