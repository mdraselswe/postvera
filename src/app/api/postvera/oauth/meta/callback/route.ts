import { NextResponse, type NextRequest } from "next/server";
import { exchangeMetaCode, META_SCOPES } from "@/infrastructure/connectors/meta";
import { resolveActor } from "@/features/postvera/server/actor";
import {
  consumeOauthState,
  storeCredential,
  upsertConnection,
} from "@/features/postvera/server/connection-service";
import { loadState, persistState } from "@/features/postvera/server/service";
import { hashMetaUserId } from "@/features/postvera/server/deletion-service";
import { serverEnv } from "@/config/env";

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
    const secret = serverEnv().META_APP_SECRET;
    if (!secret) throw new Error("Meta app secret is not configured");
    // Only the HMAC of the app-scoped user id is stored, so the signed
    // data-deletion callback can locate these connections later.
    const providerUserIdHash = hashMetaUserId(exchanged.metaUserId, secret);
    const credentials: { id: string; token: string }[] = [];
    for (const page of exchanged.pages) {
      if (!page.accessToken) continue;
      const facebook = upsertConnection(state, actor, {
        workspaceId,
        platform: "facebook",
        externalAccountId: page.id,
        providerUserIdHash,
        displayName: page.name,
        scopes: [...META_SCOPES],
        tokenExpiresAt: expiresAt,
        mode: "meta",
      });
      credentials.push({ id: facebook.id, token: page.accessToken });
      if (page.instagramId) {
        const instagram = upsertConnection(state, actor, {
          workspaceId,
          platform: "instagram",
          externalAccountId: page.instagramId,
          providerUserIdHash,
          displayName: page.instagramUsername ?? `${page.name} Instagram`,
          username: page.instagramUsername,
          scopes: [...META_SCOPES],
          tokenExpiresAt: expiresAt,
          mode: "meta",
        });
        credentials.push({ id: instagram.id, token: page.accessToken });
      }
    }
    // Connection rows must exist before credentials (FK), so persist first.
    await persistState(actor, state);
    for (const credential of credentials) {
      await storeCredential(actor, credential.id, workspaceId, credential.token);
    }
    settings.searchParams.set("connected", "meta");
    return NextResponse.redirect(settings);
  } catch (error) {
    console.error("Meta OAuth callback failed", error instanceof Error ? error.message : "unknown");
    settings.searchParams.set("error", "meta_connection_failed");
    return NextResponse.redirect(settings);
  }
}
