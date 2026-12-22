import { and, inArray } from "drizzle-orm";
import { PostveraError, requirePermission } from "@/domain/postvera/permissions";
import { hasQuotaEntry } from "@/domain/postvera/quota";
import { isMissed } from "@/domain/postvera/scheduling";
import type {
  ActorContext,
  PostveraState,
  PublicationAttemptRecord,
  PublicationRecord,
} from "@/domain/postvera/types";
import { FakeConnector } from "@/infrastructure/connectors/fake";
import { MetaConnector } from "@/infrastructure/connectors/meta";
import { TikTokConnector } from "@/infrastructure/connectors/tiktok";
import { loadCredential } from "./connection-service";
import type { SocialConnector } from "@/infrastructure/connectors/types";
import { getDb, schema } from "@/infrastructure/db/client";
import {
  audit,
  bumpAggregateRevision,
  id,
  isStateConflict,
  loadStateWithRevision,
  mergePublishingOutcome,
  notify,
  nowIso,
  persistState,
} from "./service";

/**
 * Atomically claim publications for publishing (DB mode): bump the
 * aggregate revision first (writer lock + invalidates stale aggregates),
 * then conditionally move each row to `publishing`. Exactly one concurrent
 * worker/action wins each row; losers get an empty/partial claim list and
 * must not call the provider. The provider call itself happens after this
 * transaction commits — no lock is held across it. Demo mode is a single
 * process, so the in-state status check in processPublication is the claim.
 */
export async function claimPublications(
  actor: ActorContext,
  publicationIds: string[],
  fromStatuses: string[],
): Promise<string[]> {
  if (publicationIds.length === 0) return [];
  if (actor.demo) return [...publicationIds];
  const db = getDb();
  return db.transaction(async (tx) => {
    await bumpAggregateRevision(tx, actor.organizationId);
    const claimed = await tx
      .update(schema.postveraPublications)
      .set({ status: "publishing", updatedAt: new Date() })
      .where(
        and(
          inArray(schema.postveraPublications.id, publicationIds),
          inArray(schema.postveraPublications.status, fromStatuses),
        ),
      )
      .returning({ id: schema.postveraPublications.id });
    return claimed.map((row) => row.id);
  });
}

/**
 * Persist a publishing outcome, merging onto a fresher aggregate when a
 * concurrent write committed during the provider call. The provider is
 * never called again; mergePublishingOutcome applies only the outcome.
 */
export async function persistPublishingOutcome(
  actor: ActorContext,
  before: PostveraState,
  after: PostveraState,
  expectedRevision: number,
): Promise<{ state: PostveraState; revision: number }> {
  try {
    return { state: after, revision: await persistState(actor, after, expectedRevision) };
  } catch (error) {
    if (!isStateConflict(error)) throw error;
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const fresh = await loadStateWithRevision(actor);
    mergePublishingOutcome(fresh.state, before, after);
    try {
      return { state: fresh.state, revision: await persistState(actor, fresh.state, fresh.revision) };
    } catch (error) {
      if (!isStateConflict(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

const MAX_ATTEMPTS = 5;

function refreshContentStatus(state: PostveraState, contentId: string) {
  const content = state.contents.find((item) => item.id === contentId);
  if (!content) return;
  const pubs = state.publications.filter((item) => item.contentId === contentId);
  if (pubs.length === 0) return;
  const published = pubs.filter((item) => item.status === "published").length;
  const failed = pubs.filter((item) => item.status === "failed").length;
  const active = pubs.filter((item) =>
    ["scheduled", "queued", "publishing", "processing", "waiting_approval"].includes(item.status),
  ).length;
  if (published === pubs.length) content.status = "published";
  else if (published > 0 && active === 0) content.status = "partially_published";
  else if (failed === pubs.length) content.status = "failed";
  else if (pubs.some((item) => item.status === "held")) content.status = "held";
  else if (pubs.some((item) => item.status === "waiting_approval")) content.status = "waiting_approval";
  else content.status = "scheduled";
  content.updatedAt = nowIso();
}

function consumeQuota(state: PostveraState, actor: ActorContext, publication: PublicationRecord) {
  const content = state.contents.find((item) => item.id === publication.contentId);
  if (!content?.packagePeriodId) return;
  if (hasQuotaEntry(state, content.id, "consume")) return;
  state.quotaLedger.push({
    id: id("quota"),
    workspaceId: publication.workspaceId,
    packagePeriodId: content.packagePeriodId,
    contentId: content.id,
    type: "consume",
    amount: 1,
    note: "First platform published",
    createdBy: actor.userId,
    createdAt: nowIso(),
  });
}

export async function processPublication(
  state: PostveraState,
  actor: ActorContext,
  publicationId: string,
  connectorFor?: (publication: PublicationRecord) => SocialConnector,
  now = new Date(),
  options: { claimed?: boolean } = {},
) {
  const publication = state.publications.find((item) => item.id === publicationId);
  if (!publication) throw new PostveraError("not_found", "Publication not found", 404);
  // Idempotency: terminal publications are never published twice.
  if (["published", "sent_to_inbox", "cancelled"].includes(publication.status)) {
    return publication;
  }
  if (publication.status === "publishing" && !options.claimed) {
    throw new PostveraError("already_claimed", "Publication is already being processed", 409);
  }
  const workspace = state.workspaces.find((item) => item.id === publication.workspaceId);
  if (workspace?.paused || publication.status === "paused") {
    publication.status = "paused";
    return publication;
  }
  if (publication.status === "waiting_approval") return publication;
  const content = state.contents.find((item) => item.id === publication.contentId);
  if (content?.approvalMode === "approval" && content.approvedVersion !== content.version) {
    publication.status = "waiting_approval";
    refreshContentStatus(state, publication.contentId);
    return publication;
  }
  if (new Date(publication.scheduledAtUtc).getTime() > now.getTime() + 60_000) {
    // A claimed row rescheduled into the future goes back to scheduled
    // instead of stranding in `publishing`.
    if (options.claimed) publication.status = "scheduled";
    return publication;
  }
  if (isMissed(publication.scheduledAtUtc, now) && publication.attemptCount === 0) {
    publication.status = "held";
    publication.lastErrorCode = "missed_schedule";
    publication.lastErrorMessage = "Scheduled time was missed; held instead of auto-publishing";
    notify(
      state,
      publication.workspaceId,
      null,
      "publication_held",
      "Post held",
      "A scheduled post missed its time and was held.",
    );
    refreshContentStatus(state, publication.contentId);
    return publication;
  }

  const connection = state.connections.find((item) => item.id === publication.socialConnectionId);
  if (
    !connectorFor &&
    (!connection ||
      connection.workspaceId !== publication.workspaceId ||
      connection.platform !== publication.platform ||
      ["disconnected", "revoked", "needs_reconnect", "error"].includes(connection.status) ||
      (connection.mode === "fake" && !actor.demo))
  ) {
    publication.status = "failed";
    publication.lastErrorCode = "social_not_connected";
    publication.lastErrorMessage = "Connect a healthy social account before publishing";
    publication.updatedAt = nowIso();
    notify(
      state,
      publication.workspaceId,
      null,
      "social_disconnected",
      "Social account not connected",
      publication.lastErrorMessage,
    );
    refreshContentStatus(state, publication.contentId);
    return publication;
  }
  const credential =
    connection && connection.mode !== "fake" ? await loadCredential(actor, connection.id) : null;
  if (!connectorFor && connection && connection.mode !== "fake" && !credential) {
    publication.status = "failed";
    publication.lastErrorCode = "social_credential_missing";
    publication.lastErrorMessage = "Social account credential is missing; reconnect the account";
    publication.updatedAt = nowIso();
    connection.status = "needs_reconnect";
    refreshContentStatus(state, publication.contentId);
    return publication;
  }
  const connector =
    connectorFor?.(publication) ??
    (connection?.mode === "meta"
      ? new MetaConnector(publication.platform, connection.externalAccountId)
      : connection?.mode === "tiktok_inbox" || connection?.mode === "tiktok_direct"
        ? new TikTokConnector(connection.externalAccountId, connection.mode)
        : new FakeConnector(publication.platform));
  const variant = state.variants.find((item) => item.id === publication.variantId);
  if (!variant) throw new PostveraError("not_found", "Variant not found", 404);
  publication.status = "publishing";
  publication.attemptCount += 1;
  const attempt: PublicationAttemptRecord = {
    id: id("attempt"),
    publicationId: publication.id,
    workspaceId: publication.workspaceId,
    attemptNumber: publication.attemptCount,
    status: "started",
    providerRequestId: null as string | null,
    errorCode: null as string | null,
    errorMessage: null as string | null,
    retryable: false,
    startedAt: nowIso(),
    finishedAt: null as string | null,
  };
  state.attempts.unshift(attempt);

  const outcome = await connector.publish({
    workspaceId: publication.workspaceId,
    publicationId: publication.id,
    idempotencyKey: publication.idempotencyKey,
    platform: publication.platform,
    socialConnectionId: publication.socialConnectionId,
    caption: variant.caption,
    hashtags: variant.hashtags,
    firstComment: variant.firstComment,
    media: variant.mediaIds.flatMap((mediaId) => {
      const media = state.media.find((item) => item.id === mediaId);
      return media
        ? [
            {
              id: media.id,
              mimeType: media.mimeType,
              storageKey: media.storageKey,
              fileName: media.fileName,
            },
          ]
        : [];
    }),
    options: variant.options,
    credential,
  });

  attempt.finishedAt = nowIso();
  attempt.providerRequestId = "providerRequestId" in outcome ? outcome.providerRequestId : null;
  publication.updatedAt = nowIso();

  if (outcome.kind === "published") {
    publication.status = "published";
    publication.externalPostId = outcome.externalPostId;
    publication.externalUrl = outcome.externalUrl;
    publication.lastErrorCode = null;
    publication.lastErrorMessage = null;
    publication.nextRetryAtUtc = null;
    attempt.status = "published";
    consumeQuota(state, actor, publication);
    notify(state, publication.workspaceId, null, "published", "Post published", publication.platform);
  } else if (outcome.kind === "processing") {
    publication.status = "processing";
    publication.externalPostId = outcome.providerJobId;
    attempt.status = "processing";
    attempt.retryable = true;
  } else if (outcome.kind === "sent_to_inbox") {
    publication.status = "sent_to_inbox";
    publication.externalPostId = outcome.providerJobId;
    attempt.status = "sent_to_inbox";
    notify(
      state,
      publication.workspaceId,
      null,
      "tiktok_inbox",
      "Sent to TikTok inbox",
      "This is not published yet; publish from the TikTok app.",
    );
  } else {
    attempt.status = outcome.kind === "uncertain" ? "uncertain" : "failed";
    attempt.errorCode = outcome.errorCode;
    attempt.errorMessage = outcome.errorMessage;
    publication.lastErrorCode = outcome.errorCode;
    publication.lastErrorMessage = outcome.errorMessage;
    const retryable = outcome.kind === "retryable_failure" || outcome.kind === "rate_limited";
    attempt.retryable = retryable;
    if (retryable && publication.attemptCount < MAX_ATTEMPTS) {
      const delaySeconds =
        outcome.kind === "rate_limited"
          ? (outcome.retryAfterSeconds ?? 900)
          : Math.min(3600, 60 * 2 ** (publication.attemptCount - 1));
      publication.status = "scheduled";
      publication.nextRetryAtUtc = new Date(now.getTime() + delaySeconds * 1000).toISOString();
      publication.scheduledAtUtc = publication.nextRetryAtUtc;
    } else {
      publication.status = "failed";
      publication.nextRetryAtUtc = null;
      notify(state, publication.workspaceId, null, "publication_failed", "Post failed", outcome.errorMessage);
      if (outcome.kind === "auth_failure") {
        const connection = state.connections.find((item) => item.id === publication.socialConnectionId);
        if (connection) connection.status = "needs_reconnect";
      }
    }
  }
  audit(
    state,
    actor,
    `publication.${publication.status}`,
    "publication",
    publication.id,
    publication.workspaceId,
    { platform: publication.platform, attempt: publication.attemptCount },
  );
  refreshContentStatus(state, publication.contentId);
  return publication;
}

export async function processDuePublications(
  state: PostveraState,
  actor: ActorContext,
  now = new Date(),
  claimedIds: ReadonlySet<string> = new Set(),
) {
  const due = state.publications.filter((item) => {
    const claimed = claimedIds.has(item.id) && item.status === "publishing";
    if ((!claimed && item.status !== "scheduled") || new Date(item.scheduledAtUtc) > now) return false;
    try {
      requirePermission(actor, "publishing.retry", item.workspaceId);
      return true;
    } catch {
      return false;
    }
  });
  const results = [];
  for (const publication of due) {
    results.push(
      await processPublication(state, actor, publication.id, undefined, now, {
        claimed: claimedIds.has(publication.id),
      }),
    );
  }
  return results;
}

export async function retryPublication(
  state: PostveraState,
  actor: ActorContext,
  publicationId: string,
  options: { claimed?: boolean } = {},
) {
  const publication = state.publications.find((item) => item.id === publicationId);
  if (!publication) throw new PostveraError("not_found", "Publication not found", 404);
  requirePermission(actor, "publishing.retry", publication.workspaceId);
  if (!options.claimed && !["failed", "held", "paused"].includes(publication.status)) {
    throw new PostveraError("invalid_state", "Only failed/held/paused publications can retry", 409);
  }
  const lastAttempt = state.attempts.find((item) => item.publicationId === publication.id);
  if (lastAttempt?.status === "uncertain") {
    throw new PostveraError(
      "reconcile_required",
      "Provider outcome is uncertain; reconcile before retry to avoid duplicates",
      409,
    );
  }
  if (!options.claimed) publication.status = "scheduled";
  publication.scheduledAtUtc = nowIso();
  publication.nextRetryAtUtc = null;
  audit(state, actor, "publication.retry_requested", "publication", publication.id, publication.workspaceId);
  return processPublication(state, actor, publication.id, undefined, new Date(), options);
}

export function cancelPublication(state: PostveraState, actor: ActorContext, publicationId: string) {
  const publication = state.publications.find((item) => item.id === publicationId);
  if (!publication) throw new PostveraError("not_found", "Publication not found", 404);
  requirePermission(actor, "content.schedule", publication.workspaceId);
  if (["published", "publishing", "processing", "sent_to_inbox", "cancelled"].includes(publication.status)) {
    throw new PostveraError("invalid_state", "Published content cannot be cancelled", 409);
  }
  publication.status = "cancelled";
  const siblings = state.publications.filter((item) => item.contentId === publication.contentId);
  const content = state.contents.find((item) => item.id === publication.contentId);
  if (
    content?.packagePeriodId &&
    siblings.every((item) => item.status === "cancelled") &&
    hasQuotaEntry(state, content.id, "reserve") &&
    !hasQuotaEntry(state, content.id, "release")
  ) {
    state.quotaLedger.push({
      id: id("quota"),
      workspaceId: publication.workspaceId,
      packagePeriodId: content.packagePeriodId,
      contentId: content.id,
      type: "release",
      amount: 1,
      note: "All publications cancelled",
      createdBy: actor.userId,
      createdAt: nowIso(),
    });
  }
  refreshContentStatus(state, publication.contentId);
  return publication;
}
