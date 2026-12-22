import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/config/env";
import { metaAuthorizationUrl } from "@/infrastructure/connectors/meta";
import { resolveActor } from "@/features/postvera/server/actor";
import { createOauthState } from "@/features/postvera/server/connection-service";

export async function GET(request: NextRequest) {
  try {
    const actor = await resolveActor(request);
    const workspaceId = request.nextUrl.searchParams.get("workspaceId") ?? "";
    const env = serverEnv();
    if (actor.demo || !env.META_APP_ID || !env.META_REDIRECT_URI) {
      return NextResponse.json(
        {
          error:
            "Meta OAuth is not configured. Set META_APP_ID, META_APP_SECRET and META_REDIRECT_URI; App Review/Business Verification remain external.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const state = await createOauthState(actor, workspaceId, "meta");
    return NextResponse.redirect(metaAuthorizationUrl(state));
  } catch (error) {
    const message = error instanceof Error ? error.message : "OAuth start failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
