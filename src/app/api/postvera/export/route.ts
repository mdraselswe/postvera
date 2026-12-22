import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/domain/postvera/permissions";
import { resolveActor } from "@/features/postvera/server/actor";
import { loadState, scopedState } from "@/features/postvera/server/service";

export async function GET(request: NextRequest) {
  try {
    const actor = await resolveActor(request);
    const workspaceId = request.nextUrl.searchParams.get("workspaceId") ?? "";
    requirePermission(actor, "data.export", workspaceId);
    const state = scopedState(await loadState(actor), actor);
    const workspace = state.workspaces.find((item) => item.id === workspaceId);
    if (!workspace) return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    const payload = {
      exportedAt: new Date().toISOString(),
      workspace,
      brandKit: state.brandKits.find((item) => item.workspaceId === workspaceId) ?? null,
      connections: state.connections
        .filter((item) => item.workspaceId === workspaceId)
        .map(({ id, platform, displayName, username, status, mode }) => ({
          id,
          platform,
          displayName,
          username,
          status,
          mode,
        })),
      media: state.media.filter((item) => item.workspaceId === workspaceId),
      contents: state.contents.filter((item) => item.workspaceId === workspaceId),
      variants: state.variants.filter((item) =>
        state.contents.some(
          (content) => content.id === item.contentId && content.workspaceId === workspaceId,
        ),
      ),
      publications: state.publications.filter((item) => item.workspaceId === workspaceId),
      quotaLedger: state.quotaLedger.filter((item) => item.workspaceId === workspaceId),
      comments: state.comments.filter((item) => item.workspaceId === workspaceId),
      auditLogs: state.auditLogs.filter((item) => item.workspaceId === workspaceId),
    };
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="postvera-${workspace.slug}-export.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Export failed" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
}
