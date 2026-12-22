import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/config/env";
import { tiktokAuthorizationUrl } from "@/infrastructure/connectors/tiktok";
import { resolveActor } from "@/features/postvera/server/actor";
import { createOauthState } from "@/features/postvera/server/connection-service";

export async function GET(request: NextRequest) {
  try {
    const actor = await resolveActor(request);
    const workspaceId = request.nextUrl.searchParams.get("workspaceId") ?? "";
    const env = serverEnv();
    if (actor.demo || !env.TIKTOK_CLIENT_KEY || !env.TIKTOK_REDIRECT_URI) {
      return NextResponse.json(
        { error: "TikTok OAuth is not configured. Set client key/secret/redirect; audit remains external." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const state = await createOauthState(actor, workspaceId, "tiktok");
    return NextResponse.redirect(tiktokAuthorizationUrl(state));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "OAuth start failed" },
      { status: 400 },
    );
  }
}
