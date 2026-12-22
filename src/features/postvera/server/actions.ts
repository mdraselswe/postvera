import { z } from "zod";
import { integrationStatus, serverEnv } from "@/config/env";
import { PostveraError, requirePermission } from "@/domain/postvera/permissions";
import type { ActorContext, PostveraState } from "@/domain/postvera/types";
import {
  archiveMedia,
  cloneContent,
  completeMedia,
  copyVariantToAllPlatforms,
  createContent,
  createPackagePeriod,
  updateVariant,
} from "./content-service";
import {
  addComment,
  bulkSchedule,
  decideApproval,
  pauseWorkspace,
  reschedulePublication,
  scheduleContent,
  upsertPostingSlot,
} from "./schedule-service";
import {
  cancelPublication,
  claimPublications,
  persistPublishingOutcome,
  processDuePublications,
  retryPublication,
} from "./publishing-service";
import {
  deleteCredential,
  disconnectConnection,
  loadCredential,
  storeCredential,
  upsertConnection,
} from "./connection-service";
import {
  assertInvitationEmailAvailable,
  assertNotAlreadyOrganizationMember,
  dispatchInvitationEmail,
  inviteMember,
  publicInvitation,
  resendInvitation,
  revokeInvitation,
} from "./invitation-service";
import {
  createWorkspace,
  isStateConflict,
  loadStateWithRevision,
  markNotificationsRead,
  mergeInvitationDelivery,
  persistState,
  scopedState,
  stateConflictError,
  updateBrandKit,
  updateWorkspace,
} from "./service";

const approvalMode = z.enum(["direct", "approval", "notify"]);
const role = z.enum([
  "agency_owner",
  "agency_manager",
  "content_creator",
  "client_owner",
  "client_approver",
  "client_viewer",
  "business_owner",
]);

export const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("organization.onboard"),
    organizationId: z.string().min(1),
    name: z.string().trim().min(2).max(120),
    organizationType: z.enum(["agency", "business"]),
    workspaceName: z.string().trim().min(2).max(120),
    timezone: z.string().max(80).default("Asia/Dhaka"),
  }),
  z.object({
    type: z.literal("workspace.create"),
    name: z.string().trim().min(2).max(120),
    industry: z.string().max(120).optional(),
    country: z.string().max(8).optional(),
    timezone: z.string().max(80).optional(),
    locale: z.enum(["bn", "en"]).optional(),
    approvalMode: approvalMode.optional(),
    quotaTotal: z.number().int().min(0).max(10000).optional(),
  }),
  z.object({
    type: z.literal("workspace.update"),
    workspaceId: z.string().min(1),
    name: z.string().trim().min(2).max(120).optional(),
    industry: z.string().max(120).optional(),
    timezone: z.string().max(80).optional(),
    approvalMode: approvalMode.optional(),
    paused: z.boolean().optional(),
    onboardingStep: z.number().int().min(0).max(10).optional(),
  }),
  z.object({
    type: z.literal("member.invite"),
    email: z.email(),
    role,
    workspaceId: z.string().min(1).nullable(),
    locale: z.enum(["bn", "en"]).optional(),
  }),
  z.object({
    type: z.literal("member.invite_resend"),
    invitationId: z.string().min(1),
    locale: z.enum(["bn", "en"]).optional(),
  }),
  z.object({
    type: z.literal("member.invite_revoke"),
    invitationId: z.string().min(1),
  }),
  z.object({
    type: z.literal("brand_kit.update"),
    workspaceId: z.string().min(1),
    primaryColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    tone: z.string().max(500).optional(),
    dos: z.string().max(1000).optional(),
    donts: z.string().max(1000).optional(),
    hashtags: z.array(z.string().max(80)).max(30).optional(),
  }),
  z.object({ type: z.literal("media.complete"), mediaId: z.string().min(1) }),
  z.object({ type: z.literal("media.archive"), mediaId: z.string().min(1) }),
  z.object({
    type: z.literal("content.create"),
    workspaceId: z.string().min(1),
    title: z.string().trim().min(1).max(200),
    internalNote: z.string().max(2000).optional(),
    approvalMode: approvalMode.optional(),
    variants: z
      .array(
        z.object({
          platform: z.enum(["facebook", "instagram", "tiktok"]),
          caption: z.string().max(10000).optional(),
          hashtags: z.array(z.string().max(80)).max(50).optional(),
          firstComment: z.string().max(2000).optional(),
          mediaIds: z.array(z.string()).max(20).optional(),
          coverMediaId: z.string().nullable().optional(),
          socialConnectionId: z.string().nullable().optional(),
          options: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
        }),
      )
      .min(1)
      .max(3),
  }),
  z.object({
    type: z.literal("content.clone"),
    contentId: z.string().min(1),
  }),
  z.object({
    type: z.literal("variant.update"),
    variantId: z.string().min(1),
    caption: z.string().max(10000).optional(),
    hashtags: z.array(z.string().max(80)).max(50).optional(),
    firstComment: z.string().max(2000).optional(),
    mediaIds: z.array(z.string()).max(20).optional(),
    coverMediaId: z.string().nullable().optional(),
    socialConnectionId: z.string().nullable().optional(),
  }),
  z.object({
    type: z.literal("variant.copy_all"),
    contentId: z.string().min(1),
    sourcePlatform: z.enum(["facebook", "instagram", "tiktok"]),
  }),
  z.object({
    type: z.literal("package.create"),
    workspaceId: z.string().min(1),
    label: z.string().min(1).max(80),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    quotaTotal: z.number().int().min(0).max(10000),
  }),
  z.object({
    type: z.literal("content.schedule"),
    contentId: z.string().min(1),
    scheduledAtUtc: z.iso.datetime(),
    platforms: z.array(z.enum(["facebook", "instagram", "tiktok"])).optional(),
    overrideQuota: z.boolean().optional(),
    publishNow: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("publication.reschedule"),
    publicationId: z.string().min(1),
    scheduledAtUtc: z.iso.datetime(),
  }),
  z.object({
    type: z.literal("content.bulk_schedule"),
    workspaceId: z.string().min(1),
    contentIds: z.array(z.string()).min(1).max(100),
    days: z.union([z.literal(7), z.literal(30)]),
  }),
  z.object({
    type: z.literal("content.comment"),
    contentId: z.string().min(1),
    body: z.string().trim().min(1).max(2000),
    kind: z.enum(["comment", "changes_requested"]),
  }),
  z.object({
    type: z.literal("content.approval"),
    contentId: z.string().min(1),
    decision: z.enum(["approved", "rejected"]),
    body: z.string().max(2000).optional(),
  }),
  z.object({
    type: z.literal("workspace.pause"),
    workspaceId: z.string().min(1),
    paused: z.boolean(),
  }),
  z.object({
    type: z.literal("posting_slot.create"),
    workspaceId: z.string().min(1),
    weekday: z.number().int().min(0).max(6),
    localTime: z.string().regex(/^\d{2}:\d{2}$/),
    label: z.string().max(80).optional(),
  }),
  z.object({ type: z.literal("publishing.process_due") }),
  z.object({
    type: z.literal("publication.retry"),
    publicationId: z.string().min(1),
  }),
  z.object({
    type: z.literal("plan.update"),
    plan: z.string().trim().min(1).max(40),
    maxWorkspaces: z.number().int().min(1).max(10000),
    maxSocialAccounts: z.number().int().min(1).max(100000),
    maxTeamMembers: z.number().int().min(1).max(100000),
    maxStorageBytes: z.number().int().min(0),
    maxMonthlyContents: z.number().int().min(0).max(1000000),
  }),
  z.object({ type: z.literal("social.disconnect"), connectionId: z.string().min(1) }),
  z.object({ type: z.literal("social.health"), connectionId: z.string().min(1) }),
  z.object({
    type: z.literal("social.demo_connect"),
    workspaceId: z.string().min(1),
    platform: z.enum(["facebook", "instagram", "tiktok"]),
  }),
  z.object({
    type: z.literal("publication.cancel"),
    publicationId: z.string().min(1),
  }),
  z.object({
    type: z.literal("notification.read"),
    notificationId: z.string().min(1),
  }),
  z.object({ type: z.literal("notification.read_all") }),
]);

export type PostveraAction = z.infer<typeof actionSchema>;

/**
 * Concurrency classes (docs/adr/0009):
 * - Strict actions (edits, schedules, approvals, invites, …) require the
 *   client's expectedRevision to still be current; a stale client gets
 *   409 state_conflict before anything mutates, and the persist CAS
 *   catches races during the mutation. Nothing is partially written.
 * - Retryable actions are append-only/idempotent (notification receipts,
 *   comments, media completion, health refresh): on conflict they reload
 *   and re-execute against fresh state instead of failing the user.
 * - Publishing actions claim rows atomically, call the provider outside
 *   any lock, and merge the outcome onto fresh state on conflict.
 */
const RETRYABLE_ACTIONS: ReadonlySet<PostveraAction["type"]> = new Set([
  "notification.read",
  "notification.read_all",
  "content.comment",
  "media.complete",
  "social.health",
]);

function parseActionEnvelope(raw: unknown): { expectedRevision?: number; payload: unknown } {
  if (raw && typeof raw === "object" && "expectedRevision" in raw) {
    const { expectedRevision, ...payload } = raw as Record<string, unknown>;
    if (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 0) {
      throw new PostveraError("invalid_revision", "expectedRevision must be a non-negative integer", 400);
    }
    return { expectedRevision, payload };
  }
  return { payload: raw };
}

export async function runAction(actor: ActorContext, raw: unknown, options: { origin?: string | null } = {}) {
  const { expectedRevision, payload } = parseActionEnvelope(raw);
  const action = actionSchema.parse(payload);
  if (action.type === "organization.onboard") {
    return onboardOrganization(actor, action);
  }
  if (!actor.organizationId) {
    throw new PostveraError("onboarding_required", "Create an organization first", 409);
  }
  if (action.type === "publishing.process_due" || action.type === "publication.retry") {
    return runPublishingAction(actor, action);
  }
  if (RETRYABLE_ACTIONS.has(action.type)) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await executeAction(actor, action, options, null);
      } catch (error) {
        if (!isStateConflict(error)) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }
  if (expectedRevision === undefined) {
    throw new PostveraError("revision_required", "expectedRevision is required; reload state and retry", 400);
  }
  return executeAction(actor, action, options, expectedRevision);
}

async function executeAction(
  actor: ActorContext,
  action: Exclude<PostveraAction, { type: "organization.onboard" }>,
  options: { origin?: string | null },
  expectedRevision: number | null,
) {
  const loaded = await loadStateWithRevision(actor);
  if (expectedRevision !== null && expectedRevision !== loaded.revision) {
    throw stateConflictError();
  }
  const state: PostveraState = loaded.state;
  let currentRevision = loaded.revision;
  let finalState = state;
  let result: unknown;
  // Side effects that must only happen once the aggregate persist has
  // committed (credential delete/store), never on a conflicted write.
  const afterPersist: (() => Promise<void>)[] = [];
  let alreadyPersisted = false;
  switch (action.type) {
    case "workspace.create":
      result = createWorkspace(state, actor, action);
      break;
    case "workspace.update":
      result = updateWorkspace(state, actor, action.workspaceId, {
        name: action.name,
        industry: action.industry,
        timezone: action.timezone,
        approvalMode: action.approvalMode,
        paused: action.paused,
        onboardingStep: action.onboardingStep,
      });
      break;
    case "member.invite":
    case "member.invite_resend": {
      // Fail closed before creating/rotating an invitation that email
      // could never deliver outside local development.
      assertInvitationEmailAvailable();
      if (action.type === "member.invite") {
        await assertNotAlreadyOrganizationMember(actor, action);
      }
      const { invitation, token } =
        action.type === "member.invite"
          ? inviteMember(state, actor, action)
          : resendInvitation(state, actor, action.invitationId);
      // Persist first so an emailed token always resolves; delivery status
      // is recorded by the generic persist after dispatch.
      currentRevision = await persistState(actor, state, currentRevision);
      const workspace = invitation.workspaceId
        ? state.workspaces.find((item) => item.id === invitation.workspaceId)
        : undefined;
      const auditIdsBefore = new Set(state.auditLogs.map((log) => log.id));
      const { devAcceptUrl } = await dispatchInvitationEmail({
        actor,
        state,
        invitation,
        token,
        locale: action.locale ?? workspace?.locale ?? "bn",
        origin: options.origin ?? null,
      });
      // The email is already sent, so the delivery outcome must land even
      // if a concurrent write committed during dispatch: merge just the
      // delivery fields onto fresh state instead of failing the invite.
      try {
        currentRevision = await persistState(actor, state, currentRevision);
      } catch (error) {
        if (!isStateConflict(error)) throw error;
        const deliveryAudit = state.auditLogs.filter((log) => !auditIdsBefore.has(log.id));
        let merged = false;
        for (let attempt = 0; attempt < 5 && !merged; attempt += 1) {
          const fresh = await loadStateWithRevision(actor);
          mergeInvitationDelivery(fresh.state, invitation, deliveryAudit);
          try {
            currentRevision = await persistState(actor, fresh.state, fresh.revision);
            finalState = fresh.state;
            merged = true;
          } catch (mergeError) {
            if (!isStateConflict(mergeError)) throw mergeError;
          }
        }
        if (!merged) throw error;
      }
      alreadyPersisted = true;
      result = {
        invitation: publicInvitation(invitation),
        delivery: {
          status: invitation.deliveryStatus,
          provider: invitation.deliveryProvider,
          errorCode: invitation.deliveryErrorCode,
        },
        ...(devAcceptUrl ? { devAcceptUrl } : {}),
      };
      break;
    }
    case "member.invite_revoke":
      result = { invitation: publicInvitation(revokeInvitation(state, actor, action.invitationId)) };
      break;
    case "media.complete": {
      const media = state.media.find((item) => item.id === action.mediaId);
      if (!media) throw new PostveraError("not_found", "Media not found", 404);
      const { verifyStoredObject, readLocalObject } = await import("@/infrastructure/storage/storage");
      const verified = await verifyStoredObject(media.storageKey);
      if (verified.mimeType && verified.mimeType !== media.mimeType) {
        throw new PostveraError("invalid_media", "Uploaded media type does not match declared type", 400);
      }
      let width: number | null = null;
      let height: number | null = null;
      if (media.mimeType.startsWith("image/")) {
        try {
          const sharp = (await import("sharp")).default;
          const metadata = await sharp(await readLocalObject(media.storageKey)).metadata();
          width = metadata.width ?? null;
          height = metadata.height ?? null;
        } catch {
          // R2 objects are processed by the worker hook; metadata is optional here.
        }
      }
      result = completeMedia(state, actor, action.mediaId, {
        sizeBytes: verified.sizeBytes,
        width,
        height,
      });
      break;
    }
    case "media.archive":
      result = archiveMedia(state, actor, action.mediaId);
      break;
    case "content.create":
      result = createContent(state, actor, action);
      break;
    case "content.clone":
      result = cloneContent(state, actor, action.contentId);
      break;
    case "variant.update":
      result = updateVariant(state, actor, action.variantId, {
        caption: action.caption,
        hashtags: action.hashtags,
        firstComment: action.firstComment,
        mediaIds: action.mediaIds,
        coverMediaId: action.coverMediaId,
        socialConnectionId: action.socialConnectionId,
      });
      break;
    case "variant.copy_all":
      result = copyVariantToAllPlatforms(state, actor, action.contentId, action.sourcePlatform);
      break;
    case "package.create":
      result = createPackagePeriod(state, actor, action);
      break;
    case "content.schedule":
      result = scheduleContent(state, actor, action);
      break;
    case "publication.reschedule":
      result = reschedulePublication(state, actor, action.publicationId, action.scheduledAtUtc);
      break;
    case "content.bulk_schedule":
      result = bulkSchedule(state, actor, action);
      break;
    case "content.comment":
      result = addComment(state, actor, action);
      break;
    case "content.approval":
      result = decideApproval(state, actor, action);
      break;
    case "workspace.pause":
      result = pauseWorkspace(state, actor, action.workspaceId, action.paused);
      break;
    case "posting_slot.create":
      result = upsertPostingSlot(state, actor, action);
      break;
    case "publishing.process_due":
    case "publication.retry":
      // Handled by runPublishingAction before executeAction is reached.
      throw new PostveraError("invalid_state", "Publishing action misrouted", 500);
    case "plan.update": {
      if (actor.role !== "platform_admin") {
        throw new PostveraError("forbidden", "Plan changes require platform admin", 403);
      }
      const limits = state.planLimits.find((item) => item.organizationId === actor.organizationId);
      if (!limits) throw new PostveraError("not_found", "Plan limits not found", 404);
      Object.assign(limits, {
        plan: action.plan,
        maxWorkspaces: action.maxWorkspaces,
        maxSocialAccounts: action.maxSocialAccounts,
        maxTeamMembers: action.maxTeamMembers,
        maxStorageBytes: action.maxStorageBytes,
        maxMonthlyContents: action.maxMonthlyContents,
      });
      result = limits;
      break;
    }
    case "social.disconnect":
      result = disconnectConnection(state, actor, action.connectionId);
      afterPersist.push(() => deleteCredential(actor, action.connectionId));
      break;
    case "social.health": {
      const connection = state.connections.find((item) => item.id === action.connectionId);
      if (!connection) throw new PostveraError("not_found", "Connection not found", 404);
      const { requirePermission } = await import("@/domain/postvera/permissions");
      requirePermission(actor, "social.connect", connection.workspaceId);
      const credential = await loadCredential(actor, connection.id);
      connection.lastHealthCheckAt = new Date().toISOString();
      connection.status = connection.mode === "fake" || credential ? "connected" : "needs_reconnect";
      result = connection;
      break;
    }
    case "social.demo_connect": {
      if (!actor.demo) throw new PostveraError("forbidden", "Demo connect is local only", 403);
      const connection = upsertConnection(state, actor, {
        workspaceId: action.workspaceId,
        platform: action.platform,
        externalAccountId: `demo-${action.platform}-${action.workspaceId}`,
        displayName: `Demo ${action.platform}`,
        mode: "fake",
      });
      afterPersist.push(() =>
        storeCredential(actor, connection.id, action.workspaceId, "demo-token-not-real"),
      );
      result = connection;
      break;
    }
    case "publication.cancel":
      result = cancelPublication(state, actor, action.publicationId);
      break;
    case "notification.read":
      result = markNotificationsRead(state, actor, action.notificationId);
      break;
    case "notification.read_all":
      result = markNotificationsRead(state, actor);
      break;
    case "brand_kit.update":
      result = updateBrandKit(state, actor, action.workspaceId, {
        primaryColor: action.primaryColor,
        tone: action.tone,
        dos: action.dos,
        donts: action.donts,
        hashtags: action.hashtags,
      });
      break;
  }
  if (!alreadyPersisted) {
    currentRevision = await persistState(actor, state, currentRevision);
  }
  for (const hook of afterPersist) await hook();
  return {
    result,
    state: scopedState(finalState, actor),
    actor,
    revision: currentRevision,
    integrations: integrationStatus(serverEnv()),
  };
}

// Demo publishing is serialized in-process: the demo aggregate has no row
// claims, so two concurrent process_due calls must not both call the fake
// connector for the same publication. DB mode claims rows instead and
// needs no lock (worker and web processes included).
let demoPublishingQueue: Promise<unknown> = Promise.resolve();
function withDemoPublishingLock<T>(run: () => Promise<T>): Promise<T> {
  const next = demoPublishingQueue.then(run, run);
  demoPublishingQueue = next.catch(() => undefined);
  return next;
}

async function runPublishingAction(
  actor: ActorContext,
  action: Extract<PostveraAction, { type: "publishing.process_due" | "publication.retry" }>,
) {
  if (actor.demo) return withDemoPublishingLock(() => runPublishingActionInner(actor, action));
  return runPublishingActionInner(actor, action);
}

async function runPublishingActionInner(
  actor: ActorContext,
  action: Extract<PostveraAction, { type: "publishing.process_due" | "publication.retry" }>,
) {
  let loaded = await loadStateWithRevision(actor);
  let claimedIds = new Set<string>();
  if (action.type === "publishing.process_due") {
    const now = new Date();
    const dueIds = loaded.state.publications
      .filter((item) => {
        if (item.status !== "scheduled" || new Date(item.scheduledAtUtc) > now) return false;
        try {
          requirePermission(actor, "publishing.retry", item.workspaceId);
          return true;
        } catch {
          return false;
        }
      })
      .map((item) => item.id);
    const claimed = await claimPublications(actor, dueIds, ["scheduled"]);
    if (!actor.demo && claimed.length > 0) {
      claimedIds = new Set(claimed);
      loaded = await loadStateWithRevision(actor);
    }
  } else {
    const publication = loaded.state.publications.find((item) => item.id === action.publicationId);
    if (!publication) throw new PostveraError("not_found", "Publication not found", 404);
    requirePermission(actor, "publishing.retry", publication.workspaceId);
    if (!["failed", "held", "paused"].includes(publication.status)) {
      throw new PostveraError("invalid_state", "Only failed/held/paused publications can retry", 409);
    }
    const lastAttempt = loaded.state.attempts.find((item) => item.publicationId === publication.id);
    if (lastAttempt?.status === "uncertain") {
      throw new PostveraError(
        "reconcile_required",
        "Provider outcome is uncertain; reconcile before retry to avoid duplicates",
        409,
      );
    }
    const claimed = await claimPublications(actor, [publication.id], ["failed", "held", "paused"]);
    if (claimed.length === 0) {
      throw new PostveraError("already_claimed", "Publication is already being processed", 409);
    }
    if (!actor.demo) {
      claimedIds = new Set(claimed);
      loaded = await loadStateWithRevision(actor);
    }
  }
  const before = structuredClone(loaded.state);
  const result =
    action.type === "publishing.process_due"
      ? await processDuePublications(loaded.state, actor, new Date(), claimedIds)
      : await retryPublication(loaded.state, actor, action.publicationId, {
          claimed: claimedIds.has(action.publicationId),
        });
  const persisted = await persistPublishingOutcome(actor, before, loaded.state, loaded.revision);
  return {
    result,
    state: scopedState(persisted.state, actor),
    actor,
    revision: persisted.revision,
    integrations: integrationStatus(serverEnv()),
  };
}

export async function getStateForActor(actor: ActorContext) {
  // Safe booleans only (never secret values) so the client can disable
  // OAuth connect links that would otherwise land on a raw JSON error.
  const integrations = integrationStatus(serverEnv());
  if (!actor.organizationId) {
    return { actor, onboardingRequired: true, state: null, revision: null, integrations };
  }
  if (!actor.demo) {
    // Partial onboarding: the auth organization/membership exists but
    // the Postvera profile + first workspace were never created (e.g.
    // the onboard action failed after organization creation). Route
    // back to onboarding instead of an empty, unusable dashboard.
    const { eq } = await import("drizzle-orm");
    const { getDb, schema } = await import("@/infrastructure/db/client");
    const [profile] = await getDb()
      .select({ id: schema.postveraOrganizations.id })
      .from(schema.postveraOrganizations)
      .where(eq(schema.postveraOrganizations.id, actor.organizationId));
    if (!profile) {
      return { actor, onboardingRequired: true, state: null, revision: null, integrations };
    }
  }
  const { state, revision } = await loadStateWithRevision(actor);
  return { actor, onboardingRequired: false, state: scopedState(state, actor), revision, integrations };
}

async function onboardOrganization(
  actor: ActorContext,
  action: Extract<PostveraAction, { type: "organization.onboard" }>,
) {
  const { eq } = await import("drizzle-orm");
  const { getDb, schema } = await import("@/infrastructure/db/client");
  const { audit, createWorkspace, id: makeId, nowIso } = await import("./service");
  if (!actor.demo) {
    const db = getDb();
    const memberships = await db.select().from(schema.member).where(eq(schema.member.userId, actor.userId));
    const membership = memberships.find((item) => item.organizationId === action.organizationId);
    if (!membership || membership.role !== "owner") {
      throw new PostveraError("forbidden", "Organization owner membership required", 403);
    }
    const [existingProfile] = await db
      .select()
      .from(schema.postveraOrganizations)
      .where(eq(schema.postveraOrganizations.id, action.organizationId));
    if (existingProfile) {
      throw new PostveraError("already_onboarded", "Organization is already onboarded", 409);
    }
  }
  const onboardedActor: ActorContext = {
    ...actor,
    organizationId: action.organizationId,
    organizationType: action.organizationType,
    role: action.organizationType === "agency" ? "agency_owner" : "business_owner",
    workspaceIds: [],
  };
  // DB onboarding creates the aggregate at revision 1 (expectedRevision 0:
  // a concurrent onboarding of the same organization conflicts instead of
  // overwriting). Demo onboarding CASes the shared demo revision.
  const demoLoaded = actor.demo ? await loadStateWithRevision(actor) : null;
  const state: PostveraState = demoLoaded
    ? demoLoaded.state
    : {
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
      };
  if (!state.organizations.some((org) => org.id === action.organizationId)) {
    state.organizations.push({
      id: action.organizationId,
      name: action.name,
      slug: action.organizationId,
      type: action.organizationType,
      plan: action.organizationType === "agency" ? "agency-starter" : "business-starter",
      createdAt: nowIso(),
    });
    state.planLimits.push({
      organizationId: action.organizationId,
      plan: action.organizationType === "agency" ? "agency-starter" : "business-starter",
      maxWorkspaces: action.organizationType === "agency" ? 10 : 1,
      maxSocialAccounts: action.organizationType === "agency" ? 30 : 3,
      maxTeamMembers: action.organizationType === "agency" ? 10 : 3,
      maxStorageBytes: action.organizationType === "agency" ? 10737418240 : 2147483648,
      maxMonthlyContents: action.organizationType === "agency" ? 300 : 60,
    });
  }
  const workspace = createWorkspace(state, onboardedActor, {
    name: action.workspaceName,
    timezone: action.timezone,
    approvalMode: "direct",
  });
  state.members.push({
    id: makeId("member"),
    organizationId: action.organizationId,
    workspaceId: workspace.id,
    userId: actor.userId,
    email: actor.email,
    name: actor.name,
    role: onboardedActor.role,
    status: "active",
    createdAt: nowIso(),
  });
  audit(state, onboardedActor, "organization.onboarded", "organization", action.organizationId);
  const revision = await persistState(onboardedActor, state, demoLoaded?.revision ?? 0);
  return {
    result: workspace,
    state: scopedState(state, onboardedActor),
    actor: onboardedActor,
    revision,
  };
}
