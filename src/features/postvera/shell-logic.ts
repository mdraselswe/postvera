import type { NotificationRecord, PostveraState, WorkspaceRecord } from "@/domain/postvera/types";

/**
 * Pure app-shell logic: workspace selection, per-workspace filtering,
 * global search and notification routing. Everything here works on the
 * already-authorized scoped state from the server, so search/filtering can
 * never reach another client's data.
 */

export const ALL_WORKSPACES = "all";
export type WorkspaceSelection = typeof ALL_WORKSPACES | string;

/**
 * Resolve the active workspace from the URL value first, then the stored
 * preference. "All workspaces" exists only when the actor is authorized
 * for more than one; a single-workspace (client) actor is pinned to it.
 * Unknown/unauthorized ids fall back instead of leaking or erroring.
 */
export function resolveWorkspaceSelection(
  workspaces: readonly WorkspaceRecord[],
  urlValue: string | null | undefined,
  storedValue: string | null | undefined,
): WorkspaceSelection {
  const first = workspaces[0];
  if (!first) return ALL_WORKSPACES;
  if (workspaces.length === 1) return first.id;
  for (const candidate of [urlValue, storedValue]) {
    if (candidate === ALL_WORKSPACES) return ALL_WORKSPACES;
    if (candidate && workspaces.some((workspace) => workspace.id === candidate)) return candidate;
  }
  return ALL_WORKSPACES;
}

/** The concrete workspace id, or null when "all workspaces" is selected. */
export function selectedWorkspaceId(selection: WorkspaceSelection): string | null {
  return selection === ALL_WORKSPACES ? null : selection;
}

/**
 * Filter scoped state down to one workspace for dashboard pages.
 * Organization-wide rows (org, plan, org-wide members/invitations,
 * personal/org notifications) stay; workspace rows must match.
 */
export function filterStateByWorkspace(state: PostveraState, selection: WorkspaceSelection): PostveraState {
  const workspaceId = selectedWorkspaceId(selection);
  if (!workspaceId) return state;
  const inWorkspace = <T extends { workspaceId: string }>(rows: T[]) =>
    rows.filter((row) => row.workspaceId === workspaceId);
  const maybeWorkspace = <T extends { workspaceId: string | null }>(rows: T[]) =>
    rows.filter((row) => row.workspaceId === null || row.workspaceId === workspaceId);
  return {
    ...state,
    workspaces: state.workspaces.filter((workspace) => workspace.id === workspaceId),
    members: maybeWorkspace(state.members),
    invitations: maybeWorkspace(state.invitations),
    brandKits: inWorkspace(state.brandKits),
    connections: inWorkspace(state.connections),
    media: inWorkspace(state.media),
    contents: inWorkspace(state.contents),
    variants: inWorkspace(state.variants),
    publications: inWorkspace(state.publications),
    attempts: inWorkspace(state.attempts),
    comments: inWorkspace(state.comments),
    packagePeriods: inWorkspace(state.packagePeriods),
    quotaLedger: inWorkspace(state.quotaLedger),
    postingSlots: inWorkspace(state.postingSlots),
    notifications: maybeWorkspace(state.notifications),
    auditLogs: maybeWorkspace(state.auditLogs),
    outbox: inWorkspace(state.outbox),
  };
}

export type SearchKind = "workspace" | "content" | "media" | "publication" | "connection" | "comment";

export interface SearchResult {
  /** Stable key, also used as the highlight target (`kind:id`). */
  key: string;
  kind: SearchKind;
  id: string;
  workspaceId: string;
  workspaceName: string;
  title: string;
  subtitle: string;
  /** App route (without locale) that shows this entity. */
  route: string;
}

const KIND_ROUTE: Record<SearchKind, string> = {
  workspace: "/app/clients",
  content: "/app/content",
  media: "/app/media",
  publication: "/app/publishing",
  connection: "/app/settings",
  comment: "/app/calendar",
};

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * Search the authorized scoped state. Every query token must match.
 * Title matches rank above subtitle matches; results are capped.
 */
export function searchPostvera(state: PostveraState, query: string, limit = 12): SearchResult[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const workspaceName = (workspaceId: string) =>
    state.workspaces.find((workspace) => workspace.id === workspaceId)?.name ?? "";
  const contentTitle = (contentId: string) =>
    state.contents.find((content) => content.id === contentId)?.title ?? "";

  const candidates: { result: SearchResult; haystack: string; titleHaystack: string }[] = [];
  const add = (result: Omit<SearchResult, "key" | "route" | "workspaceName">, extra: string) => {
    candidates.push({
      result: {
        ...result,
        key: `${result.kind}:${result.id}`,
        route: KIND_ROUTE[result.kind],
        workspaceName: workspaceName(result.workspaceId),
      },
      titleHaystack: normalize(result.title),
      haystack: normalize(`${result.title} ${result.subtitle} ${extra} ${workspaceName(result.workspaceId)}`),
    });
  };

  for (const workspace of state.workspaces) {
    add(
      {
        kind: "workspace",
        id: workspace.id,
        workspaceId: workspace.id,
        title: workspace.name,
        subtitle: workspace.industry || workspace.timezone,
      },
      `${workspace.slug} ${workspace.approvalMode}`,
    );
  }
  for (const content of state.contents) {
    const variantText = state.variants
      .filter((variant) => variant.contentId === content.id)
      .map((variant) => `${variant.platform} ${variant.caption} ${variant.hashtags.join(" ")}`)
      .join(" ");
    add(
      {
        kind: "content",
        id: content.id,
        workspaceId: content.workspaceId,
        title: content.title,
        subtitle: content.status.replaceAll("_", " "),
      },
      `${content.internalNote} ${variantText}`,
    );
  }
  for (const media of state.media) {
    add(
      {
        kind: "media",
        id: media.id,
        workspaceId: media.workspaceId,
        title: media.fileName,
        subtitle: `${media.source.replaceAll("_", " ")} · ${media.status}`,
      },
      `${media.note} ${media.mimeType}`,
    );
  }
  for (const publication of state.publications) {
    add(
      {
        kind: "publication",
        id: publication.id,
        workspaceId: publication.workspaceId,
        title: contentTitle(publication.contentId) || publication.platform,
        subtitle: `${publication.platform} · ${publication.status.replaceAll("_", " ")}`,
      },
      publication.lastErrorMessage ?? "",
    );
  }
  for (const connection of state.connections) {
    add(
      {
        kind: "connection",
        id: connection.id,
        workspaceId: connection.workspaceId,
        title: connection.displayName,
        subtitle: `${connection.platform} · ${connection.status.replaceAll("_", " ")}`,
      },
      connection.username ?? "",
    );
  }
  for (const comment of state.comments) {
    add(
      {
        kind: "comment",
        id: comment.id,
        workspaceId: comment.workspaceId,
        title: comment.body,
        subtitle: `${comment.authorName} · ${contentTitle(comment.contentId)}`,
      },
      comment.kind,
    );
  }

  // Short tokens must match a word prefix ("client c" must not match
  // every row containing the letter c); longer tokens may match inside.
  const matches = (haystack: string, token: string) => {
    const words = haystack.split(/[^a-z0-9]+/);
    if (token.length === 1) return words.includes(token);
    return words.some((word) => word.startsWith(token)) || (token.length >= 4 && haystack.includes(token));
  };
  return candidates
    .filter((candidate) => tokens.every((token) => matches(candidate.haystack, token)))
    .map((candidate) => ({
      candidate,
      score: tokens.reduce(
        (sum, token) =>
          sum +
          (candidate.titleHaystack.startsWith(token) ? 3 : matches(candidate.titleHaystack, token) ? 2 : 1),
        0,
      ),
    }))
    .sort((a, b) => b.score - a.score || a.candidate.result.title.localeCompare(b.candidate.result.title))
    .slice(0, limit)
    .map(({ candidate }) => candidate.result);
}

export function unreadNotificationCount(notifications: readonly NotificationRecord[]): number {
  return notifications.filter((notification) => !notification.readAt).length;
}

/** Where a notification takes the user, by kind. */
export function notificationRoute(notification: NotificationRecord): string {
  switch (notification.kind) {
    case "published":
    case "publication_failed":
    case "publication_held":
    case "tiktok_inbox":
      return "/app/publishing";
    case "social_disconnected":
      return "/app/settings";
    case "approval_requested":
      return "/app/calendar";
    case "invitation_accepted":
      return "/app/clients";
    case "content_scheduled":
    case "duplicate_warning":
      return "/app/content";
    default:
      return notification.workspaceId ? "/app/calendar" : "/app";
  }
}

/** Sort newest first without mutating the input. */
export function sortedNotifications(notifications: readonly NotificationRecord[]): NotificationRecord[] {
  return [...notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
