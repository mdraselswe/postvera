import { eq } from "drizzle-orm";
import { assertProductionEnv, isDemoMode, serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";
import type { ActorContext, OrganizationType, PostveraRole } from "@/domain/postvera/types";
import { getAuth } from "@/infrastructure/auth/auth";
import { getDb, schema } from "@/infrastructure/db/client";
import { demoActor } from "./service";

export async function resolveActor(request: Request): Promise<ActorContext> {
  const env = serverEnv();
  assertProductionEnv(env);
  if (isDemoMode(env)) {
    return demoActor(request.headers.get("x-postvera-demo-actor"));
  }
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) throw new PostveraError("unauthorized", "Sign in required", 401);
  const db = getDb();
  // Defense in depth: a deleted user's session must never resolve, even
  // if a stale session cookie is presented.
  const [userRow] = await db.select().from(schema.user).where(eq(schema.user.id, session.user.id));
  if (!userRow) throw new PostveraError("unauthorized", "Sign in required", 401);
  const memberships = await db.select().from(schema.member).where(eq(schema.member.userId, session.user.id));
  const activeOrgId = session.session.activeOrganizationId;
  const membership = memberships.find((item) => item.organizationId === activeOrgId) ?? memberships[0];
  if (!membership) {
    // Authenticated but not onboarded yet; organizationId is empty and the
    // API returns an onboarding state instead of workspace data.
    return {
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      organizationId: "",
      organizationType: "business",
      role: "business_owner",
      workspaceIds: [],
      demo: false,
    };
  }
  const [profile] = await db
    .select()
    .from(schema.postveraOrganizations)
    .where(eq(schema.postveraOrganizations.id, membership.organizationId));
  const organizationType = (profile?.type as OrganizationType) ?? "agency";
  const workspaceMembers = await db
    .select()
    .from(schema.postveraWorkspaceMembers)
    .where(eq(schema.postveraWorkspaceMembers.userId, session.user.id));
  const scoped = workspaceMembers.filter(
    (item) => item.organizationId === membership.organizationId && item.status === "active",
  );
  const adminEmails = (env.POSTVERA_PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  let role: PostveraRole;
  if (adminEmails.includes(session.user.email.toLowerCase())) role = "platform_admin";
  else if (membership.role === "owner")
    role = organizationType === "agency" ? "agency_owner" : "business_owner";
  else if (membership.role === "admin") role = "agency_manager";
  else role = (scoped[0]?.role as PostveraRole) ?? "content_creator";
  return {
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    organizationId: membership.organizationId,
    organizationType,
    role,
    workspaceIds: scoped.map((item) => item.workspaceId),
    workspaceRoles: Object.fromEntries(scoped.map((item) => [item.workspaceId, item.role as PostveraRole])),
    // Owners/admins hold org-wide membership; plain members are limited to
    // their workspace assignments even when their role name is "manager".
    orgWide: role === "platform_admin" || membership.role === "owner" || membership.role === "admin",
    demo: false,
  };
}
