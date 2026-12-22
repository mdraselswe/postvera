import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { verifyPassword } from "better-auth/crypto";
import { serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";
import type { ActorContext } from "@/domain/postvera/types";
import { getDb, schema } from "@/infrastructure/db/client";
import { deleteStoredObject } from "@/infrastructure/storage/storage";
import {
  deletionStatusView,
  deriveConfirmationCode,
  hashConfirmationCode,
  type DeletionCounts,
  type DeletionRequestView,
} from "./deletion-service";
import { bumpAggregateRevisions, hashToken, id } from "./service";

/**
 * User account/data deletion. Flow: authenticated user confirms with typed
 * email + password (when a credential account exists) in Settings, after
 * being offered export links. Default is a 7-day grace period (cancellable
 * in Settings) executed by the worker; the user may instead choose
 * immediate execution, and a platform admin may execute a pending request
 * early. Retention: docs/legal/data-retention-and-deletion.md.
 *
 * Guard: a sole owner of an organization that still has other members
 * cannot delete until ownership is transferred or members are removed —
 * deleting would strand client workspaces. A sole owner who is also the
 * sole member deletes the organization and all its workspace data with
 * the account. In shared organizations, org/client records are preserved
 * and only the user's identity/attribution is removed or anonymized.
 */

export const ACCOUNT_DELETION_GRACE_DAYS = 7;

export interface OrganizationOwnership {
  organizationId: string;
  name: string;
  isOwner: boolean;
  ownerCount: number;
  memberCount: number;
}

export interface AccountDeletionGuard {
  /** Organizations that block deletion (sole owner, other members remain). */
  blockers: OrganizationOwnership[];
  /** Sole-owner sole-member organizations deleted with the account. */
  organizationsToDelete: string[];
}

export function evaluateAccountDeletionGuard(organizations: OrganizationOwnership[]): AccountDeletionGuard {
  const blockers = organizations.filter((org) => org.isOwner && org.ownerCount <= 1 && org.memberCount > 1);
  const organizationsToDelete = organizations
    .filter((org) => org.isOwner && org.ownerCount <= 1 && org.memberCount <= 1)
    .map((org) => org.organizationId);
  return { blockers, organizationsToDelete };
}

export function accountDeletionSubjectHash(userId: string): string {
  return hashToken(`postvera:user:${userId}`);
}

function confirmationSecret(): string {
  const env = serverEnv();
  const secret = env.BETTER_AUTH_SECRET ?? env.TOKEN_ENCRYPTION_KEY;
  if (!secret) throw new PostveraError("deletion_not_configured", "Account deletion is not configured", 503);
  return secret;
}

async function loadOwnership(userId: string): Promise<OrganizationOwnership[]> {
  const db = getDb();
  const memberships = await db.select().from(schema.member).where(eq(schema.member.userId, userId));
  const result: OrganizationOwnership[] = [];
  for (const membership of memberships) {
    const members = await db
      .select()
      .from(schema.member)
      .where(eq(schema.member.organizationId, membership.organizationId));
    const [org] = await db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, membership.organizationId));
    result.push({
      organizationId: membership.organizationId,
      name: org?.name ?? "Organization",
      isOwner: membership.role === "owner",
      ownerCount: members.filter((member) => member.role === "owner").length,
      memberCount: members.length,
    });
  }
  return result;
}

export interface AccountDeletionStatus {
  request: (DeletionRequestView & { confirmationCode: string }) | null;
  blockers: { organizationId: string; name: string }[];
  graceDays: number;
}

export async function getAccountDeletionStatus(actor: ActorContext): Promise<AccountDeletionStatus> {
  if (actor.demo || !serverEnv().DATABASE_URL) {
    return { request: null, blockers: [], graceDays: ACCOUNT_DELETION_GRACE_DAYS };
  }
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.postveraDataDeletionRequests)
    .where(
      and(
        eq(schema.postveraDataDeletionRequests.kind, "user"),
        eq(schema.postveraDataDeletionRequests.subjectHash, accountDeletionSubjectHash(actor.userId)),
      ),
    );
  const guard = evaluateAccountDeletionGuard(await loadOwnership(actor.userId));
  const active = row && row.status !== "cancelled" ? row : null;
  return {
    request: active
      ? {
          ...deletionStatusView(active),
          confirmationCode: deriveConfirmationCode(
            confirmationSecret(),
            "user",
            active.subjectHash,
            active.sourceKey,
          ),
        }
      : null,
    blockers: guard.blockers.map((org) => ({ organizationId: org.organizationId, name: org.name })),
    graceDays: ACCOUNT_DELETION_GRACE_DAYS,
  };
}

export async function requestAccountDeletion(
  actor: ActorContext,
  input: { emailConfirmation: string; password?: string; executeNow?: boolean },
): Promise<AccountDeletionStatus & { executed: boolean }> {
  if (actor.demo) {
    throw new PostveraError("demo_disabled", "Account deletion is disabled in local demo mode", 403);
  }
  if (!serverEnv().DATABASE_URL) {
    throw new PostveraError("deletion_not_configured", "Account deletion is not configured", 503);
  }
  if (input.emailConfirmation.trim().toLowerCase() !== actor.email.toLowerCase()) {
    throw new PostveraError("email_mismatch", "Type your account email exactly to confirm", 400);
  }
  const db = getDb();
  const accounts = await db.select().from(schema.account).where(eq(schema.account.userId, actor.userId));
  const credential = accounts.find((account) => account.providerId === "credential" && account.password);
  if (credential?.password) {
    if (!input.password) {
      throw new PostveraError("password_required", "Enter your password to confirm deletion", 400);
    }
    const ok = await verifyPassword({ hash: credential.password, password: input.password });
    if (!ok) throw new PostveraError("invalid_password", "Password is incorrect", 403);
  }
  const guard = evaluateAccountDeletionGuard(await loadOwnership(actor.userId));
  if (guard.blockers.length > 0) {
    throw new PostveraError(
      "sole_owner_blocked",
      `You are the sole owner of ${guard.blockers.map((org) => org.name).join(", ")} with other members. Transfer ownership or remove the other members first.`,
      409,
    );
  }
  const subjectHash = accountDeletionSubjectHash(actor.userId);
  const confirmationCode = deriveConfirmationCode(confirmationSecret(), "user", subjectHash, "account");
  const scheduledFor = input.executeNow
    ? new Date()
    : new Date(Date.now() + ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000);
  // One row per account: re-requesting after a cancel reactivates it, and
  // re-requesting while pending just moves the schedule.
  await db
    .insert(schema.postveraDataDeletionRequests)
    .values({
      id: id("deletion"),
      kind: "user",
      subjectHash,
      sourceKey: "account",
      confirmationCodeHash: hashConfirmationCode(confirmationCode),
      status: "pending",
      userId: actor.userId,
      scheduledFor,
      requestedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [
        schema.postveraDataDeletionRequests.kind,
        schema.postveraDataDeletionRequests.subjectHash,
        schema.postveraDataDeletionRequests.sourceKey,
      ],
      set: {
        status: "pending",
        userId: actor.userId,
        scheduledFor,
        requestedAt: new Date(),
        completedAt: null,
        errorCode: null,
        confirmationCodeHash: hashConfirmationCode(confirmationCode),
        updatedAt: new Date(),
      },
      // Never resurrect a completed deletion for a recycled user id.
      setWhere: sql`${schema.postveraDataDeletionRequests.status} <> 'completed'`,
    });
  const [row] = await db
    .select()
    .from(schema.postveraDataDeletionRequests)
    .where(
      and(
        eq(schema.postveraDataDeletionRequests.kind, "user"),
        eq(schema.postveraDataDeletionRequests.subjectHash, subjectHash),
      ),
    );
  if (!row || row.status === "completed") {
    throw new PostveraError("deletion_conflict", "Deletion request could not be recorded", 409);
  }
  if (row.status === "pending" && row.scheduledFor && row.scheduledFor.getTime() !== scheduledFor.getTime()) {
    // A pending request already existed; keep its earlier schedule unless
    // the user explicitly asked for immediate execution.
    if (input.executeNow) {
      await db
        .update(schema.postveraDataDeletionRequests)
        .set({ scheduledFor, updatedAt: new Date() })
        .where(eq(schema.postveraDataDeletionRequests.id, row.id));
    }
  }
  if (input.executeNow) {
    const outcome = await executeAccountDeletion(row.id);
    if (outcome.status !== "completed") {
      throw new PostveraError(
        "sole_owner_blocked",
        "Deletion is blocked: transfer organization ownership first.",
        409,
      );
    }
    return { request: null, blockers: [], graceDays: ACCOUNT_DELETION_GRACE_DAYS, executed: true };
  }
  return { ...(await getAccountDeletionStatus(actor)), executed: false };
}

export async function cancelAccountDeletion(actor: ActorContext): Promise<AccountDeletionStatus> {
  if (actor.demo || !serverEnv().DATABASE_URL) {
    throw new PostveraError("demo_disabled", "Account deletion is disabled in local demo mode", 403);
  }
  const db = getDb();
  await db
    .update(schema.postveraDataDeletionRequests)
    .set({ status: "cancelled", scheduledFor: null, updatedAt: new Date() })
    .where(
      and(
        eq(schema.postveraDataDeletionRequests.kind, "user"),
        eq(schema.postveraDataDeletionRequests.userId, actor.userId),
        eq(schema.postveraDataDeletionRequests.status, "pending"),
      ),
    );
  return getAccountDeletionStatus(actor);
}

/**
 * Execute one pending user-deletion request (worker due sweep, immediate
 * user choice, or platform-admin early execution). Re-checks the sole-owner
 * guard at execution time; if it now blocks, the request is marked failed
 * with a generic code instead of stranding an organization.
 */
export async function executeAccountDeletion(
  requestId: string,
): Promise<{ status: string; counts: DeletionCounts }> {
  const db = getDb();
  const storageKeys: string[] = [];
  const outcome = await db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(schema.postveraDataDeletionRequests)
      .where(eq(schema.postveraDataDeletionRequests.id, requestId))
      .for("update");
    if (!request || request.kind !== "user") {
      throw new PostveraError("not_found", "Deletion request not found", 404);
    }
    if (request.status === "completed") return { status: "completed", counts: request.counts };
    if (request.status === "cancelled" || !request.userId) {
      throw new PostveraError("invalid_state", "Deletion request is not executable", 409);
    }
    const userId = request.userId;
    const [userRow] = await tx.select().from(schema.user).where(eq(schema.user.id, userId));
    const email = userRow?.email ?? "";
    const tombstone = `deleted-user-${request.subjectHash.slice(0, 12)}`;
    const result: DeletionCounts = {};
    const bump = (key: string, by: number) => {
      result[key] = (result[key] ?? 0) + by;
    };

    const memberships = await tx.select().from(schema.member).where(eq(schema.member.userId, userId));
    const ownership: OrganizationOwnership[] = [];
    for (const membership of memberships) {
      const members = await tx
        .select()
        .from(schema.member)
        .where(eq(schema.member.organizationId, membership.organizationId));
      ownership.push({
        organizationId: membership.organizationId,
        name: "",
        isOwner: membership.role === "owner",
        ownerCount: members.filter((member) => member.role === "owner").length,
        memberCount: members.length,
      });
    }
    const guard = evaluateAccountDeletionGuard(ownership);
    if (guard.blockers.length > 0) {
      await tx
        .update(schema.postveraDataDeletionRequests)
        .set({ status: "failed", errorCode: "sole_owner_blocked", updatedAt: new Date() })
        .where(eq(schema.postveraDataDeletionRequests.id, request.id));
      return { status: "failed", counts: result };
    }

    // Bump every affected organization's aggregate revision before
    // touching aggregate rows: serializes against aggregate persists so a
    // stale aggregate cannot resurrect deleted/anonymized rows. (Deleted
    // organizations cascade their revision row away with the org row.)
    await bumpAggregateRevisions(
      tx,
      memberships.map((membership) => membership.organizationId),
    );

    // Sole-owner sole-member organizations: delete org + workspace data.
    for (const organizationId of guard.organizationsToDelete) {
      const workspaces = await tx
        .select()
        .from(schema.postveraWorkspaces)
        .where(eq(schema.postveraWorkspaces.organizationId, organizationId));
      const workspaceIds = workspaces.map((workspace) => workspace.id);
      if (workspaceIds.length > 0) {
        const media = await tx
          .select()
          .from(schema.postveraMediaAssets)
          .where(inArray(schema.postveraMediaAssets.workspaceId, workspaceIds));
        storageKeys.push(...media.map((item) => item.storageKey));
        const variants = await tx
          .select()
          .from(schema.postveraContentVariants)
          .where(inArray(schema.postveraContentVariants.workspaceId, workspaceIds));
        if (variants.length > 0) {
          await tx.delete(schema.postveraContentVariantMedia).where(
            inArray(
              schema.postveraContentVariantMedia.variantId,
              variants.map((variant) => variant.id),
            ),
          );
        }
        const mediaVariants = await tx
          .select()
          .from(schema.postveraMediaVariants)
          .where(inArray(schema.postveraMediaVariants.workspaceId, workspaceIds));
        storageKeys.push(...mediaVariants.map((item) => item.storageKey));
        const tables = [
          schema.postveraPublicationAttempts,
          schema.postveraPublications,
          schema.postveraContentVariants,
          schema.postveraContentVersions,
          schema.postveraComments,
          schema.postveraQuotaLedger,
          schema.postveraContents,
          schema.postveraPackagePeriods,
          schema.postveraMediaVariants,
          schema.postveraMediaAssets,
          schema.postveraBrandKits,
          schema.postveraPostingSlots,
          schema.postveraNotifications,
          schema.postveraOutboxEvents,
          schema.postveraConnectionEvents,
          schema.postveraSocialCredentials,
          schema.postveraSocialConnections,
          schema.postveraOauthStates,
          schema.postveraWorkspaceMembers,
        ] as const;
        for (const table of tables) {
          await tx.delete(table).where(inArray(table.workspaceId, workspaceIds));
        }
        await tx.delete(schema.postveraWorkspaces).where(inArray(schema.postveraWorkspaces.id, workspaceIds));
        bump("workspacesDeleted", workspaceIds.length);
      }
      await tx
        .delete(schema.postveraInvitations)
        .where(eq(schema.postveraInvitations.organizationId, organizationId));
      await tx
        .delete(schema.postveraAuditLogs)
        .where(eq(schema.postveraAuditLogs.organizationId, organizationId));
      await tx
        .delete(schema.postveraPlanLimits)
        .where(eq(schema.postveraPlanLimits.organizationId, organizationId));
      await tx.delete(schema.invitation).where(eq(schema.invitation.organizationId, organizationId));
      await tx.delete(schema.member).where(eq(schema.member.organizationId, organizationId));
      await tx
        .delete(schema.postveraOrganizations)
        .where(eq(schema.postveraOrganizations.id, organizationId));
      await tx.delete(schema.organization).where(eq(schema.organization.id, organizationId));
      bump("organizationsDeleted", 1);
    }

    // Shared organizations: preserve org/client records, remove identity.
    const workspaceMembers = await tx
      .update(schema.postveraWorkspaceMembers)
      .set({
        status: "revoked",
        userId: tombstone,
        email: `${tombstone}@deleted.postvera.invalid`,
        name: "Deleted user",
      })
      .where(eq(schema.postveraWorkspaceMembers.userId, userId))
      .returning({ id: schema.postveraWorkspaceMembers.id });
    bump("workspaceMembershipsRevoked", workspaceMembers.length);
    const membershipsDeleted = await tx
      .delete(schema.member)
      .where(eq(schema.member.userId, userId))
      .returning({ id: schema.member.id });
    bump("membershipsRemoved", membershipsDeleted.length);

    const comments = await tx
      .update(schema.postveraComments)
      .set({ authorId: tombstone, authorName: "Deleted user" })
      .where(eq(schema.postveraComments.authorId, userId))
      .returning({ id: schema.postveraComments.id });
    bump("commentsAnonymized", comments.length);
    await tx
      .update(schema.postveraContents)
      .set({ createdBy: tombstone })
      .where(eq(schema.postveraContents.createdBy, userId));
    await tx
      .update(schema.postveraMediaAssets)
      .set({ uploaderId: tombstone })
      .where(eq(schema.postveraMediaAssets.uploaderId, userId));
    await tx
      .update(schema.postveraQuotaLedger)
      .set({ createdBy: tombstone })
      .where(eq(schema.postveraQuotaLedger.createdBy, userId));
    await tx
      .update(schema.postveraContentVersions)
      .set({ createdBy: tombstone })
      .where(eq(schema.postveraContentVersions.createdBy, userId));
    const audits = await tx
      .update(schema.postveraAuditLogs)
      .set({ actorId: tombstone })
      .where(eq(schema.postveraAuditLogs.actorId, userId))
      .returning({ id: schema.postveraAuditLogs.id });
    bump("auditEntriesAnonymized", audits.length);
    await tx
      .update(schema.postveraInvitations)
      .set({ invitedBy: null })
      .where(eq(schema.postveraInvitations.invitedBy, userId));
    await tx
      .update(schema.postveraInvitations)
      .set({ acceptedByUserId: null })
      .where(eq(schema.postveraInvitations.acceptedByUserId, userId));
    if (email) {
      const pendingInvites = await tx
        .delete(schema.postveraInvitations)
        .where(
          and(eq(schema.postveraInvitations.email, email), eq(schema.postveraInvitations.status, "pending")),
        )
        .returning({ id: schema.postveraInvitations.id });
      bump("pendingInvitationsDeleted", pendingInvites.length);
      await tx.delete(schema.invitation).where(eq(schema.invitation.email, email));
      await tx.delete(schema.verification).where(eq(schema.verification.identifier, email));
    }
    await tx
      .delete(schema.postveraNotificationReads)
      .where(eq(schema.postveraNotificationReads.userId, userId));
    const notifications = await tx
      .delete(schema.postveraNotifications)
      .where(eq(schema.postveraNotifications.userId, userId))
      .returning({ id: schema.postveraNotifications.id });
    bump("notificationsDeleted", notifications.length);
    const oauthStates = await tx
      .delete(schema.postveraOauthStates)
      .where(eq(schema.postveraOauthStates.userId, userId))
      .returning({ id: schema.postveraOauthStates.id });
    bump("oauthStatesDeleted", oauthStates.length);

    // Sessions, credential/social accounts, then the user row itself.
    const sessions = await tx
      .delete(schema.session)
      .where(eq(schema.session.userId, userId))
      .returning({ id: schema.session.id });
    bump("sessionsRevoked", sessions.length);
    const accounts = await tx
      .delete(schema.account)
      .where(eq(schema.account.userId, userId))
      .returning({ id: schema.account.id });
    bump("accountsDeleted", accounts.length);
    await tx.delete(schema.user).where(eq(schema.user.id, userId));
    bump("userDeleted", 1);

    await tx
      .update(schema.postveraDataDeletionRequests)
      .set({
        status: "completed",
        userId: null,
        counts: result,
        completedAt: new Date(),
        errorCode: null,
        attempts: request.attempts + 1,
        updatedAt: new Date(),
      })
      .where(eq(schema.postveraDataDeletionRequests.id, request.id));
    return { status: "completed", counts: result };
  });
  // Media objects for deleted organizations, best-effort after commit;
  // a storage failure must not resurrect the account. Keys are not logged.
  for (const key of storageKeys) {
    await deleteStoredObject(key).catch(() => undefined);
  }
  return outcome;
}

/** Worker sweep: execute due pending user deletions. Returns how many ran. */
export async function executeDueAccountDeletions(now = new Date()): Promise<number> {
  if (!serverEnv().DATABASE_URL) return 0;
  const db = getDb();
  const due = await db
    .select()
    .from(schema.postveraDataDeletionRequests)
    .where(
      and(
        eq(schema.postveraDataDeletionRequests.kind, "user"),
        eq(schema.postveraDataDeletionRequests.status, "pending"),
        lte(schema.postveraDataDeletionRequests.scheduledFor, now),
      ),
    )
    .limit(20);
  let executed = 0;
  for (const request of due) {
    try {
      await executeAccountDeletion(request.id);
      executed += 1;
    } catch {
      // Leave pending for the next sweep; never log personal data here.
    }
  }
  return executed;
}
