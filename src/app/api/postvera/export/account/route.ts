import { eq } from "drizzle-orm";
import { serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";
import { getAccountDeletionStatus } from "@/features/postvera/server/account-deletion-service";
import { resolveActor } from "@/features/postvera/server/actor";
import { getDb, schema } from "@/infrastructure/db/client";

/**
 * Account-level export (profile + memberships), offered before account
 * deletion. Workspace content exports live at /api/postvera/export.
 * Never includes passwords, tokens or session data.
 */
export async function GET(request: Request) {
  try {
    const actor = await resolveActor(request);
    if (actor.demo || !serverEnv().DATABASE_URL) {
      throw new PostveraError("demo_disabled", "Account export is disabled in local demo mode", 403);
    }
    const db = getDb();
    const [userRow] = await db.select().from(schema.user).where(eq(schema.user.id, actor.userId));
    const memberships = await db.select().from(schema.member).where(eq(schema.member.userId, actor.userId));
    const workspaceMemberships = await db
      .select()
      .from(schema.postveraWorkspaceMembers)
      .where(eq(schema.postveraWorkspaceMembers.userId, actor.userId));
    const payload = {
      exportedAt: new Date().toISOString(),
      account: userRow
        ? {
            id: userRow.id,
            name: userRow.name,
            email: userRow.email,
            emailVerified: userRow.emailVerified,
            createdAt: userRow.createdAt,
          }
        : null,
      organizationMemberships: memberships.map((member) => ({
        organizationId: member.organizationId,
        role: member.role,
        createdAt: member.createdAt,
      })),
      workspaceMemberships: workspaceMemberships.map((member) => ({
        organizationId: member.organizationId,
        workspaceId: member.workspaceId,
        role: member.role,
        status: member.status,
      })),
      deletion: await getAccountDeletionStatus(actor),
    };
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": 'attachment; filename="postvera-account-export.json"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof PostveraError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Export failed" }, { status: 500 });
  }
}
