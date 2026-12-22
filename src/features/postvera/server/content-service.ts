import { validateMedia } from "@/domain/postvera/media";
import { PostveraError, requirePermission } from "@/domain/postvera/permissions";
import { currentPackagePeriod } from "@/domain/postvera/quota";
import {
  PLATFORMS,
  type ActorContext,
  type ApprovalMode,
  type MediaSource,
  type Platform,
  type PostveraState,
} from "@/domain/postvera/types";
import { audit, getWorkspace, id, nowIso, slugify } from "./service";

export function createMediaRecord(
  state: PostveraState,
  actor: ActorContext,
  input: {
    workspaceId: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    source: MediaSource;
    note?: string;
    linkedFromId?: string | null;
    checksum?: string | null;
    width?: number | null;
    height?: number | null;
    durationSeconds?: number | null;
  },
) {
  requirePermission(actor, "media.upload", input.workspaceId);
  getWorkspace(state, actor, input.workspaceId);
  if (input.source === "agency_final") requirePermission(actor, "media.manage", input.workspaceId);
  if (input.linkedFromId) {
    const linked = state.media.find((item) => item.id === input.linkedFromId);
    if (!linked || linked.workspaceId !== input.workspaceId) {
      throw new PostveraError("not_found", "Linked media not found in this workspace", 404);
    }
  }
  validateMedia(input);
  const limits = state.planLimits.find((item) => item.organizationId === actor.organizationId);
  const workspaceIds = new Set(
    state.workspaces.filter((item) => item.organizationId === actor.organizationId).map((item) => item.id),
  );
  const used = state.media
    .filter((item) => workspaceIds.has(item.workspaceId) && item.status !== "archived")
    .reduce((total, item) => total + item.sizeBytes, 0);
  if (limits && used + input.sizeBytes > limits.maxStorageBytes) {
    throw new PostveraError("plan_limit", "Storage plan limit reached", 403);
  }
  const mediaId = id("media");
  const media = {
    id: mediaId,
    workspaceId: input.workspaceId,
    uploaderId: actor.userId,
    source: input.source,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    storageKey: `workspaces/${input.workspaceId}/${mediaId}-${slugify(input.fileName)}`,
    checksum: input.checksum ?? null,
    width: input.width ?? null,
    height: input.height ?? null,
    durationSeconds: input.durationSeconds ?? null,
    status: "uploading" as const,
    note: input.note ?? "",
    linkedFromId: input.linkedFromId ?? null,
    createdAt: nowIso(),
  };
  state.media.unshift(media);
  audit(state, actor, "media.upload_started", "media", media.id, input.workspaceId);
  return media;
}

export function completeMedia(
  state: PostveraState,
  actor: ActorContext,
  mediaId: string,
  verified: { sizeBytes: number; width?: number | null; height?: number | null },
) {
  const media = state.media.find((item) => item.id === mediaId);
  if (!media) throw new PostveraError("not_found", "Media not found", 404);
  requirePermission(actor, "media.upload", media.workspaceId);
  if (verified.sizeBytes !== media.sizeBytes) {
    media.status = "failed";
    throw new PostveraError("invalid_media", "Uploaded size does not match declared size", 400);
  }
  media.status = "ready";
  media.width = verified.width ?? media.width;
  media.height = verified.height ?? media.height;
  audit(state, actor, "media.ready", "media", media.id, media.workspaceId);
  return media;
}

export function archiveMedia(state: PostveraState, actor: ActorContext, mediaId: string) {
  const media = state.media.find((item) => item.id === mediaId);
  if (!media) throw new PostveraError("not_found", "Media not found", 404);
  requirePermission(actor, "media.manage", media.workspaceId);
  media.status = "archived";
  audit(state, actor, "media.archived", "media", media.id, media.workspaceId);
  return media;
}

export interface VariantInput {
  platform: Platform;
  caption?: string;
  hashtags?: string[];
  firstComment?: string;
  mediaIds?: string[];
  coverMediaId?: string | null;
  socialConnectionId?: string | null;
  options?: Record<string, string | boolean>;
}

export function createContent(
  state: PostveraState,
  actor: ActorContext,
  input: {
    workspaceId: string;
    title: string;
    internalNote?: string;
    approvalMode?: ApprovalMode;
    variants: VariantInput[];
  },
) {
  requirePermission(actor, "content.create", input.workspaceId);
  const workspace = getWorkspace(state, actor, input.workspaceId);
  if (input.variants.length === 0)
    throw new PostveraError("invalid_content", "At least one platform variant is required");
  if (new Set(input.variants.map((variant) => variant.platform)).size !== input.variants.length) {
    throw new PostveraError("invalid_content", "Only one variant per platform is allowed");
  }
  for (const variant of input.variants) assertVariantScope(state, input.workspaceId, variant);
  const period = currentPackagePeriod(state, input.workspaceId);
  const content = {
    id: id("content"),
    workspaceId: input.workspaceId,
    title: input.title.trim(),
    internalNote: input.internalNote ?? "",
    status: "draft" as const,
    approvalMode: input.approvalMode ?? workspace.approvalMode,
    version: 1,
    approvedVersion: null,
    packagePeriodId: period?.id ?? null,
    createdBy: actor.userId,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  state.contents.unshift(content);
  for (const variantInput of input.variants) {
    state.variants.push({
      id: id("variant"),
      contentId: content.id,
      workspaceId: input.workspaceId,
      platform: variantInput.platform,
      socialConnectionId: variantInput.socialConnectionId ?? null,
      caption: variantInput.caption ?? "",
      hashtags: variantInput.hashtags ?? [],
      firstComment: variantInput.firstComment ?? "",
      mediaIds: variantInput.mediaIds ?? [],
      coverMediaId: variantInput.coverMediaId ?? null,
      scheduledAtUtc: null,
      timezone: workspace.timezone,
      options: variantInput.options ?? {},
    });
  }
  audit(state, actor, "content.created", "content", content.id, input.workspaceId);
  return content;
}

function assertVariantScope(state: PostveraState, workspaceId: string, variant: VariantInput) {
  assertMediaScope(state, workspaceId, variant.mediaIds ?? []);
  if (variant.coverMediaId) assertMediaScope(state, workspaceId, [variant.coverMediaId]);
  if (variant.socialConnectionId) {
    const connection = state.connections.find((item) => item.id === variant.socialConnectionId);
    if (!connection || connection.workspaceId !== workspaceId || connection.platform !== variant.platform) {
      throw new PostveraError("not_found", "Social connection not found for this platform", 404);
    }
  }
}

function assertMediaScope(state: PostveraState, workspaceId: string, mediaIds: string[]) {
  for (const mediaId of mediaIds) {
    const media = state.media.find((item) => item.id === mediaId);
    if (!media || media.workspaceId !== workspaceId) {
      throw new PostveraError("not_found", "Media not found in this workspace", 404);
    }
    if (media.status !== "ready") {
      throw new PostveraError("invalid_media", "Only ready media can be attached", 400);
    }
  }
}

export function updateVariant(
  state: PostveraState,
  actor: ActorContext,
  variantId: string,
  patch: Partial<VariantInput>,
) {
  const variant = state.variants.find((item) => item.id === variantId);
  if (!variant) throw new PostveraError("not_found", "Variant not found", 404);
  requirePermission(actor, "content.edit", variant.workspaceId);
  const content = state.contents.find((item) => item.id === variant.contentId);
  if (!content) throw new PostveraError("not_found", "Content not found", 404);
  if (["published", "partially_published", "archived"].includes(content.status)) {
    throw new PostveraError("invalid_state", "Published content cannot be edited", 409);
  }
  // Patch objects built from optional action fields carry explicit
  // undefined values; assigning them would erase stored fields (e.g.
  // mediaIds) and break persistence. Only defined values are applied.
  const definedPatch = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<VariantInput>;
  assertVariantScope(state, variant.workspaceId, { ...variant, ...definedPatch });
  Object.assign(variant, definedPatch);
  content.version += 1;
  content.updatedAt = nowIso();
  if (content.approvalMode === "approval") {
    content.approvedVersion = null;
    if (["scheduled", "waiting_approval", "held", "paused"].includes(content.status)) {
      content.status = "waiting_approval";
      for (const publication of state.publications.filter((item) => item.contentId === content.id)) {
        if (["scheduled", "queued", "held", "paused"].includes(publication.status)) {
          publication.status = "waiting_approval";
        }
      }
    }
  }
  audit(state, actor, "content.variant_updated", "content", variant.contentId, variant.workspaceId);
  return variant;
}

export function copyVariantToAllPlatforms(
  state: PostveraState,
  actor: ActorContext,
  contentId: string,
  sourcePlatform: Platform,
) {
  const content = state.contents.find((item) => item.id === contentId);
  if (!content) throw new PostveraError("not_found", "Content not found", 404);
  requirePermission(actor, "content.edit", content.workspaceId);
  const source = state.variants.find(
    (item) => item.contentId === contentId && item.platform === sourcePlatform,
  );
  if (!source) throw new PostveraError("not_found", "Source variant not found", 404);
  for (const platform of PLATFORMS) {
    if (platform === sourcePlatform) continue;
    const existing = state.variants.find(
      (item) => item.contentId === contentId && item.platform === platform,
    );
    if (existing) {
      existing.caption = source.caption;
      existing.hashtags = [...source.hashtags];
      existing.mediaIds = [...source.mediaIds];
    } else {
      state.variants.push({
        ...source,
        id: id("variant"),
        platform,
        socialConnectionId: null,
        scheduledAtUtc: null,
        hashtags: [...source.hashtags],
        mediaIds: [...source.mediaIds],
        options: { ...source.options },
      });
    }
  }
  content.version += 1;
  content.updatedAt = nowIso();
  if (content.approvalMode === "approval") {
    content.approvedVersion = null;
    content.status = "waiting_approval";
    for (const publication of state.publications.filter(
      (item) =>
        item.contentId === contentId && ["scheduled", "queued", "held", "paused"].includes(item.status),
    )) {
      publication.status = "waiting_approval";
    }
  }
  audit(state, actor, "content.copied_to_platforms", "content", contentId, content.workspaceId);
  return state.variants.filter((item) => item.contentId === contentId);
}

export function cloneContent(state: PostveraState, actor: ActorContext, contentId: string) {
  const original = state.contents.find((item) => item.id === contentId);
  if (!original) throw new PostveraError("not_found", "Content not found", 404);
  requirePermission(actor, "content.create", original.workspaceId);
  const variants = state.variants
    .filter((item) => item.contentId === contentId)
    .map((variant) => ({
      platform: variant.platform,
      caption: variant.caption,
      hashtags: [...variant.hashtags],
      firstComment: variant.firstComment,
      mediaIds: [...variant.mediaIds],
      coverMediaId: variant.coverMediaId,
      socialConnectionId: variant.socialConnectionId,
      options: { ...variant.options },
    }));
  return createContent(state, actor, {
    workspaceId: original.workspaceId,
    title: `${original.title} (copy)`,
    internalNote: original.internalNote,
    approvalMode: original.approvalMode,
    variants,
  });
}

export function createPackagePeriod(
  state: PostveraState,
  actor: ActorContext,
  input: { workspaceId: string; label: string; startsAt: string; endsAt: string; quotaTotal: number },
) {
  requirePermission(actor, "quota.manage", input.workspaceId);
  getWorkspace(state, actor, input.workspaceId);
  const period = { id: id("period"), ...input };
  state.packagePeriods.push(period);
  audit(state, actor, "package.created", "package_period", period.id, input.workspaceId);
  return period;
}
