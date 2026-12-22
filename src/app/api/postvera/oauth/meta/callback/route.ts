import { NextResponse, type NextRequest } from "next/server";
import { exchangeMetaCode, META_SCOPES } from "@/infrastructure/connectors/meta";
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
    if (!code || !stateValue) throw new Error("Missing Meta OAuth code/state");
    const { workspaceId } = await consumeOauthState(actor, stateValue, "meta");
    const exchanged = await exchangeMetaCode(code);
    const state = await loadState(actor);
    const expiresAt = exchanged.expiresInSeconds
      ? new Date(Date.now() + exchanged.expiresInSeconds * 1000).toISOString()
      : null;
    for (const page of exchanged.pages) {
      const facebook = upsertConnection(state, actor, {
        workspaceId,
        platform: "facebook",
        externalAccountId: page.id,
        displayName: page.name,
        scopes: [...META_SCOPES],
        tokenExpiresAt: expiresAt,
        mode: "meta",
      });
      await storeCredential(actor, facebook.id, workspaceId, page.accessToken);
      if (page.instagramId) {
        const instagram = upsertConnection(state, actor, {
          workspaceId,
          platform: "instagram",
          externalAccountId: page.instagramId,
          displayName: page.instagramUsername ?? `${page.name} Instagram`,
          username: page.instagramUsername,
          scopes: [...META_SCOPES],
          tokenExpiresAt: expiresAt,
          mode: "meta",
        });
        await storeCredential(actor, instagram.id, workspaceId, page.accessToken);
      }
    }
    await persistState(actor, state);
    settings.searchParams.set("connected", "meta");
    return NextResponse.redirect(settings);
  } catch (error) {
    settings.searchParams.set("error", error instanceof Error ? error.message : "Meta connection failed");
    return NextResponse.redirect(settings);
  }
}
