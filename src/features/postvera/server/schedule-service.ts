import { PostveraError, requirePermission } from "@/domain/postvera/permissions";
import { currentPackagePeriod, hasQuotaEntry, quotaSummary } from "@/domain/postvera/quota";
import { duplicateWarning, generateSlotDates, isMissed } from "@/domain/postvera/scheduling";
import type { ActorContext, Platform, PostveraState } from "@/domain/postvera/types";
import { audit, getWorkspace, id, notify, nowIso } from "./service";

function snapshotVersion(state: PostveraState, actor: ActorContext, contentId: string) {
  const content = state.contents.find((item) => item.id === contentId);
  if (!content) return;
  // Versions are represented in audit + content.version in demo state; DB
  // snapshot rows are written by persist for scheduled/approved contents.
  audit(state, actor, "content.version_snapshot", "content", contentId, content.workspaceId, {
    version: content.version,
  });
}

export function scheduleContent(
  state: PostveraState,
  actor: ActorContext,
  input: {
    contentId: string;
    scheduledAtUtc: string;
    platforms?: Platform[];
    overrideQuota?: boolean;
    publishNow?: boolean;
  },
) {
  const content = state.contents.find((item) => item.id === input.contentId);
  if (!content) throw new PostveraError("not_found", "Content not found", 404);
  requirePermission(actor, input.publishNow ? "content.publish" : "content.schedule", content.workspaceId);
  const workspace = getWorkspace(state, actor, content.workspaceId);
  const variants = state.variants.filter(
    (item) => item.contentId === content.id && (!input.platforms || input.platforms.includes(item.platform)),
  );
  if (variants.length === 0) throw new PostveraError("invalid_content", "No variants to schedule");

  if (["published", "partially_published", "archived"].includes(content.status)) {
    throw new PostveraError("invalid_state", "Published content cannot be scheduled again", 409);
  }
  const scheduledAt = new Date(input.scheduledAtUtc);
  if (!input.publishNow && isMissed(input.scheduledAtUtc)) {
    throw new PostveraError("invalid_schedule", "Scheduled time is in the past", 400);
  }
  const period = currentPackagePeriod(state, content.workspaceId, scheduledAt);
  if (!period) {
    throw new PostveraError("quota_exceeded", "No active package period for this workspace", 403);
  }
  if (!hasQuotaEntry(state, content.id, "reserve")) {
    const summary = quotaSummary(period, state.quotaLedger);
    if (summary.remaining <= 0 && !input.overrideQuota) {
      throw new PostveraError("quota_exceeded", "Package quota exceeded", 403);
    }
    if (summary.remaining <= 0 && input.overrideQuota) {
      requirePermission(actor, "quota.override", content.workspaceId);
      state.quotaLedger.push({
        id: id("quota"),
        workspaceId: content.workspaceId,
        packagePeriodId: period.id,
        contentId: content.id,
        type: "override",
        amount: 1,
        note: "Agency override",
        createdBy: actor.userId,
        createdAt: nowIso(),
      });
    }
    state.quotaLedger.push({
      id: id("quota"),
      workspaceId: content.workspaceId,
      packagePeriodId: period.id,
      contentId: content.id,
      type: "reserve",
      amount: 1,
      note: "Master content scheduled",
      createdBy: actor.userId,
      createdAt: nowIso(),
    });
    content.packagePeriodId = period.id;
  }
  const limits = state.planLimits.find((item) => item.organizationId === actor.organizationId);
  if (limits && limits.maxMonthlyContents > 0) {
    const monthStart = new Date(scheduledAt);
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const monthEnd = new Date(monthStart);
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
    const workspaceIds = new Set(
      state.workspaces.filter((item) => item.organizationId === actor.organizationId).map((item) => item.id),
    );
    const monthly = new Set(
      state.quotaLedger
        .filter(
          (entry) =>
            entry.type === "reserve" &&
            workspaceIds.has(entry.workspaceId) &&
            new Date(entry.createdAt) >= monthStart &&
            new Date(entry.createdAt) < monthEnd,
        )
        .map((entry) => entry.contentId),
    ).size;
    if (monthly > limits.maxMonthlyContents && !input.overrideQuota) {
      throw new PostveraError("plan_limit", "Monthly content plan limit reached", 403);
    }
  }

  const waiting = content.approvalMode === "approval" && content.approvedVersion !== content.version;
  const publications = variants.map((variant) => {
    variant.scheduledAtUtc = input.scheduledAtUtc;
    variant.timezone = workspace.timezone;
    const existing = state.publications.find(
      (item) =>
        item.variantId === variant.id &&
        ["scheduled", "queued", "waiting_approval", "held", "paused"].includes(item.status),
    );
    const duplicate = duplicateWarning({
      existing: state.publications
        .filter((item) => item.id !== existing?.id)
        .map((item) => ({
          socialConnectionId: item.socialConnectionId,
          scheduledAtUtc: item.scheduledAtUtc,
          mediaIds: state.variants.find((candidate) => candidate.id === item.variantId)?.mediaIds ?? [],
        })),
      socialConnectionId: variant.socialConnectionId,
      scheduledAtUtc: input.scheduledAtUtc,
      mediaIds: variant.mediaIds,
    });
    if (duplicate) {
      notify(
        state,
        content.workspaceId,
        actor.userId,
        "duplicate_warning",
        "Possible duplicate post",
        `${content.title} is close to another post with the same media.`,
      );
    }
    if (existing) {
      existing.scheduledAtUtc = input.scheduledAtUtc;
      existing.socialConnectionId = variant.socialConnectionId;
      existing.idempotencyKey = `${variant.id}:${input.scheduledAtUtc}`;
      existing.status = waiting ? "waiting_approval" : workspace.paused ? "paused" : "scheduled";
      existing.updatedAt = nowIso();
      state.outbox.unshift({
        id: id("outbox"),
        workspaceId: content.workspaceId,
        type: "publication.scheduled",
        payload: { publicationId: existing.id, scheduledAtUtc: input.scheduledAtUtc },
        status: "pending",
        createdAt: nowIso(),
      });
      return existing;
    }
    const publication = {
      id: id("publication"),
      workspaceId: content.workspaceId,
      contentId: content.id,
      variantId: variant.id,
      platform: variant.platform,
      socialConnectionId: variant.socialConnectionId,
      status: waiting
        ? ("waiting_approval" as const)
        : workspace.paused
          ? ("paused" as const)
          : ("scheduled" as const),
      scheduledAtUtc: input.scheduledAtUtc,
      timezone: workspace.timezone,
      idempotencyKey: `${variant.id}:${input.scheduledAtUtc}`,
      externalPostId: null,
      externalUrl: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      attemptCount: 0,
      nextRetryAtUtc: null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.publications.unshift(publication);
    state.outbox.unshift({
      id: id("outbox"),
      workspaceId: content.workspaceId,
      type: "publication.scheduled",
      payload: { publicationId: publication.id, scheduledAtUtc: input.scheduledAtUtc },
      status: "pending",
      createdAt: nowIso(),
    });
    return publication;
  });

  content.status = waiting ? "waiting_approval" : "scheduled";
  content.updatedAt = nowIso();
  snapshotVersion(state, actor, content.id);
  if (content.approvalMode !== "direct") {
    notify(
      state,
      content.workspaceId,
      null,
      waiting ? "approval_requested" : "content_scheduled",
      waiting ? "Approval requested" : "Content scheduled",
      content.title,
    );
  }
  audit(state, actor, "content.scheduled", "content", content.id, content.workspaceId, {
    mode: content.approvalMode,
    publications: publications.length,
  });
  return publications;
}

export function reschedulePublication(
  state: PostveraState,
  actor: ActorContext,
  publicationId: string,
  scheduledAtUtc: string,
) {
  const publication = state.publications.find((item) => item.id === publicationId);
  if (!publication) throw new PostveraError("not_found", "Publication not found", 404);
  requirePermission(actor, "content.schedule", publication.workspaceId);
  if (["published", "publishing", "processing", "sent_to_inbox", "cancelled"].includes(publication.status)) {
    throw new PostveraError("invalid_state", "Published content cannot be rescheduled", 409);
  }
  const workspace = getWorkspace(state, actor, publication.workspaceId);
  const content = state.contents.find((item) => item.id === publication.contentId);
  publication.scheduledAtUtc = scheduledAtUtc;
  publication.status =
    content?.approvalMode === "approval" && content.approvedVersion !== content.version
      ? "waiting_approval"
      : workspace.paused
        ? "paused"
        : isMissed(scheduledAtUtc)
          ? "held"
          : "scheduled";
  state.outbox.unshift({
    id: id("outbox"),
    workspaceId: publication.workspaceId,
    type: "publication.scheduled",
    payload: { publicationId: publication.id, scheduledAtUtc },
    status: "pending",
    createdAt: nowIso(),
  });
  publication.idempotencyKey = `${publication.variantId}:${scheduledAtUtc}`;
  publication.updatedAt = nowIso();
  const variant = state.variants.find((item) => item.id === publication.variantId);
  if (variant) variant.scheduledAtUtc = scheduledAtUtc;
  audit(state, actor, "publication.rescheduled", "publication", publication.id, publication.workspaceId);
  return publication;
}

export function bulkSchedule(
  state: PostveraState,
  actor: ActorContext,
  input: { workspaceId: string; contentIds: string[]; days: 7 | 30 },
) {
  requirePermission(actor, "content.schedule", input.workspaceId);
  const workspace = getWorkspace(state, actor, input.workspaceId);
  const slots = state.postingSlots.filter((item) => item.workspaceId === input.workspaceId);
  if (slots.length === 0) throw new PostveraError("invalid_schedule", "No posting slots configured");
  const dates = generateSlotDates({
    slots,
    timezone: workspace.timezone,
    days: input.days,
    count: input.contentIds.length,
  });
  if (dates.length < input.contentIds.length) {
    throw new PostveraError(
      "invalid_schedule",
      `Only ${dates.length} slots available in ${input.days} days`,
      400,
    );
  }
  for (const contentId of input.contentIds) {
    const content = state.contents.find((item) => item.id === contentId);
    if (!content || content.workspaceId !== input.workspaceId) {
      throw new PostveraError("not_found", "Content not found in this workspace", 404);
    }
  }
  return input.contentIds.map((contentId, index) => {
    const date = dates[index];
    if (!date) throw new PostveraError("invalid_schedule", "Slot missing");
    return scheduleContent(state, actor, { contentId, scheduledAtUtc: date.toISOString() });
  });
}

export function addComment(
  state: PostveraState,
  actor: ActorContext,
  input: { contentId: string; body: string; kind: "comment" | "changes_requested" },
) {
  const content = state.contents.find((item) => item.id === input.contentId);
  if (!content) throw new PostveraError("not_found", "Content not found", 404);
  requirePermission(actor, "content.comment", content.workspaceId);
  const comment = {
    id: id("comment"),
    workspaceId: content.workspaceId,
    contentId: content.id,
    authorId: actor.userId,
    authorName: actor.name,
    body: input.body,
    kind: input.kind,
    createdAt: nowIso(),
  };
  state.comments.unshift(comment);
  if (input.kind === "changes_requested" && content.approvalMode === "approval") {
    content.status = "changes_requested";
    content.approvedVersion = null;
    for (const publication of state.publications.filter((item) => item.contentId === content.id)) {
      if (["scheduled", "queued", "held", "paused"].includes(publication.status)) {
        publication.status = "waiting_approval";
      }
    }
  }
  audit(state, actor, `content.${input.kind}`, "content", content.id, content.workspaceId);
  return comment;
}

export function decideApproval(
  state: PostveraState,
  actor: ActorContext,
  input: { contentId: string; decision: "approved" | "rejected"; body?: string },
) {
  const content = state.contents.find((item) => item.id === input.contentId);
  if (!content) throw new PostveraError("not_found", "Content not found", 404);
  requirePermission(actor, "content.approve", content.workspaceId);
  if (content.approvalMode !== "approval" || content.status !== "waiting_approval") {
    throw new PostveraError("invalid_state", "Content is not waiting for approval", 409);
  }
  const comment = {
    id: id("comment"),
    workspaceId: content.workspaceId,
    contentId: content.id,
    authorId: actor.userId,
    authorName: actor.name,
    body: input.body ?? input.decision,
    kind: input.decision,
    createdAt: nowIso(),
  };
  state.comments.unshift(comment);
  if (input.decision === "approved") {
    content.approvedVersion = content.version;
    content.status = "scheduled";
    for (const publication of state.publications.filter((item) => item.contentId === content.id)) {
      if (publication.status === "waiting_approval") {
        publication.status = isMissed(publication.scheduledAtUtc) ? "held" : "scheduled";
      }
    }
  } else {
    content.status = "changes_requested";
    content.approvedVersion = null;
    for (const publication of state.publications.filter((item) => item.contentId === content.id)) {
      if (["scheduled", "queued", "held", "paused"].includes(publication.status)) {
        publication.status = "waiting_approval";
      }
    }
  }
  audit(state, actor, `content.${input.decision}`, "content", content.id, content.workspaceId);
  return content;
}

export function pauseWorkspace(
  state: PostveraState,
  actor: ActorContext,
  workspaceId: string,
  paused: boolean,
) {
  requirePermission(actor, "publishing.pause", workspaceId);
  const workspace = getWorkspace(state, actor, workspaceId);
  workspace.paused = paused;
  for (const publication of state.publications.filter((item) => item.workspaceId === workspaceId)) {
    if (paused && publication.status === "scheduled") publication.status = "paused";
    if (!paused && publication.status === "paused") {
      const connection = state.connections.find((item) => item.id === publication.socialConnectionId);
      const content = state.contents.find((item) => item.id === publication.contentId);
      publication.status =
        content?.approvalMode === "approval" && content.approvedVersion !== content.version
          ? "waiting_approval"
          : connection?.status === "disconnected" || connection?.status === "revoked"
            ? "held"
            : isMissed(publication.scheduledAtUtc)
              ? "held"
              : "scheduled";
    }
  }
  audit(
    state,
    actor,
    paused ? "workspace.paused" : "workspace.resumed",
    "workspace",
    workspaceId,
    workspaceId,
  );
  return workspace;
}

export function upsertPostingSlot(
  state: PostveraState,
  actor: ActorContext,
  input: { workspaceId: string; weekday: number; localTime: string; label?: string },
) {
  requirePermission(actor, "workspace.manage", input.workspaceId);
  getWorkspace(state, actor, input.workspaceId);
  const slot = {
    id: id("slot"),
    workspaceId: input.workspaceId,
    weekday: input.weekday,
    localTime: input.localTime,
    platforms: ["facebook", "instagram", "tiktok"] as Platform[],
    label: input.label ?? input.localTime,
  };
  state.postingSlots.push(slot);
  audit(state, actor, "posting_slot.created", "posting_slot", slot.id, input.workspaceId);
  return slot;
}
