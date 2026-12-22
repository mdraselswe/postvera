import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";
import type { PostveraState } from "@/domain/postvera/types";
import { getDb, schema } from "@/infrastructure/db/client";
import { bumpAggregateRevisions, hashToken, id } from "./service";

/**
 * Data deletion: Meta signed callback + confirmation-code status lookup.
 * Retention decisions are documented in
 * docs/legal/data-retention-and-deletion.md. Invariants:
 * - The raw Meta app-scoped user id is never stored or logged; connections
 *   and deletion requests carry only its domain-separated HMAC.
 * - Confirmation codes are HMAC-derived (unguessable, re-derivable on a
 *   Meta retry) and only their SHA-256 hash is stored.
 * - Execution is one transaction keyed by a unique (kind, subject, source)
 *   row, so concurrent/retried callbacks cannot double-delete or race.
 */

export const META_SIGNED_REQUEST_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
export const META_SIGNED_REQUEST_CLOCK_SKEW_SECONDS = 5 * 60;

export interface MetaSignedRequest {
  userId: string;
  issuedAt: number | null;
  /** Idempotency discriminator stored on the deletion request. */
  sourceKey: string;
}

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function decodeBase64Url(value: string): Buffer | null {
  if (!BASE64URL.test(value) || value.length % 4 === 1) return null;
  try {
    return Buffer.from(value, "base64url");
  } catch {
    return null;
  }
}

/**
 * Verify a Meta signed_request. Throws PostveraError with a generic code;
 * callers must not echo payload details back to the caller.
 * Freshness: issued_at (when present) must be within the last 7 days and
 * not more than 5 minutes in the future. That window absorbs Meta retries
 * while making a captured signed_request useless for deleting a later
 * reconnect; the (subject, issued_at) idempotency key additionally makes
 * replaying the exact same event a no-op that returns the original code.
 */
export function verifyMetaSignedRequest(
  signedRequest: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): MetaSignedRequest {
  const invalid = () => new PostveraError("invalid_signed_request", "Invalid signed_request", 403);
  if (!secret) throw new PostveraError("meta_not_configured", "Meta deletion is not configured", 503);
  if (signedRequest.length > 8192) throw invalid();
  const parts = signedRequest.split(".");
  if (parts.length !== 2) throw invalid();
  const [encodedSignature, encodedPayload] = parts;
  if (!encodedSignature || !encodedPayload) throw invalid();
  const provided = decodeBase64Url(encodedSignature);
  const payloadBytes = decodeBase64Url(encodedPayload);
  if (!provided || !payloadBytes || provided.length !== 32) throw invalid();
  const expected = createHmac("sha256", secret).update(encodedPayload).digest();
  if (!timingSafeEqual(provided, expected)) throw invalid();
  let payload: unknown;
  try {
    payload = JSON.parse(payloadBytes.toString("utf8"));
  } catch {
    throw invalid();
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw invalid();
  const record = payload as Record<string, unknown>;
  if (record.algorithm !== undefined && record.algorithm !== "HMAC-SHA256") throw invalid();
  const rawUserId = record.user_id;
  const userId =
    typeof rawUserId === "string"
      ? rawUserId
      : typeof rawUserId === "number" && Number.isSafeInteger(rawUserId)
        ? String(rawUserId)
        : "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) throw invalid();
  let issuedAt: number | null = null;
  if (record.issued_at !== undefined) {
    if (typeof record.issued_at !== "number" || !Number.isFinite(record.issued_at)) throw invalid();
    issuedAt = Math.floor(record.issued_at);
    if (issuedAt > nowSeconds + META_SIGNED_REQUEST_CLOCK_SKEW_SECONDS) throw invalid();
    if (issuedAt < nowSeconds - META_SIGNED_REQUEST_MAX_AGE_SECONDS) {
      throw new PostveraError("expired_signed_request", "signed_request is too old", 403);
    }
  }
  return {
    userId,
    issuedAt,
    sourceKey: issuedAt !== null ? `issued:${issuedAt}` : `payload:${hashToken(encodedPayload)}`,
  };
}

/** Domain-separated HMAC of a Meta app-scoped user id; the only form stored. */
export function hashMetaUserId(metaUserId: string, secret: string): string {
  return createHmac("sha256", secret).update(`postvera:meta-user:v1:${metaUserId}`).digest("hex");
}

/**
 * Unguessable confirmation code, deterministically re-derived for retries.
 * Only hashConfirmationCode(code) is persisted.
 */
export function deriveConfirmationCode(
  secret: string,
  kind: "meta" | "user",
  subjectHash: string,
  sourceKey: string,
): string {
  const digest = createHmac("sha256", secret)
    .update(`postvera:confirmation:v1:${kind}:${subjectHash}:${sourceKey}`)
    .digest("base64url");
  return `pv-del-${digest.slice(0, 32)}`;
}

export const hashConfirmationCode = (code: string) => hashToken(code.trim());

export type DeletionCounts = Record<string, number>;

const PUBLISHED_STATUSES = ["published", "sent_to_inbox"] as const;

/**
 * Pure aggregate form of the Meta deletion semantics (the DB path below
 * applies the identical steps set-based in one transaction). Exported for
 * tests and as the readable specification of what is removed vs retained:
 * - matching Meta connections are tombstoned (revoked, identifiers wiped),
 *   never hard-deleted, so a stale aggregate write cannot resurrect them;
 * - unpublished publications for them are cancelled and unlinked, so they
 *   can never publish; published history keeps platform + timestamps only,
 *   with external post ids/URLs and the connection link removed;
 * - variants are unlinked; fake/TikTok connections are untouched.
 */
export function applyMetaDeletionToState(state: PostveraState, subjectHash: string): DeletionCounts {
  const affected = state.connections.filter(
    (connection) => connection.mode === "meta" && connection.providerUserIdHash === subjectHash,
  );
  const affectedIds = new Set(affected.map((connection) => connection.id));
  const counts: DeletionCounts = {
    connectionsRevoked: 0,
    publicationsCancelled: 0,
    publicationsScrubbed: 0,
    variantsUnlinked: 0,
  };
  for (const variant of state.variants) {
    if (variant.socialConnectionId && affectedIds.has(variant.socialConnectionId)) {
      variant.socialConnectionId = null;
      counts.variantsUnlinked = (counts.variantsUnlinked ?? 0) + 1;
    }
  }
  for (const publication of state.publications) {
    if (!publication.socialConnectionId || !affectedIds.has(publication.socialConnectionId)) continue;
    publication.socialConnectionId = null;
    publication.externalPostId = null;
    publication.externalUrl = null;
    publication.nextRetryAtUtc = null;
    if ((PUBLISHED_STATUSES as readonly string[]).includes(publication.status)) {
      counts.publicationsScrubbed = (counts.publicationsScrubbed ?? 0) + 1;
    } else if (publication.status !== "cancelled") {
      publication.status = "cancelled";
      publication.lastErrorCode = "data_deleted";
      publication.lastErrorMessage = null;
      counts.publicationsCancelled = (counts.publicationsCancelled ?? 0) + 1;
    }
  }
  for (const connection of affected) {
    if (connection.status === "revoked" && connection.providerUserIdHash === null) continue;
    connection.status = "revoked";
    connection.externalAccountId = `deleted:${createHash("sha256").update(connection.id).digest("hex").slice(0, 24)}`;
    connection.displayName = "Deleted account";
    connection.username = null;
    connection.avatarUrl = null;
    connection.scopes = [];
    connection.tokenExpiresAt = null;
    connection.lastHealthCheckAt = null;
    connection.providerUserIdHash = null;
    counts.connectionsRevoked = (counts.connectionsRevoked ?? 0) + 1;
  }
  return counts;
}

export interface DeletionRequestView {
  kind: string;
  status: string;
  requestedAt: string;
  scheduledFor: string | null;
  completedAt: string | null;
  counts: DeletionCounts;
}

/** Status projection: generic fields only, never personal data. */
export function deletionStatusView(row: {
  kind: string;
  status: string;
  requestedAt: Date;
  scheduledFor: Date | null;
  completedAt: Date | null;
  counts: DeletionCounts;
}): DeletionRequestView {
  return {
    kind: row.kind,
    status: row.status,
    requestedAt: row.requestedAt.toISOString(),
    scheduledFor: row.scheduledFor?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    counts: row.counts,
  };
}

export async function lookupDeletionStatus(code: string): Promise<DeletionRequestView | null> {
  if (!serverEnv().DATABASE_URL) return null;
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.postveraDataDeletionRequests)
    .where(eq(schema.postveraDataDeletionRequests.confirmationCodeHash, hashConfirmationCode(code)));
  return row ? deletionStatusView(row) : null;
}

export interface MetaDeletionResult {
  confirmationCode: string;
  status: string;
  counts: DeletionCounts;
  alreadyCompleted: boolean;
}

/**
 * Execute (or idempotently replay) a Meta data-deletion request.
 * One transaction: claim the unique request row, delete credentials and
 * Meta-derived data, tombstone connections, cancel unpublished work,
 * scrub published history, audit per affected organization with only a
 * subject-hash prefix, then mark completed. A failure rolls everything
 * back, so Meta's retry starts clean.
 */
export async function executeMetaDataDeletion(
  signed: MetaSignedRequest,
  secret: string,
): Promise<MetaDeletionResult> {
  if (!serverEnv().DATABASE_URL) {
    throw new PostveraError("meta_not_configured", "Meta deletion is not configured", 503);
  }
  const subjectHash = hashMetaUserId(signed.userId, secret);
  const confirmationCode = deriveConfirmationCode(secret, "meta", subjectHash, signed.sourceKey);
  const db = getDb();
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(schema.postveraDataDeletionRequests)
      .values({
        id: id("deletion"),
        kind: "meta",
        subjectHash,
        sourceKey: signed.sourceKey,
        confirmationCodeHash: hashConfirmationCode(confirmationCode),
        status: "processing",
        attempts: 1,
      })
      .onConflictDoNothing({
        target: [
          schema.postveraDataDeletionRequests.kind,
          schema.postveraDataDeletionRequests.subjectHash,
          schema.postveraDataDeletionRequests.sourceKey,
        ],
      })
      .returning();
    let request = inserted[0];
    if (!request) {
      // Concurrent or repeated callback: block on the row until the first
      // transaction commits, then replay its result.
      const [existing] = await tx
        .select()
        .from(schema.postveraDataDeletionRequests)
        .where(
          and(
            eq(schema.postveraDataDeletionRequests.kind, "meta"),
            eq(schema.postveraDataDeletionRequests.subjectHash, subjectHash),
            eq(schema.postveraDataDeletionRequests.sourceKey, signed.sourceKey),
          ),
        )
        .for("update");
      if (!existing) throw new PostveraError("deletion_conflict", "Deletion request conflict", 409);
      if (existing.status === "completed") {
        // Keep the stored code hash in sync if the app secret rotated.
        if (existing.confirmationCodeHash !== hashConfirmationCode(confirmationCode)) {
          await tx
            .update(schema.postveraDataDeletionRequests)
            .set({ confirmationCodeHash: hashConfirmationCode(confirmationCode), updatedAt: new Date() })
            .where(eq(schema.postveraDataDeletionRequests.id, existing.id));
        }
        return {
          confirmationCode,
          status: existing.status,
          counts: existing.counts,
          alreadyCompleted: true,
        };
      }
      const [claimed] = await tx
        .update(schema.postveraDataDeletionRequests)
        .set({
          status: "processing",
          attempts: existing.attempts + 1,
          confirmationCodeHash: hashConfirmationCode(confirmationCode),
          updatedAt: new Date(),
        })
        .where(eq(schema.postveraDataDeletionRequests.id, existing.id))
        .returning();
      request = claimed ?? existing;
    }

    const counts: DeletionCounts = {};
    const bump = (key: string, by: number) => {
      counts[key] = (counts[key] ?? 0) + by;
    };

    // Locate connections: by granting-user hash, plus a legacy fallback if
    // a Facebook connection's external id is the user id itself. Page/IG
    // ids never equal the user id, and fake/TikTok rows are excluded.
    const connectionFilter = and(
      eq(schema.postveraSocialConnections.mode, "meta"),
      or(
        eq(schema.postveraSocialConnections.providerUserIdHash, subjectHash),
        and(
          eq(schema.postveraSocialConnections.platform, "facebook"),
          eq(schema.postveraSocialConnections.externalAccountId, signed.userId),
        ),
      ),
    );
    // Discover affected organizations first and bump their aggregate
    // revisions before locking any aggregate row: this serializes against
    // aggregate persists (same lock order) so a stale aggregate cannot
    // resurrect tombstoned connections/publications after deletion.
    const discovered = await tx
      .select({ workspaceId: schema.postveraSocialConnections.workspaceId })
      .from(schema.postveraSocialConnections)
      .where(connectionFilter);
    if (discovered.length > 0) {
      const discoveredWorkspaces = await tx
        .select({ organizationId: schema.postveraWorkspaces.organizationId })
        .from(schema.postveraWorkspaces)
        .where(inArray(schema.postveraWorkspaces.id, [...new Set(discovered.map((row) => row.workspaceId))]));
      await bumpAggregateRevisions(
        tx,
        discoveredWorkspaces.map((row) => row.organizationId),
      );
    }
    // Re-run discovery under lock after the bump: connections committed by
    // a persist that held the revision lock before us are now visible.
    const connections = await tx
      .select()
      .from(schema.postveraSocialConnections)
      .where(connectionFilter)
      .for("update");
    const connectionIds = connections.map((connection) => connection.id);
    const workspaceIds = [...new Set(connections.map((connection) => connection.workspaceId))];

    if (connectionIds.length > 0) {
      const credentials = await tx
        .delete(schema.postveraSocialCredentials)
        .where(inArray(schema.postveraSocialCredentials.connectionId, connectionIds))
        .returning({ connectionId: schema.postveraSocialCredentials.connectionId });
      bump("credentialsDeleted", credentials.length);

      const events = await tx
        .delete(schema.postveraConnectionEvents)
        .where(inArray(schema.postveraConnectionEvents.connectionId, connectionIds))
        .returning({ id: schema.postveraConnectionEvents.id });
      bump("connectionEventsDeleted", events.length);

      const variants = await tx
        .update(schema.postveraContentVariants)
        .set({ socialConnectionId: null, updatedAt: new Date() })
        .where(inArray(schema.postveraContentVariants.socialConnectionId, connectionIds))
        .returning({ id: schema.postveraContentVariants.id });
      bump("variantsUnlinked", variants.length);

      const publications = await tx
        .select()
        .from(schema.postveraPublications)
        .where(inArray(schema.postveraPublications.socialConnectionId, connectionIds))
        .for("update");
      const cancelledIds: string[] = [];
      for (const publication of publications) {
        const published = (PUBLISHED_STATUSES as readonly string[]).includes(publication.status);
        if (!published && publication.status !== "cancelled") cancelledIds.push(publication.id);
        await tx
          .update(schema.postveraPublications)
          .set({
            status: published ? publication.status : "cancelled",
            socialConnectionId: null,
            externalPostId: null,
            externalUrl: null,
            nextRetryAtUtc: null,
            lastErrorCode: published ? publication.lastErrorCode : "data_deleted",
            lastErrorMessage: published ? publication.lastErrorMessage : null,
            updatedAt: new Date(),
          })
          .where(eq(schema.postveraPublications.id, publication.id));
        bump(published ? "publicationsScrubbed" : "publicationsCancelled", 1);
      }
      if (publications.length > 0) {
        const attempts = await tx
          .update(schema.postveraPublicationAttempts)
          .set({ providerRequestId: null, errorMessage: null })
          .where(
            inArray(
              schema.postveraPublicationAttempts.publicationId,
              publications.map((publication) => publication.id),
            ),
          )
          .returning({ id: schema.postveraPublicationAttempts.id });
        bump("attemptsScrubbed", attempts.length);
      }
      for (const publicationId of cancelledIds) {
        const outbox = await tx
          .delete(schema.postveraOutboxEvents)
          .where(sql`${schema.postveraOutboxEvents.payload}->>'publicationId' = ${publicationId}`)
          .returning({ id: schema.postveraOutboxEvents.id });
        bump("outboxEventsDeleted", outbox.length);
      }

      // Notifications are workspace-operational, but their bodies can carry
      // provider error text; scrub the Meta-related kinds in affected
      // workspaces (tombstone, so aggregate writes cannot resurrect them).
      if (workspaceIds.length > 0) {
        const notifications = await tx
          .update(schema.postveraNotifications)
          .set({ title: "Social account removed", body: "", readAt: new Date() })
          .where(
            and(
              inArray(schema.postveraNotifications.workspaceId, workspaceIds),
              inArray(schema.postveraNotifications.kind, [
                "social_disconnected",
                "published",
                "publication_failed",
                "publication_held",
              ]),
            ),
          )
          .returning({ id: schema.postveraNotifications.id });
        bump("notificationsScrubbed", notifications.length);
      }

      for (const connection of connections) {
        await tx
          .update(schema.postveraSocialConnections)
          .set({
            status: "revoked",
            externalAccountId: `deleted:${createHash("sha256").update(connection.id).digest("hex").slice(0, 24)}`,
            displayName: "Deleted account",
            username: null,
            avatarUrl: null,
            scopes: [],
            tokenExpiresAt: null,
            lastHealthCheckAt: null,
            providerUserIdHash: null,
            updatedAt: new Date(),
          })
          .where(eq(schema.postveraSocialConnections.id, connection.id));
        bump("connectionsRevoked", 1);
      }
    }

    // Better Auth social-login accounts for this Meta user, if any ever
    // exist (no social login is configured today; harmless if empty).
    const socialAccounts = await tx
      .delete(schema.account)
      .where(
        and(
          inArray(schema.account.providerId, ["facebook", "meta", "instagram"]),
          eq(schema.account.accountId, signed.userId),
        ),
      )
      .returning({ id: schema.account.id });
    bump("socialLoginAccountsDeleted", socialAccounts.length);

    // OAuth states carry no Meta user id and live 10 minutes; purge the
    // expired ones opportunistically as part of the retention sweep.
    const oauthStates = await tx
      .delete(schema.postveraOauthStates)
      .where(lt(schema.postveraOauthStates.expiresAt, new Date()))
      .returning({ id: schema.postveraOauthStates.id });
    bump("expiredOauthStatesDeleted", oauthStates.length);

    // Audit per affected organization: counts + hash prefix only.
    if (workspaceIds.length > 0) {
      const workspaces = await tx
        .select()
        .from(schema.postveraWorkspaces)
        .where(inArray(schema.postveraWorkspaces.id, workspaceIds));
      for (const organizationId of [...new Set(workspaces.map((workspace) => workspace.organizationId))]) {
        await tx.insert(schema.postveraAuditLogs).values({
          id: id("audit"),
          organizationId,
          workspaceId: null,
          actorId: "meta-data-deletion",
          action: "social.data_deleted",
          entityType: "data_deletion_request",
          entityId: request.id,
          metadata: {
            subjectHashPrefix: subjectHash.slice(0, 12),
            connectionsRevoked: counts.connectionsRevoked ?? 0,
            publicationsCancelled: counts.publicationsCancelled ?? 0,
          },
        });
      }
    }

    const [completed] = await tx
      .update(schema.postveraDataDeletionRequests)
      .set({ status: "completed", counts, completedAt: new Date(), errorCode: null, updatedAt: new Date() })
      .where(eq(schema.postveraDataDeletionRequests.id, request.id))
      .returning();
    return {
      confirmationCode,
      status: completed?.status ?? "completed",
      counts,
      alreadyCompleted: false,
    };
  });
}
