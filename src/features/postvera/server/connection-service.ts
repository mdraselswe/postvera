import { randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { PostveraError, requirePermission } from "@/domain/postvera/permissions";
import type { ActorContext, Platform, PostveraState } from "@/domain/postvera/types";
import { getDb, schema } from "@/infrastructure/db/client";
import { decryptToken, encryptToken } from "@/infrastructure/security/token-encryption";
import { audit, getWorkspace, hashToken, id, notify, nowIso } from "./service";

// Demo credentials stay in-process and encrypted; never returned by APIs.
const demoCredentials = new Map<string, string>();

export async function storeCredential(
  actor: ActorContext,
  connectionId: string,
  workspaceId: string,
  accessToken: string,
  refreshToken?: string | null,
) {
  const encrypted = encryptToken(accessToken);
  const encryptedRefresh = refreshToken ? encryptToken(refreshToken).encrypted : null;
  if (actor.demo) {
    demoCredentials.set(connectionId, encrypted.encrypted);
    return;
  }
  const db = getDb();
  await db
    .insert(schema.postveraSocialCredentials)
    .values({
      connectionId,
      workspaceId,
      encryptedAccessToken: encrypted.encrypted,
      encryptedRefreshToken: encryptedRefresh,
      encryptionKeyVersion: encrypted.keyVersion,
    })
    .onConflictDoUpdate({
      target: schema.postveraSocialCredentials.connectionId,
      set: {
        encryptedAccessToken: encrypted.encrypted,
        encryptedRefreshToken: encryptedRefresh,
        encryptionKeyVersion: encrypted.keyVersion,
        updatedAt: new Date(),
      },
    });
}

export async function loadCredential(actor: ActorContext, connectionId: string): Promise<string | null> {
  if (actor.demo) {
    const encrypted = demoCredentials.get(connectionId);
    return encrypted ? decryptToken(encrypted) : null;
  }
  const db = getDb();
  const [row] = await db
    .select()
    .from(schema.postveraSocialCredentials)
    .where(eq(schema.postveraSocialCredentials.connectionId, connectionId));
  return row ? decryptToken(row.encryptedAccessToken) : null;
}

export async function deleteCredential(actor: ActorContext, connectionId: string) {
  if (actor.demo) {
    demoCredentials.delete(connectionId);
    return;
  }
  const db = getDb();
  await db
    .delete(schema.postveraSocialCredentials)
    .where(eq(schema.postveraSocialCredentials.connectionId, connectionId));
}

export function upsertConnection(
  state: PostveraState,
  actor: ActorContext,
  input: {
    workspaceId: string;
    platform: Platform;
    externalAccountId: string;
    providerUserIdHash?: string | null;
    displayName: string;
    username?: string | null;
    scopes?: string[];
    tokenExpiresAt?: string | null;
    mode: "fake" | "meta" | "tiktok_inbox" | "tiktok_direct";
  },
) {
  requirePermission(actor, "social.connect", input.workspaceId);
  getWorkspace(state, actor, input.workspaceId);
  const limits = state.planLimits.find((item) => item.organizationId === actor.organizationId);
  const existing = state.connections.find(
    (item) =>
      item.workspaceId === input.workspaceId &&
      item.platform === input.platform &&
      item.externalAccountId === input.externalAccountId,
  );
  if (!existing && limits && state.connections.length >= limits.maxSocialAccounts) {
    throw new PostveraError("plan_limit", "Social account plan limit reached", 403);
  }
  if (existing) {
    existing.providerUserIdHash = input.providerUserIdHash ?? existing.providerUserIdHash;
    existing.displayName = input.displayName;
    existing.username = input.username ?? existing.username;
    existing.status = "connected";
    existing.scopes = input.scopes ?? existing.scopes;
    existing.tokenExpiresAt = input.tokenExpiresAt ?? existing.tokenExpiresAt;
    existing.mode = input.mode;
    existing.lastHealthCheckAt = nowIso();
    audit(state, actor, "social.reconnected", "social_connection", existing.id, input.workspaceId);
    return existing;
  }
  const connection = {
    id: id("connection"),
    workspaceId: input.workspaceId,
    platform: input.platform,
    externalAccountId: input.externalAccountId,
    providerUserIdHash: input.providerUserIdHash ?? null,
    displayName: input.displayName,
    username: input.username ?? null,
    avatarUrl: null,
    status: "connected" as const,
    scopes: input.scopes ?? [],
    tokenExpiresAt: input.tokenExpiresAt ?? null,
    lastHealthCheckAt: nowIso(),
    mode: input.mode,
    createdAt: nowIso(),
  };
  state.connections.push(connection);
  audit(state, actor, "social.connected", "social_connection", connection.id, input.workspaceId, {
    platform: input.platform,
  });
  return connection;
}

/**
 * Mark a connection disconnected in the aggregate. The credential row is
 * deleted by the caller only after the aggregate persist succeeds, so a
 * state_conflict cannot strand a "connected" row without its credential.
 */
export function disconnectConnection(state: PostveraState, actor: ActorContext, connectionId: string) {
  const connection = state.connections.find((item) => item.id === connectionId);
  if (!connection) throw new PostveraError("not_found", "Connection not found", 404);
  requirePermission(actor, "social.disconnect", connection.workspaceId);
  connection.status = "disconnected";
  for (const publication of state.publications.filter(
    (item) => item.socialConnectionId === connectionId && item.status === "scheduled",
  )) {
    publication.status = "paused";
  }
  notify(
    state,
    connection.workspaceId,
    null,
    "social_disconnected",
    "Social account disconnected",
    `${connection.platform} scheduled posts were paused.`,
  );
  audit(state, actor, "social.disconnected", "social_connection", connectionId, connection.workspaceId);
  return connection;
}

export async function createOauthState(
  actor: ActorContext,
  workspaceId: string,
  platform: string,
): Promise<string> {
  requirePermission(actor, "social.connect", workspaceId);
  const stateValue = randomBytes(32).toString("base64url");
  if (!actor.demo) {
    const db = getDb();
    await db.insert(schema.postveraOauthStates).values({
      id: id("oauth"),
      stateHash: hashToken(stateValue),
      organizationId: actor.organizationId,
      workspaceId,
      userId: actor.userId,
      platform,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
  } else {
    demoCredentials.set(`oauth:${hashToken(stateValue)}`, `${workspaceId}:${platform}:${actor.userId}`);
  }
  return stateValue;
}

export async function consumeOauthState(
  actor: ActorContext,
  stateValue: string,
  platform: string,
): Promise<{ workspaceId: string }> {
  const stateHash = hashToken(stateValue);
  if (actor.demo) {
    const value = demoCredentials.get(`oauth:${stateHash}`);
    demoCredentials.delete(`oauth:${stateHash}`);
    if (!value) throw new PostveraError("invalid_oauth_state", "OAuth state expired", 400);
    const [workspaceId, storedPlatform, userId] = value.split(":");
    if (!workspaceId || storedPlatform !== platform || userId !== actor.userId) {
      throw new PostveraError("invalid_oauth_state", "OAuth state mismatch", 400);
    }
    return { workspaceId };
  }
  const db = getDb();
  // Atomic single-use claim: exactly one concurrent callback consumes the
  // state; the loser matches no row and is rejected.
  const [row] = await db
    .update(schema.postveraOauthStates)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(schema.postveraOauthStates.stateHash, stateHash),
        isNull(schema.postveraOauthStates.usedAt),
        gt(schema.postveraOauthStates.expiresAt, new Date()),
        eq(schema.postveraOauthStates.platform, platform),
        eq(schema.postveraOauthStates.userId, actor.userId),
        eq(schema.postveraOauthStates.organizationId, actor.organizationId),
      ),
    )
    .returning();
  if (!row) {
    throw new PostveraError("invalid_oauth_state", "OAuth state expired or mismatched", 400);
  }
  return { workspaceId: row.workspaceId };
}
