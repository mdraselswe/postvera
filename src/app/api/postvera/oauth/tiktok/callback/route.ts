import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/config/env";
import { exchangeTikTokCode, TIKTOK_SCOPES } from "@/infrastructure/connectors/tiktok";
import { resolveActor } from "@/features/postvera/server/actor";
import {
  consumeOauthState,
  storeCredential,
  upsertConnection,
} from "@/features/postvera/server/connection-service";
import { loadState, persistState } from "@/features/postvera/server/service";

export async function GET(request: NextRequest) {
  const settings = new URL("/en/app/settings", request.nextUrl.origin);
  try {
    const actor = await resolveActor(request);
    const code = request.nextUrl.searchParams.get("code");
    const stateValue = request.nextUrl.searchParams.get("state");
    if (!code || !stateValue) throw new Error("Missing TikTok OAuth code/state");
    const { workspaceId } = await consumeOauthState(actor, stateValue, "tiktok");
    const exchanged = await exchangeTikTokCode(code);
    const state = await loadState(actor);
    const connection = upsertConnection(state, actor, {
      workspaceId,
      platform: "tiktok",
      externalAccountId: exchanged.openId,
      displayName: exchanged.displayName,
      username: exchanged.username,
      scopes: [...TIKTOK_SCOPES],
      tokenExpiresAt: exchanged.expiresInSeconds
        ? new Date(Date.now() + exchanged.expiresInSeconds * 1000).toISOString()
        : null,
      mode: serverEnv().TIKTOK_DIRECT_POST_ENABLED ? "tiktok_direct" : "tiktok_inbox",
    });
    // Connection row must exist before the credential (FK), so persist first.
    await persistState(actor, state);
    await storeCredential(actor, connection.id, workspaceId, exchanged.accessToken, exchanged.refreshToken);
    settings.searchParams.set("connected", "tiktok");
    return NextResponse.redirect(settings);
  } catch (error) {
    console.error("TikTok OAuth callback failed", error instanceof Error ? error.message : "unknown");
    settings.searchParams.set("error", "tiktok_connection_failed");
    return NextResponse.redirect(settings);
  }
}
