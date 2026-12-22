import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { localePath } from "@/config/locale";
import { assertProductionEnv, isDemoMode, publicEnv, serverEnv } from "@/config/env";
import {
  canViewInvitation,
  hasPermission,
  isOrgWideActor,
  PostveraError,
  requirePermission,
  roleForWorkspace,
} from "@/domain/postvera/permissions";
import type { ActorContext, InvitationRecord, PostveraRole, PostveraState } from "@/domain/postvera/types";
import { getAuth } from "@/infrastructure/auth/auth";
import { getDb, schema } from "@/infrastructure/db/client";
import { buildInvitationEmail } from "@/infrastructure/email/invitation";
import { emailConfigured, sendEmail } from "@/infrastructure/email/send";
import {
  audit,
  bumpAggregateRevision,
  bumpDemoRevision,
  demoState,
  hashToken,
  id,
  nowIso,
  notify,
  stripInvitationTokenHash,
} from "./service";
import { DEMO_ACTORS } from "./seed";

/**
 * Invitation lifecycle: invite → email (or labelled local outbox) → accept.
 *
 * Security invariants:
 * - Tokens are 256-bit random, single-use, expiring; only the SHA-256 hash
 *   is stored (DB and demo state). Plaintext exists only in the email and,
 *   in local development only, in the one-time dev outbox link returned to
 *   the inviter. It is never logged, audited or included in scoped state.
 * - Resend rotates the token (old link dies); revoke invalidates it.
 * - Accept is a POST by a signed-in user whose email matches the invite.
 * - Outside local, invitations fail closed before creation when email is
 *   not configured, so nobody creates an invite that can never arrive.
 */

export const INVITATION_TTL_DAYS = 7;

const OWNER_ROLES: ReadonlySet<PostveraRole> = new Set(["agency_owner", "business_owner"]);
const CLIENT_ROLES: ReadonlySet<PostveraRole> = new Set(["client_owner", "client_approver", "client_viewer"]);

export function generateInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Invitation as clients may see it: no token hash, ever. */
export function publicInvitation(invitation: InvitationRecord): InvitationRecord {
  return stripInvitationTokenHash(invitation);
}

function assertRoleAllowedForOrganization(actor: ActorContext, role: PostveraRole): void {
  if (role === "platform_admin") {
    throw new PostveraError("forbidden_role", "Platform admin cannot be invited", 403);
  }
  const agencyOnly = role === "agency_owner" || CLIENT_ROLES.has(role);
  if (agencyOnly && actor.organizationType !== "agency") {
    throw new PostveraError("invalid_role", "That role is only available in an agency organization", 400);
  }
  if (role === "business_owner" && actor.organizationType !== "business") {
    throw new PostveraError("invalid_role", "That role is only available in a business organization", 400);
  }
}

/**
 * Role-escalation rules on top of the member.invite permission:
 * - owner roles only from an existing owner of the same kind (or platform admin)
 * - a client owner may only invite client approvers/viewers to their workspace
 * - managers may invite team/client roles, never owners
 */
function assertInviterCanGrant(actor: ActorContext, role: PostveraRole, workspaceId: string | null): void {
  if (workspaceId) {
    requirePermission(actor, "member.invite", workspaceId);
  } else {
    requirePermission(actor, "member.invite");
    if (!isOrgWideActor(actor)) {
      throw new PostveraError(
        "forbidden",
        "Organization-wide invitations require an organization-wide role",
        403,
      );
    }
  }
  if (actor.role === "platform_admin") return;
  if (OWNER_ROLES.has(role)) {
    if (actor.role !== role) {
      throw new PostveraError("forbidden_role", "Only an existing owner can invite another owner", 403);
    }
    return;
  }
  const inviterRole = workspaceId ? roleForWorkspace(actor, workspaceId) : actor.role;
  if (inviterRole === "client_owner" && role !== "client_approver" && role !== "client_viewer") {
    throw new PostveraError(
      "forbidden_role",
      "Client owners can only invite client approvers or viewers to their workspace",
      403,
    );
  }
  if (!hasPermission(actor, "member.invite", workspaceId ?? undefined)) {
    throw new PostveraError("forbidden", "Missing permission: member.invite", 403);
  }
}

export interface InviteMemberInput {
  email: string;
  role: PostveraRole;
  workspaceId: string | null;
}

export function inviteMember(
  state: PostveraState,
  actor: ActorContext,
  input: InviteMemberInput,
  now: Date = new Date(),
): { invitation: InvitationRecord; token: string } {
  const email = input.email.trim().toLowerCase();
  assertRoleAllowedForOrganization(actor, input.role);
  if ((CLIENT_ROLES.has(input.role) || input.role === "content_creator") && !input.workspaceId) {
    throw new PostveraError("workspace_required", "This role must be assigned to a workspace", 400);
  }
  if (OWNER_ROLES.has(input.role) && input.workspaceId) {
    throw new PostveraError("workspace_not_allowed", "Owner invitations are organization-wide", 400);
  }
  if (input.workspaceId) {
    const workspace = state.workspaces.find(
      (item) => item.id === input.workspaceId && item.organizationId === actor.organizationId,
    );
    if (!workspace) throw new PostveraError("not_found", "Workspace not found", 404);
  }
  assertInviterCanGrant(actor, input.role, input.workspaceId);
  if (email === actor.email.toLowerCase()) {
    throw new PostveraError("already_member", "You are already a member of this organization", 409);
  }
  const activeMember = state.members.some(
    (member) =>
      member.organizationId === actor.organizationId &&
      member.email.toLowerCase() === email &&
      member.status === "active" &&
      member.workspaceId === input.workspaceId,
  );
  if (activeMember) {
    throw new PostveraError(
      "already_member",
      "That email is already an active member with this assignment",
      409,
    );
  }
  for (const existing of state.invitations) {
    if (
      existing.organizationId === actor.organizationId &&
      existing.email === email &&
      existing.workspaceId === input.workspaceId &&
      existing.status === "pending"
    ) {
      if (new Date(existing.expiresAt).getTime() > now.getTime()) {
        throw new PostveraError(
          "duplicate_invitation",
          "A pending invitation already exists for that email; resend it instead",
          409,
        );
      }
      existing.status = "expired";
    }
  }
  const limits = state.planLimits.find((item) => item.organizationId === actor.organizationId);
  const memberCount = state.members.filter(
    (item) => item.organizationId === actor.organizationId && item.status === "active",
  ).length;
  if (limits && memberCount >= limits.maxTeamMembers && input.role !== "client_viewer") {
    throw new PostveraError("plan_limit", "Team member plan limit reached", 403);
  }
  const token = generateInvitationToken();
  const invitation: InvitationRecord = {
    id: id("invite"),
    organizationId: actor.organizationId,
    workspaceId: input.workspaceId,
    email,
    role: input.role,
    status: "pending",
    tokenHash: hashToken(token),
    invitedBy: actor.userId,
    deliveryStatus: "pending",
    deliveryProvider: null,
    deliveryErrorCode: null,
    lastSentAt: null,
    acceptedAt: null,
    acceptedByUserId: null,
    expiresAt: new Date(now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: now.toISOString(),
  };
  state.invitations.unshift(invitation);
  audit(state, actor, "member.invited", "invitation", invitation.id, input.workspaceId, {
    role: input.role,
  });
  return { invitation, token };
}

function findManageableInvitation(
  state: PostveraState,
  actor: ActorContext,
  invitationId: string,
): InvitationRecord {
  const invitation = state.invitations.find(
    (item) => item.id === invitationId && item.organizationId === actor.organizationId,
  );
  if (!invitation || !canViewInvitation(actor, invitation)) {
    throw new PostveraError("not_found", "Invitation not found", 404);
  }
  assertInviterCanGrant(actor, invitation.role, invitation.workspaceId);
  return invitation;
}

/** Rotate the token and expiry; the previous accept link stops working. */
export function resendInvitation(
  state: PostveraState,
  actor: ActorContext,
  invitationId: string,
  now: Date = new Date(),
): { invitation: InvitationRecord; token: string } {
  const invitation = findManageableInvitation(state, actor, invitationId);
  if (invitation.status === "accepted" || invitation.status === "revoked") {
    throw new PostveraError(
      "invalid_state",
      `A ${invitation.status} invitation cannot be resent; create a new invitation`,
      409,
    );
  }
  const token = generateInvitationToken();
  invitation.tokenHash = hashToken(token);
  invitation.status = "pending";
  invitation.expiresAt = new Date(now.getTime() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  invitation.deliveryStatus = "pending";
  invitation.deliveryProvider = null;
  invitation.deliveryErrorCode = null;
  audit(state, actor, "invitation.resent", "invitation", invitation.id, invitation.workspaceId, {
    role: invitation.role,
  });
  return { invitation, token };
}

export function revokeInvitation(
  state: PostveraState,
  actor: ActorContext,
  invitationId: string,
): InvitationRecord {
  const invitation = findManageableInvitation(state, actor, invitationId);
  if (invitation.status === "accepted") {
    throw new PostveraError("invalid_state", "An accepted invitation cannot be revoked", 409);
  }
  if (invitation.status !== "revoked") {
    // Status is authoritative: accept requires pending, so the link dies
    // immediately. The hash stays so preview can report "revoked" instead
    // of a misleading "invalid"; resend always rotates in a fresh token.
    invitation.status = "revoked";
    audit(state, actor, "invitation.revoked", "invitation", invitation.id, invitation.workspaceId, {
      role: invitation.role,
    });
  }
  return invitation;
}

export function findInvitationByToken(state: PostveraState, token: string): InvitationRecord | undefined {
  const candidate = Buffer.from(hashToken(token));
  return state.invitations.find((invitation) => {
    if (!invitation.tokenHash) return false;
    const stored = Buffer.from(invitation.tokenHash);
    return stored.length === candidate.length && timingSafeEqual(stored, candidate);
  });
}

export interface InvitationPreview {
  status: "pending" | "accepted" | "revoked" | "expired" | "invalid";
  email: string | null;
  role: PostveraRole | null;
  organizationName: string | null;
  workspaceName: string | null;
  expiresAt: string | null;
  demo: boolean;
  signedInEmail: string | null;
  emailMatches: boolean;
}

function previewFromState(
  state: PostveraState,
  token: string,
  demo: boolean,
  signedInEmail: string | null,
  now: Date,
): InvitationPreview {
  const invitation = findInvitationByToken(state, token);
  if (!invitation) {
    return {
      status: "invalid",
      email: null,
      role: null,
      organizationName: null,
      workspaceName: null,
      expiresAt: null,
      demo,
      signedInEmail,
      emailMatches: false,
    };
  }
  const status =
    invitation.status === "pending" && new Date(invitation.expiresAt).getTime() <= now.getTime()
      ? "expired"
      : invitation.status;
  return {
    status,
    email: invitation.email,
    role: invitation.role,
    organizationName: state.organizations.find((item) => item.id === invitation.organizationId)?.name ?? null,
    workspaceName: invitation.workspaceId
      ? (state.workspaces.find((item) => item.id === invitation.workspaceId)?.name ?? null)
      : null,
    expiresAt: invitation.expiresAt,
    demo,
    signedInEmail,
    emailMatches: signedInEmail?.toLowerCase() === invitation.email,
  };
}

export interface AcceptUser {
  userId: string;
  email: string;
  name: string;
}

/** Demo/state accept. DB mode uses the transactional path below instead. */
export function acceptInvitationInState(
  state: PostveraState,
  token: string,
  user: AcceptUser,
  now: Date = new Date(),
): { invitation: InvitationRecord; alreadyAccepted: boolean } {
  const invitation = findInvitationByToken(state, token);
  if (!invitation) {
    throw new PostveraError("invitation_invalid", "This invitation link is not valid", 404);
  }
  if (user.email.toLowerCase() !== invitation.email) {
    throw new PostveraError(
      "invitation_email_mismatch",
      "Sign in with the email address this invitation was sent to",
      403,
    );
  }
  if (invitation.status === "accepted") {
    if (invitation.acceptedByUserId === user.userId) return { invitation, alreadyAccepted: true };
    throw new PostveraError("invitation_already_accepted", "This invitation was already accepted", 409);
  }
  if (invitation.status === "revoked") {
    throw new PostveraError("invitation_revoked", "This invitation was revoked", 410);
  }
  if (invitation.status === "expired" || new Date(invitation.expiresAt).getTime() <= now.getTime()) {
    invitation.status = "expired";
    throw new PostveraError("invitation_expired", "This invitation has expired", 410);
  }
  invitation.status = "accepted";
  invitation.acceptedAt = now.toISOString();
  invitation.acceptedByUserId = user.userId;
  // Hash retained for accepted-state preview/idempotent retry; the status
  // check above makes the token single-use.
  const existing = state.members.find(
    (member) =>
      member.organizationId === invitation.organizationId &&
      member.workspaceId === invitation.workspaceId &&
      (member.userId === user.userId || member.email.toLowerCase() === invitation.email),
  );
  if (existing) {
    existing.userId = user.userId;
    existing.email = invitation.email;
    existing.name = user.name;
    existing.role = invitation.role;
    existing.status = "active";
  } else {
    state.members.push({
      id: id("member"),
      organizationId: invitation.organizationId,
      workspaceId: invitation.workspaceId,
      userId: user.userId,
      email: invitation.email,
      name: user.name,
      role: invitation.role,
      status: "active",
      createdAt: now.toISOString(),
    });
  }
  const auditActor: ActorContext = {
    userId: user.userId,
    email: user.email,
    name: user.name,
    organizationId: invitation.organizationId,
    organizationType: "agency",
    role: invitation.role,
    workspaceIds: invitation.workspaceId ? [invitation.workspaceId] : [],
    orgWide: invitation.workspaceId === null,
    demo: false,
  };
  audit(state, auditActor, "invitation.accepted", "invitation", invitation.id, invitation.workspaceId, {
    role: invitation.role,
  });
  notify(
    state,
    invitation.workspaceId,
    null,
    "invitation_accepted",
    "Invitation accepted",
    `A ${invitation.role.replaceAll("_", " ")} joined via invitation.`,
    invitation.organizationId,
  );
  return { invitation, alreadyAccepted: false };
}

/**
 * Fail closed outside local when no email provider is configured: creating
 * (or rotating) an invitation whose link can never be delivered would only
 * strand the invitee. Local development uses the labelled dev outbox link.
 */
export function assertInvitationEmailAvailable(): void {
  const env = serverEnv();
  if (env.APP_ENV !== "local" && !emailConfigured(env)) {
    throw new PostveraError(
      "email_not_configured",
      "Transactional email is not configured, so invitations cannot be sent yet",
      503,
    );
  }
}

export function invitationAcceptUrl(base: string, locale: "bn" | "en", token: string): string {
  return `${base.replace(/\/$/, "")}${localePath(locale, `/auth/accept-invitation/${token}`)}`;
}

export interface DispatchResult {
  /** Local development only: one-time labelled outbox link for the inviter. */
  devAcceptUrl?: string;
}

/**
 * Deliver the invitation email and record the outcome on the invitation.
 * Never throws for provider failures — the invitation stays pending with a
 * `failed` delivery status so the inviter can resend (which rotates the
 * token). Never logs the token or message body.
 */
export async function dispatchInvitationEmail(input: {
  actor: ActorContext;
  state: PostveraState;
  invitation: InvitationRecord;
  token: string;
  locale: "bn" | "en";
  origin: string | null;
}): Promise<DispatchResult> {
  const { actor, state, invitation, token, locale } = input;
  const env = serverEnv();
  const base =
    env.BETTER_AUTH_URL ?? input.origin ?? publicEnv.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const acceptUrl = invitationAcceptUrl(base, locale, token);
  const devAcceptUrl = env.APP_ENV === "local" ? acceptUrl : undefined;

  if (!emailConfigured(env)) {
    invitation.deliveryStatus = actor.demo ? "local_outbox" : "not_configured";
    invitation.deliveryProvider = actor.demo ? "local_outbox" : "unconfigured";
    invitation.deliveryErrorCode = actor.demo ? null : "email_not_configured";
    invitation.lastSentAt = actor.demo ? nowIso() : null;
    audit(state, actor, "invitation.delivery", "invitation", invitation.id, invitation.workspaceId, {
      deliveryStatus: invitation.deliveryStatus,
      provider: invitation.deliveryProvider,
    });
    return { devAcceptUrl };
  }
  try {
    const result = await sendEmail(
      buildInvitationEmail({
        to: invitation.email,
        locale,
        organizationName:
          state.organizations.find((item) => item.id === invitation.organizationId)?.name ?? "Postvera",
        workspaceName: invitation.workspaceId
          ? (state.workspaces.find((item) => item.id === invitation.workspaceId)?.name ?? null)
          : null,
        inviterName: actor.name,
        role: invitation.role,
        acceptUrl,
        expiresAt: invitation.expiresAt,
      }),
    );
    invitation.deliveryStatus = result.delivered ? "sent" : "not_configured";
    invitation.deliveryProvider = result.provider;
    invitation.deliveryErrorCode = result.delivered ? null : "email_not_configured";
    invitation.lastSentAt = result.delivered ? nowIso() : null;
  } catch {
    invitation.deliveryStatus = "failed";
    invitation.deliveryProvider = "resend";
    invitation.deliveryErrorCode = "provider_error";
    invitation.lastSentAt = null;
  }
  audit(state, actor, "invitation.delivery", "invitation", invitation.id, invitation.workspaceId, {
    deliveryStatus: invitation.deliveryStatus,
    provider: invitation.deliveryProvider,
  });
  return { devAcceptUrl };
}

// --- Preview / accept entry points (demo state or PostgreSQL) ---

async function sessionUser(request: Request): Promise<(AcceptUser & { sessionId: string }) | null> {
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return null;
    return {
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      sessionId: session.session.id,
    };
  } catch {
    return null;
  }
}

/**
 * DB-mode guard the aggregate state cannot see: org-wide members have no
 * workspace-member row, so check Better Auth membership before inviting an
 * existing org member again (unless the invite upgrades their org role).
 */
export async function assertNotAlreadyOrganizationMember(
  actor: ActorContext,
  input: InviteMemberInput,
): Promise<void> {
  if (actor.demo || input.workspaceId !== null) return;
  const db = getDb();
  const [invitee] = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.email, input.email.trim().toLowerCase()));
  if (!invitee) return;
  const [membership] = await db
    .select()
    .from(schema.member)
    .where(and(eq(schema.member.organizationId, actor.organizationId), eq(schema.member.userId, invitee.id)));
  if (!membership) return;
  const invitedRank = BA_ROLE_RANK[betterAuthRoleFor(input.role, null)] ?? 0;
  if (invitedRank <= (BA_ROLE_RANK[membership.role] ?? 0)) {
    throw new PostveraError("already_member", "That email is already a member of this organization", 409);
  }
}

export async function previewInvitation(request: Request, token: string): Promise<InvitationPreview> {
  const env = serverEnv();
  assertProductionEnv(env);
  if (isDemoMode(env)) {
    return previewFromState(demoState(), token, true, null, new Date());
  }
  const user = await sessionUser(request);
  const db = getDb();
  const [invitation] = await db
    .select()
    .from(schema.postveraInvitations)
    .where(eq(schema.postveraInvitations.tokenHash, hashToken(token)));
  if (!invitation) {
    return {
      status: "invalid",
      email: null,
      role: null,
      organizationName: null,
      workspaceName: null,
      expiresAt: null,
      demo: false,
      signedInEmail: user?.email ?? null,
      emailMatches: false,
    };
  }
  let status = invitation.status as InvitationPreview["status"];
  if (status === "pending" && invitation.expiresAt.getTime() <= Date.now()) {
    status = "expired";
    // Direct aggregate write: bump the revision first so a concurrent
    // aggregate persist cannot resurrect the pending invitation.
    await db.transaction(async (tx) => {
      await bumpAggregateRevision(tx, invitation.organizationId);
      await tx
        .update(schema.postveraInvitations)
        .set({ status: "expired", updatedAt: new Date() })
        .where(
          and(
            eq(schema.postveraInvitations.id, invitation.id),
            eq(schema.postveraInvitations.status, "pending"),
          ),
        );
    });
  }
  const [org] = await db
    .select()
    .from(schema.organization)
    .where(eq(schema.organization.id, invitation.organizationId));
  const [workspace] = invitation.workspaceId
    ? await db
        .select()
        .from(schema.postveraWorkspaces)
        .where(eq(schema.postveraWorkspaces.id, invitation.workspaceId))
    : [];
  return {
    status,
    email: invitation.email,
    role: invitation.role as PostveraRole,
    organizationName: org?.name ?? null,
    workspaceName: workspace?.name ?? null,
    expiresAt: invitation.expiresAt.toISOString(),
    demo: false,
    signedInEmail: user?.email ?? null,
    emailMatches: user?.email.toLowerCase() === invitation.email,
  };
}

/** Better Auth organization role for an accepted Postvera invitation. */
export function betterAuthRoleFor(role: PostveraRole, workspaceId: string | null): string {
  if (OWNER_ROLES.has(role)) return "owner";
  if (role === "agency_manager" && workspaceId === null) return "admin";
  return "member";
}

const BA_ROLE_RANK: Record<string, number> = { member: 1, admin: 2, owner: 3 };

export interface AcceptResult {
  status: "accepted" | "already_accepted";
  organizationId: string;
  workspaceId: string | null;
  role: PostveraRole;
  demo: boolean;
  /** Demo only: switchable demo actor id for the new member. */
  demoActorId?: string;
}

export async function acceptInvitation(request: Request, token: string): Promise<AcceptResult> {
  const env = serverEnv();
  assertProductionEnv(env);
  if (isDemoMode(env)) {
    const state = demoState();
    const invitation = findInvitationByToken(state, token);
    if (!invitation) {
      throw new PostveraError("invitation_invalid", "This invitation link is not valid", 404);
    }
    const known =
      DEMO_ACTORS.find((item) => item.email === invitation.email) ??
      state.members.find((item) => item.email === invitation.email);
    const user: AcceptUser = known
      ? { userId: known.userId, email: invitation.email, name: known.name }
      : {
          userId: `demo-user-${hashToken(invitation.email).slice(0, 12)}`,
          email: invitation.email,
          name: invitation.email.split("@")[0] ?? invitation.email,
        };
    const { alreadyAccepted } = acceptInvitationInState(state, token, user);
    if (!alreadyAccepted) bumpDemoRevision();
    return {
      status: alreadyAccepted ? "already_accepted" : "accepted",
      organizationId: invitation.organizationId,
      workspaceId: invitation.workspaceId,
      role: invitation.role,
      demo: true,
      demoActorId: user.userId,
    };
  }

  const user = await sessionUser(request);
  if (!user) {
    throw new PostveraError("unauthorized", "Sign in with the invited email to accept", 401);
  }
  const db = getDb();
  const tokenHash = hashToken(token);
  const [invitation] = await db
    .select()
    .from(schema.postveraInvitations)
    .where(eq(schema.postveraInvitations.tokenHash, tokenHash));
  if (!invitation) {
    throw new PostveraError("invitation_invalid", "This invitation link is not valid", 404);
  }
  if (user.email.toLowerCase() !== invitation.email) {
    throw new PostveraError(
      "invitation_email_mismatch",
      "Sign in with the email address this invitation was sent to",
      403,
    );
  }
  if (invitation.status === "accepted") {
    if (invitation.acceptedByUserId === user.userId) {
      return {
        status: "already_accepted",
        organizationId: invitation.organizationId,
        workspaceId: invitation.workspaceId,
        role: invitation.role as PostveraRole,
        demo: false,
      };
    }
    throw new PostveraError("invitation_already_accepted", "This invitation was already accepted", 409);
  }
  if (invitation.status === "revoked") {
    throw new PostveraError("invitation_revoked", "This invitation was revoked", 410);
  }
  if (invitation.status === "expired" || invitation.expiresAt.getTime() <= Date.now()) {
    await db.transaction(async (tx) => {
      await bumpAggregateRevision(tx, invitation.organizationId);
      await tx
        .update(schema.postveraInvitations)
        .set({ status: "expired", updatedAt: new Date() })
        .where(
          and(
            eq(schema.postveraInvitations.id, invitation.id),
            eq(schema.postveraInvitations.status, "pending"),
          ),
        );
    });
    throw new PostveraError("invitation_expired", "This invitation has expired", 410);
  }

  const role = invitation.role as PostveraRole;
  await db.transaction(async (tx) => {
    // Revision bump first: serializes against aggregate persists so a
    // stale aggregate cannot overwrite the accepted invitation/member.
    await bumpAggregateRevision(tx, invitation.organizationId);
    // Conditional claim: exactly one concurrent accept wins the token.
    const claimed = await tx
      .update(schema.postveraInvitations)
      .set({
        status: "accepted",
        acceptedAt: new Date(),
        acceptedByUserId: user.userId,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.postveraInvitations.id, invitation.id),
          eq(schema.postveraInvitations.tokenHash, tokenHash),
          eq(schema.postveraInvitations.status, "pending"),
          gt(schema.postveraInvitations.expiresAt, new Date()),
        ),
      )
      .returning({ id: schema.postveraInvitations.id });
    if (claimed.length === 0) {
      throw new PostveraError(
        "invitation_already_accepted",
        "This invitation was already accepted or is no longer valid",
        409,
      );
    }
    const baRole = betterAuthRoleFor(role, invitation.workspaceId);
    const [existingMembership] = await tx
      .select()
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, invitation.organizationId),
          eq(schema.member.userId, user.userId),
        ),
      );
    if (!existingMembership) {
      await tx.insert(schema.member).values({
        id: id("member"),
        organizationId: invitation.organizationId,
        userId: user.userId,
        role: baRole,
      });
    } else if ((BA_ROLE_RANK[baRole] ?? 0) > (BA_ROLE_RANK[existingMembership.role] ?? 0)) {
      await tx.update(schema.member).set({ role: baRole }).where(eq(schema.member.id, existingMembership.id));
    }
    if (invitation.workspaceId) {
      const values = {
        id: id("member"),
        organizationId: invitation.organizationId,
        workspaceId: invitation.workspaceId,
        userId: user.userId,
        email: invitation.email,
        name: user.name,
        role,
        status: "active",
      };
      await tx
        .insert(schema.postveraWorkspaceMembers)
        .values(values)
        .onConflictDoUpdate({
          target: [schema.postveraWorkspaceMembers.workspaceId, schema.postveraWorkspaceMembers.userId],
          set: {
            organizationId: values.organizationId,
            email: values.email,
            name: values.name,
            role: values.role,
            status: values.status,
          },
        });
    }
    await tx.insert(schema.postveraAuditLogs).values({
      id: id("audit"),
      organizationId: invitation.organizationId,
      workspaceId: invitation.workspaceId,
      actorId: user.userId,
      action: "invitation.accepted",
      entityType: "invitation",
      entityId: invitation.id,
      metadata: { role },
    });
    {
      await tx.insert(schema.postveraNotifications).values({
        id: id("notification"),
        organizationId: invitation.organizationId,
        workspaceId: invitation.workspaceId,
        userId: null,
        kind: "invitation_accepted",
        title: "Invitation accepted",
        body: `A ${role.replaceAll("_", " ")} joined via invitation.`,
      });
    }
    // Land the new member in the organization they just joined.
    await tx
      .update(schema.session)
      .set({ activeOrganizationId: invitation.organizationId })
      .where(eq(schema.session.id, user.sessionId));
  });
  return {
    status: "accepted",
    organizationId: invitation.organizationId,
    workspaceId: invitation.workspaceId,
    role,
    demo: false,
  };
}
