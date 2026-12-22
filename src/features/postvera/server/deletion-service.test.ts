import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { evaluateAccountDeletionGuard } from "./account-deletion-service";
import {
  applyMetaDeletionToState,
  deletionStatusView,
  deriveConfirmationCode,
  hashConfirmationCode,
  hashMetaUserId,
  verifyMetaSignedRequest,
} from "./deletion-service";
import { createDemoState } from "./seed";
import { scopedState } from "./service";
import { DEMO_ACTORS } from "./seed";

const SECRET = "test-meta-secret-not-real";
const NOW = 1_800_000_000;

function signedRequest(payload: Record<string, unknown>, secret = SECRET): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${signature}.${encoded}`;
}

describe("Meta signed_request verification", () => {
  it("accepts a valid signed request", () => {
    const result = verifyMetaSignedRequest(
      signedRequest({ user_id: "123456789", algorithm: "HMAC-SHA256", issued_at: NOW - 60 }),
      SECRET,
      NOW,
    );
    expect(result).toEqual({ userId: "123456789", issuedAt: NOW - 60, sourceKey: `issued:${NOW - 60}` });
  });

  it("accepts a numeric user_id and a missing issued_at", () => {
    const result = verifyMetaSignedRequest(signedRequest({ user_id: 987654321 }), SECRET, NOW);
    expect(result.userId).toBe("987654321");
    expect(result.issuedAt).toBeNull();
    expect(result.sourceKey).toMatch(/^payload:/);
  });

  it("rejects tampered payloads and wrong secrets", () => {
    const valid = signedRequest({ user_id: "123", issued_at: NOW });
    const [signature] = valid.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ user_id: "999", issued_at: NOW })).toString(
      "base64url",
    );
    expect(() => verifyMetaSignedRequest(`${signature}.${forgedPayload}`, SECRET, NOW)).toThrow();
    expect(() =>
      verifyMetaSignedRequest(signedRequest({ user_id: "123", issued_at: NOW }, "other-secret"), SECRET, NOW),
    ).toThrow();
  });

  it("rejects malformed, wrong-algorithm and missing-user payloads", () => {
    expect(() => verifyMetaSignedRequest("not-a-signed-request", SECRET, NOW)).toThrow();
    expect(() => verifyMetaSignedRequest("a.b.c", SECRET, NOW)).toThrow();
    expect(() => verifyMetaSignedRequest("!!!.???", SECRET, NOW)).toThrow();
    expect(() =>
      verifyMetaSignedRequest(
        signedRequest({ user_id: "123", algorithm: "HMAC-SHA1", issued_at: NOW }),
        SECRET,
        NOW,
      ),
    ).toThrow();
    expect(() => verifyMetaSignedRequest(signedRequest({ issued_at: NOW }), SECRET, NOW)).toThrow();
    expect(() =>
      verifyMetaSignedRequest(signedRequest({ user_id: "../etc", issued_at: NOW }), SECRET, NOW),
    ).toThrow();
  });

  it("rejects expired and far-future issued_at but allows Meta retries within the window", () => {
    expect(() =>
      verifyMetaSignedRequest(
        signedRequest({ user_id: "123", issued_at: NOW - 8 * 24 * 60 * 60 }),
        SECRET,
        NOW,
      ),
    ).toThrow(/too old/);
    expect(() =>
      verifyMetaSignedRequest(signedRequest({ user_id: "123", issued_at: NOW + 3600 }), SECRET, NOW),
    ).toThrow();
    // A retry three days later still verifies; idempotency keys on issued_at.
    const retry = verifyMetaSignedRequest(
      signedRequest({ user_id: "123", issued_at: NOW - 3 * 24 * 60 * 60 }),
      SECRET,
      NOW,
    );
    expect(retry.sourceKey).toBe(`issued:${NOW - 3 * 24 * 60 * 60}`);
  });

  it("fails closed without a secret", () => {
    expect(() => verifyMetaSignedRequest(signedRequest({ user_id: "123" }), "", NOW)).toThrow(
      /not configured/,
    );
  });
});

describe("confirmation codes", () => {
  it("are stable for retries, distinct per event, and hashed at rest", () => {
    const subject = hashMetaUserId("123456789", SECRET);
    const first = deriveConfirmationCode(SECRET, "meta", subject, "issued:100");
    const retry = deriveConfirmationCode(SECRET, "meta", subject, "issued:100");
    const newEvent = deriveConfirmationCode(SECRET, "meta", subject, "issued:200");
    expect(retry).toBe(first);
    expect(newEvent).not.toBe(first);
    expect(first).toMatch(/^pv-del-[A-Za-z0-9_-]{32}$/);
    expect(hashConfirmationCode(first)).not.toContain(first);
    expect(hashMetaUserId("123456789", SECRET)).not.toContain("123456789");
  });
});

describe("applyMetaDeletionToState", () => {
  function fixture() {
    const state = createDemoState();
    const subjectHash = hashMetaUserId("meta-user-1", SECRET);
    const meta = state.connections.find((connection) => connection.platform === "facebook");
    if (!meta) throw new Error("fixture connection missing");
    meta.mode = "meta";
    meta.externalAccountId = "page-123";
    meta.displayName = "Client Page";
    meta.username = "clientpage";
    meta.avatarUrl = "https://example.test/avatar.png";
    meta.scopes = ["pages_manage_posts"];
    meta.providerUserIdHash = subjectHash;
    const fake = state.connections.find((connection) => connection.id !== meta.id);
    const base = {
      workspaceId: meta.workspaceId,
      contentId: "content-fixture",
      variantId: "variant-fixture",
      platform: "facebook" as const,
      socialConnectionId: meta.id,
      scheduledAtUtc: "2026-12-23T00:00:00.000Z",
      timezone: "Asia/Dhaka",
      lastErrorCode: null,
      lastErrorMessage: null,
      attemptCount: 0,
      nextRetryAtUtc: null,
      createdAt: "2026-12-22T00:00:00.000Z",
      updatedAt: "2026-12-22T00:00:00.000Z",
    };
    const scheduled = {
      ...base,
      id: "pub-scheduled",
      status: "scheduled" as const,
      idempotencyKey: "pub-scheduled",
      externalPostId: null,
      externalUrl: null,
    };
    const published = {
      ...base,
      id: "pub-published",
      status: "published" as const,
      idempotencyKey: "pub-published",
      externalPostId: "page-123_456",
      externalUrl: "https://www.facebook.com/page-123_456",
    };
    state.publications.push(scheduled, published);
    const variant = state.variants[0];
    if (variant) variant.socialConnectionId = meta.id;
    return { state, subjectHash, meta, fake, scheduled, published, variant };
  }

  it("tombstones the connection, cancels unpublished, scrubs published, leaves fake alone", () => {
    const { state, subjectHash, meta, fake, scheduled, published, variant } = fixture();
    const fakeBefore = fake ? { ...fake } : null;
    const counts = applyMetaDeletionToState(state, subjectHash);
    expect(counts).toMatchObject({
      connectionsRevoked: 1,
      publicationsCancelled: 1,
      publicationsScrubbed: 1,
    });
    expect(meta.status).toBe("revoked");
    expect(meta.externalAccountId).toMatch(/^deleted:/);
    expect(meta.displayName).toBe("Deleted account");
    expect(meta.username).toBeNull();
    expect(meta.avatarUrl).toBeNull();
    expect(meta.scopes).toEqual([]);
    expect(meta.providerUserIdHash).toBeNull();
    expect(scheduled.status).toBe("cancelled");
    expect(scheduled.socialConnectionId).toBeNull();
    expect(published.status).toBe("published");
    expect(published.externalPostId).toBeNull();
    expect(published.externalUrl).toBeNull();
    expect(published.socialConnectionId).toBeNull();
    expect(variant?.socialConnectionId).toBeNull();
    if (fake && fakeBefore) expect(fake).toEqual(fakeBefore);
    // Nothing Meta-derived remains anywhere in the aggregate.
    expect(JSON.stringify(state)).not.toContain("page-123");
    expect(JSON.stringify(state)).not.toContain(subjectHash);
  });

  it("is idempotent: a second run changes nothing", () => {
    const { state, subjectHash } = fixture();
    applyMetaDeletionToState(state, subjectHash);
    const snapshot = JSON.stringify(state);
    const counts = applyMetaDeletionToState(state, subjectHash);
    expect(counts.connectionsRevoked).toBe(0);
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it("does not touch connections of a different Meta user", () => {
    const { state, meta } = fixture();
    const counts = applyMetaDeletionToState(state, hashMetaUserId("someone-else", SECRET));
    expect(counts.connectionsRevoked).toBe(0);
    expect(meta.status).not.toBe("revoked");
  });
});

describe("deletion status view", () => {
  it("exposes only generic fields, no personal data", () => {
    const view = deletionStatusView({
      kind: "meta",
      status: "completed",
      requestedAt: new Date("2026-12-22T00:00:00Z"),
      scheduledFor: null,
      completedAt: new Date("2026-12-22T00:01:00Z"),
      counts: { connectionsRevoked: 2, credentialsDeleted: 2 },
    });
    expect(Object.keys(view).sort()).toEqual([
      "completedAt",
      "counts",
      "kind",
      "requestedAt",
      "scheduledFor",
      "status",
    ]);
    expect(JSON.stringify(view)).not.toMatch(/@|user|page|token/i);
  });
});

describe("scoped state", () => {
  it("never exposes the provider user hash to clients", () => {
    const state = createDemoState();
    const connection = state.connections[0];
    if (!connection) throw new Error("fixture missing");
    connection.providerUserIdHash = hashMetaUserId("meta-user-1", SECRET);
    const actor = DEMO_ACTORS[0];
    if (!actor) throw new Error("actor missing");
    expect(JSON.stringify(scopedState(state, actor))).not.toContain("providerUserIdHash");
  });
});

describe("account deletion guard", () => {
  it("blocks a sole owner with other members", () => {
    const guard = evaluateAccountDeletionGuard([
      { organizationId: "org-1", name: "Agency", isOwner: true, ownerCount: 1, memberCount: 3 },
    ]);
    expect(guard.blockers).toHaveLength(1);
    expect(guard.organizationsToDelete).toEqual([]);
  });

  it("deletes a sole-owner sole-member organization with the account", () => {
    const guard = evaluateAccountDeletionGuard([
      { organizationId: "org-1", name: "Solo", isOwner: true, ownerCount: 1, memberCount: 1 },
    ]);
    expect(guard.blockers).toEqual([]);
    expect(guard.organizationsToDelete).toEqual(["org-1"]);
  });

  it("allows co-owners and plain members, preserving the organization", () => {
    const guard = evaluateAccountDeletionGuard([
      { organizationId: "org-1", name: "Agency", isOwner: true, ownerCount: 2, memberCount: 5 },
      { organizationId: "org-2", name: "Client", isOwner: false, ownerCount: 1, memberCount: 4 },
    ]);
    expect(guard.blockers).toEqual([]);
    expect(guard.organizationsToDelete).toEqual([]);
  });
});
