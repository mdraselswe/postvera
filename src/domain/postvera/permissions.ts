import type { ActorContext, Permission, PostveraRole } from "./types";

const ALL: Permission[] = [
  "organization.manage",
  "workspace.create",
  "workspace.view",
  "workspace.manage",
  "member.invite",
  "member.manage",
  "social.connect",
  "social.disconnect",
  "media.upload",
  "media.manage",
  "content.create",
  "content.edit",
  "content.schedule",
  "content.publish",
  "content.approve",
  "content.comment",
  "quota.manage",
  "quota.override",
  "publishing.retry",
  "publishing.pause",
  "data.export",
  "admin.support",
];

export const ROLE_PERMISSIONS: Record<PostveraRole, readonly Permission[]> = {
  platform_admin: ALL,
  agency_owner: ALL.filter((permission) => permission !== "admin.support"),
  agency_manager: [
    "workspace.view",
    "workspace.manage",
    "member.invite",
    "social.connect",
    "media.upload",
    "media.manage",
    "content.create",
    "content.edit",
    "content.schedule",
    "content.publish",
    "content.comment",
    "quota.manage",
    "publishing.retry",
    "publishing.pause",
    "data.export",
  ],
  content_creator: [
    "workspace.view",
    "media.upload",
    "media.manage",
    "content.create",
    "content.edit",
    "content.schedule",
    "content.comment",
  ],
  client_owner: [
    "workspace.view",
    "workspace.manage",
    "member.invite",
    "social.connect",
    "social.disconnect",
    "media.upload",
    "content.comment",
    "content.approve",
    "data.export",
  ],
  client_approver: ["workspace.view", "media.upload", "content.comment", "content.approve"],
  client_viewer: ["workspace.view"],
  business_owner: ALL.filter(
    (permission) => permission !== "admin.support" && permission !== "quota.override",
  ),
};

const ORG_WIDE_ROLES: ReadonlySet<PostveraRole> = new Set([
  "platform_admin",
  "agency_owner",
  "business_owner",
]);

/**
 * Org-wide actors (owners, platform admin, org-wide managers) can reach
 * every workspace in their organization. A workspace-scoped manager has
 * orgWide=false and stays limited to their assigned workspaces.
 */
export function isOrgWideActor(actor: ActorContext): boolean {
  return actor.orgWide ?? ORG_WIDE_ROLES.has(actor.role);
}

export function roleForWorkspace(actor: ActorContext, workspaceId?: string): PostveraRole {
  if (!workspaceId || isOrgWideActor(actor)) return actor.role;
  return actor.workspaceRoles?.[workspaceId] ?? actor.role;
}

export function hasPermission(actor: ActorContext, permission: Permission, workspaceId?: string): boolean {
  return ROLE_PERMISSIONS[roleForWorkspace(actor, workspaceId)].includes(permission);
}

export function canAccessWorkspace(actor: ActorContext, workspaceId: string): boolean {
  if (isOrgWideActor(actor)) return true;
  return actor.workspaceIds.includes(workspaceId);
}

export class PostveraError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function requirePermission(actor: ActorContext, permission: Permission, workspaceId?: string): void {
  if (!hasPermission(actor, permission, workspaceId)) {
    throw new PostveraError("forbidden", `Missing permission: ${permission}`, 403);
  }
  if (workspaceId && !canAccessWorkspace(actor, workspaceId)) {
    // Deliberately indistinguishable from a missing workspace to avoid
    // leaking another client's existence.
    throw new PostveraError("not_found", "Workspace not found", 404);
  }
}

/**
 * Who may see/manage an invitation. Workspace invitations need member.invite
 * in that workspace; org-wide invitations are only for org-wide actors, so a
 * client owner never sees agency-wide invites (or their email addresses).
 */
export function canViewInvitation(
  actor: ActorContext,
  invitation: { organizationId: string; workspaceId: string | null },
): boolean {
  if (invitation.organizationId !== actor.organizationId) return false;
  if (invitation.workspaceId) {
    return (
      canAccessWorkspace(actor, invitation.workspaceId) &&
      hasPermission(actor, "member.invite", invitation.workspaceId)
    );
  }
  return isOrgWideActor(actor) && hasPermission(actor, "member.invite");
}

export function assertWorkspaceScope(
  actor: ActorContext,
  record: { workspaceId: string; organizationId?: string },
): void {
  if (record.organizationId && record.organizationId !== actor.organizationId) {
    throw new PostveraError("not_found", "Record not found", 404);
  }
  if (!canAccessWorkspace(actor, record.workspaceId)) {
    throw new PostveraError("not_found", "Record not found", 404);
  }
}
