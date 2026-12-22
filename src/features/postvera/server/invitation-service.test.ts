import { describe, expect, it } from "vitest";
import type { ActorContext } from "@/domain/postvera/types";
import { buildInvitationEmail } from "@/infrastructure/email/invitation";
import {
  acceptInvitationInState,
  betterAuthRoleFor,
  dispatchInvitationEmail,
  findInvitationByToken,
  invitationAcceptUrl,
  inviteMember,
  publicInvitation,
  resendInvitation,
  revokeInvitation,
} from "./invitation-service";
import { createDemoState, DEMO_ACTORS } from "./seed";
import { hashToken, scopedState } from "./service";

const owner = DEMO_ACTORS.find((item) => item.userId === "demo-agency-owner");
const manager = DEMO_ACTORS.find((item) => item.userId === "demo-agency-manager");
const creator = DEMO_ACTORS.find((item) => item.userId === "demo-creator");
const clientA = DEMO_ACTORS.find((item) => item.userId === "demo-client-a");
const businessOwner = DEMO_ACTORS.find((item) => item.userId === "demo-business-owner");
if (!owner || !manager || !creator || !clientA || !businessOwner) {
  throw new Error("demo actors missing");
}

const scopedManager: ActorContext = {
  ...manager,
  userId: "scoped-manager",
  email: "scoped-manager@example.com",
  workspaceIds: ["ws-client-a"],
  workspaceRoles: { "ws-client-a": "agency_manager" },
  orgWide: false,
};

describe("invitation creation and role escalation", () => {
  it("owner invites a client owner to a workspace with a hashed single-use token", () => {
    const state = createDemoState();
    const { invitation, token } = inviteMember(state, owner, {
      email: "  New.Client@Example.com ",
      role: "client_owner",
      workspaceId: "ws-client-b",
    });
    expect(invitation.email).toBe("new.client@example.com");
    expect(invitation.status).toBe("pending");
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(invitation.tokenHash).toBe(hashToken(token));
    expect(invitation.tokenHash).not.toContain(token);
    expect(JSON.stringify(publicInvitation(invitation))).not.toContain(token);
    expect(publicInvitation(invitation).tokenHash).toBeUndefined();
    expect(state.auditLogs[0]?.action).toBe("member.invited");
    expect(JSON.stringify(state.auditLogs)).not.toContain(token);
  });

  it("never invites platform_admin and rejects wrong-organization roles", () => {
    const state = createDemoState();
    expect(() =>
      inviteMember(state, owner, {
        email: "a@example.com",
        role: "platform_admin",
        workspaceId: null,
      }),
    ).toThrow(/Platform admin/);
    expect(() =>
      inviteMember(state, owner, {
        email: "a@example.com",
        role: "business_owner",
        workspaceId: null,
      }),
    ).toThrow(/business organization/);
    expect(() =>
      inviteMember(state, businessOwner, {
        email: "a@example.com",
        role: "client_viewer",
        workspaceId: "ws-demo-business",
      }),
    ).toThrow(/agency organization/);
  });

  it("owner roles only from an existing owner; managers cannot invite owners", () => {
    const state = createDemoState();
    expect(
      inviteMember(state, owner, { email: "co@example.com", role: "agency_owner", workspaceId: null })
        .invitation.role,
    ).toBe("agency_owner");
    expect(() =>
      inviteMember(state, manager, {
        email: "boss@example.com",
        role: "agency_owner",
        workspaceId: null,
      }),
    ).toThrow(/existing owner/);
    expect(
      inviteMember(state, businessOwner, {
        email: "partner@example.com",
        role: "business_owner",
        workspaceId: null,
      }).invitation.role,
    ).toBe("business_owner");
  });

  it("client and creator roles require a workspace; owners are org-wide only", () => {
    const state = createDemoState();
    for (const role of ["client_owner", "client_approver", "client_viewer", "content_creator"] as const) {
      expect(() => inviteMember(state, owner, { email: "x@example.com", role, workspaceId: null })).toThrow(
        /assigned to a workspace/,
      );
    }
    expect(() =>
      inviteMember(state, owner, {
        email: "x@example.com",
        role: "agency_owner",
        workspaceId: "ws-client-a",
      }),
    ).toThrow(/organization-wide/);
    // Managers may be org-wide or workspace-scoped.
    expect(
      inviteMember(state, owner, { email: "m1@example.com", role: "agency_manager", workspaceId: null })
        .invitation.workspaceId,
    ).toBeNull();
    expect(
      inviteMember(state, owner, {
        email: "m2@example.com",
        role: "agency_manager",
        workspaceId: "ws-client-a",
      }).invitation.workspaceId,
    ).toBe("ws-client-a");
  });

  it("workspace must belong to the actor organization", () => {
    const state = createDemoState();
    expect(() =>
      inviteMember(state, owner, {
        email: "x@example.com",
        role: "client_viewer",
        workspaceId: "ws-demo-business",
      }),
    ).toThrow(/Workspace not found/);
    expect(() =>
      inviteMember(state, businessOwner, {
        email: "x@example.com",
        role: "content_creator",
        workspaceId: "ws-client-a",
      }),
    ).toThrow(/Workspace not found/);
  });

  it("client owner can only invite approvers/viewers to their own workspace", () => {
    const state = createDemoState();
    expect(
      inviteMember(state, clientA, {
        email: "approver@example.com",
        role: "client_approver",
        workspaceId: "ws-client-a",
      }).invitation.role,
    ).toBe("client_approver");
    for (const role of ["client_owner", "content_creator", "agency_manager"] as const) {
      expect(() =>
        inviteMember(state, clientA, { email: "y@example.com", role, workspaceId: "ws-client-a" }),
      ).toThrow();
    }
    expect(() =>
      inviteMember(state, clientA, {
        email: "y@example.com",
        role: "client_viewer",
        workspaceId: "ws-client-b",
      }),
    ).toThrow();
    expect(() =>
      inviteMember(state, clientA, {
        email: "y@example.com",
        role: "agency_manager",
        workspaceId: null,
      }),
    ).toThrow();
  });

  it("workspace-scoped manager cannot invite org-wide or into other workspaces", () => {
    const state = createDemoState();
    expect(
      inviteMember(state, scopedManager, {
        email: "c@example.com",
        role: "content_creator",
        workspaceId: "ws-client-a",
      }).invitation.workspaceId,
    ).toBe("ws-client-a");
    expect(() =>
      inviteMember(state, scopedManager, {
        email: "c@example.com",
        role: "agency_manager",
        workspaceId: null,
      }),
    ).toThrow(/organization-wide role/);
    expect(() =>
      inviteMember(state, scopedManager, {
        email: "c@example.com",
        role: "client_viewer",
        workspaceId: "ws-client-b",
      }),
    ).toThrow();
    expect(() =>
      inviteMember(state, creator, {
        email: "c@example.com",
        role: "client_viewer",
        workspaceId: "ws-client-a",
      }),
    ).toThrow(/permission/);
  });

  it("rejects duplicates, active members and self-invites; expired duplicates are replaced", () => {
    const state = createDemoState();
    inviteMember(state, owner, {
      email: "dup@example.com",
      role: "client_viewer",
      workspaceId: "ws-client-a",
    });
    expect(() =>
      inviteMember(state, owner, {
        email: "dup@example.com",
        role: "client_approver",
        workspaceId: "ws-client-a",
      }),
    ).toThrow(/pending invitation already exists/);
    // Same email in a different workspace is a separate assignment.
    expect(
      inviteMember(state, owner, {
        email: "dup@example.com",
        role: "client_viewer",
        workspaceId: "ws-client-b",
      }).invitation.workspaceId,
    ).toBe("ws-client-b");
    expect(() =>
      inviteMember(state, owner, {
        email: clientA.email,
        role: "client_viewer",
        workspaceId: "ws-client-a",
      }),
    ).toThrow(/already an active member/);
    expect(() =>
      inviteMember(state, owner, { email: owner.email, role: "agency_manager", workspaceId: null }),
    ).toThrow(/already a member/);

    const expiredState = createDemoState();
    const first = inviteMember(
      expiredState,
      owner,
      { email: "old@example.com", role: "client_viewer", workspaceId: "ws-client-a" },
      new Date("2026-01-01T00:00:00Z"),
    );
    const second = inviteMember(
      expiredState,
      owner,
      { email: "old@example.com", role: "client_viewer", workspaceId: "ws-client-a" },
      new Date("2026-02-01T00:00:00Z"),
    );
    expect(first.invitation.status).toBe("expired");
    expect(second.invitation.status).toBe("pending");
    expect(second.token).not.toBe(first.token);
  });
});

describe("resend, revoke and scoped visibility", () => {
  it("resend rotates the token and extends expiry; old link dies", () => {
    const state = createDemoState();
    const first = inviteMember(
      state,
      owner,
      { email: "r@example.com", role: "client_viewer", workspaceId: "ws-client-a" },
      new Date("2026-01-01T00:00:00Z"),
    );
    const resent = resendInvitation(state, manager, first.invitation.id, new Date("2026-01-20T00:00:00Z"));
    expect(resent.token).not.toBe(first.token);
    expect(findInvitationByToken(state, first.token)).toBeUndefined();
    expect(findInvitationByToken(state, resent.token)?.id).toBe(first.invitation.id);
    expect(resent.invitation.status).toBe("pending");
    expect(new Date(resent.invitation.expiresAt).getTime()).toBeGreaterThan(
      new Date("2026-01-20T00:00:00Z").getTime(),
    );
    expect(state.auditLogs.some((log) => log.action === "invitation.resent")).toBe(true);
  });

  it("revoke invalidates the token and cannot be resent", () => {
    const state = createDemoState();
    const { invitation, token } = inviteMember(state, owner, {
      email: "v@example.com",
      role: "client_viewer",
      workspaceId: "ws-client-a",
    });
    revokeInvitation(state, owner, invitation.id);
    expect(invitation.status).toBe("revoked");
    // Hash retained so preview reports "revoked"; accept still refuses.
    expect(findInvitationByToken(state, token)?.status).toBe("revoked");
    expect(() => resendInvitation(state, owner, invitation.id)).toThrow(/cannot be resent/);
    // Revoking again is idempotent.
    expect(revokeInvitation(state, owner, invitation.id).status).toBe("revoked");
    expect(state.auditLogs.some((log) => log.action === "invitation.revoked")).toBe(true);
  });

  it("managers cannot resend/revoke owner invitations; other clients see nothing", () => {
    const state = createDemoState();
    const { invitation } = inviteMember(state, owner, {
      email: "co@example.com",
      role: "agency_owner",
      workspaceId: null,
    });
    expect(() => resendInvitation(state, manager, invitation.id)).toThrow(/existing owner/);
    expect(() => revokeInvitation(state, manager, invitation.id)).toThrow(/existing owner/);

    inviteMember(state, owner, {
      email: "b-client@example.com",
      role: "client_owner",
      workspaceId: "ws-client-b",
    });
    const clientScoped = scopedState(state, clientA);
    expect(clientScoped.invitations).toEqual([]);
    const ownerScoped = scopedState(state, owner);
    expect(ownerScoped.invitations).toHaveLength(2);
    for (const invite of ownerScoped.invitations) {
      expect(invite.tokenHash).toBeUndefined();
    }
    expect(JSON.stringify(ownerScoped)).not.toContain("tokenHash");
  });
});

describe("accept flow (state/demo)", () => {
  it("matching email accepts once, creates the workspace member and burns the token", () => {
    const state = createDemoState();
    const { invitation, token } = inviteMember(state, owner, {
      email: "join@example.com",
      role: "client_approver",
      workspaceId: "ws-client-c",
    });
    const result = acceptInvitationInState(state, token, {
      userId: "user-join",
      email: "Join@Example.com",
      name: "Joiner",
    });
    expect(result.alreadyAccepted).toBe(false);
    expect(invitation.status).toBe("accepted");
    expect(invitation.acceptedByUserId).toBe("user-join");
    // Single-use: same user retry is idempotent, anyone else is refused.
    expect(
      acceptInvitationInState(state, token, {
        userId: "user-join",
        email: "join@example.com",
        name: "Joiner",
      }).alreadyAccepted,
    ).toBe(true);
    expect(() =>
      acceptInvitationInState(state, token, {
        userId: "user-other",
        email: "join@example.com",
        name: "Other",
      }),
    ).toThrow(/already accepted/);
    const member = state.members.find((item) => item.userId === "user-join");
    expect(member).toMatchObject({
      workspaceId: "ws-client-c",
      role: "client_approver",
      status: "active",
    });
    expect(state.auditLogs.some((log) => log.action === "invitation.accepted")).toBe(true);
  });

  it("email mismatch does not consume the invitation", () => {
    const state = createDemoState();
    const { invitation, token } = inviteMember(state, owner, {
      email: "right@example.com",
      role: "client_viewer",
      workspaceId: "ws-client-a",
    });
    expect(() =>
      acceptInvitationInState(state, token, {
        userId: "user-wrong",
        email: "wrong@example.com",
        name: "Wrong",
      }),
    ).toThrow(/email address this invitation was sent to/);
    expect(invitation.status).toBe("pending");
    expect(findInvitationByToken(state, token)?.id).toBe(invitation.id);
  });

  it("expired, revoked and unknown tokens fail with distinct codes", () => {
    const state = createDemoState();
    const expired = inviteMember(
      state,
      owner,
      { email: "e@example.com", role: "client_viewer", workspaceId: "ws-client-a" },
      new Date("2026-01-01T00:00:00Z"),
    );
    expect(() =>
      acceptInvitationInState(
        state,
        expired.token,
        { userId: "u1", email: "e@example.com", name: "E" },
        new Date("2026-02-01T00:00:00Z"),
      ),
    ).toThrow(/expired/);
    expect(expired.invitation.status).toBe("expired");

    const revoked = inviteMember(state, owner, {
      email: "rv@example.com",
      role: "client_viewer",
      workspaceId: "ws-client-a",
    });
    revokeInvitation(state, owner, revoked.invitation.id);
    expect(() =>
      acceptInvitationInState(state, revoked.token, {
        userId: "u2",
        email: "rv@example.com",
        name: "Rv",
      }),
    ).toThrow(/revoked/);
    expect(() =>
      acceptInvitationInState(state, "not-a-real-token-value-1234567890", {
        userId: "u3",
        email: "rv@example.com",
        name: "Rv",
      }),
    ).toThrow(/not valid/);
  });

  it("org-wide manager accept creates an org-wide member; BA role mapping is least-privilege", () => {
    const state = createDemoState();
    const { token } = inviteMember(state, owner, {
      email: "mgr@example.com",
      role: "agency_manager",
      workspaceId: null,
    });
    acceptInvitationInState(state, token, { userId: "user-mgr", email: "mgr@example.com", name: "Mgr" });
    expect(state.members.find((item) => item.userId === "user-mgr")).toMatchObject({
      workspaceId: null,
      role: "agency_manager",
    });
    expect(betterAuthRoleFor("agency_owner", null)).toBe("owner");
    expect(betterAuthRoleFor("business_owner", null)).toBe("owner");
    expect(betterAuthRoleFor("agency_manager", null)).toBe("admin");
    expect(betterAuthRoleFor("agency_manager", "ws-client-a")).toBe("member");
    expect(betterAuthRoleFor("client_owner", "ws-client-a")).toBe("member");
    expect(betterAuthRoleFor("content_creator", "ws-client-a")).toBe("member");
  });
});

describe("email delivery", () => {
  it("demo dispatch records local_outbox and returns only a local dev link", async () => {
    const state = createDemoState();
    const { invitation, token } = inviteMember(state, owner, {
      email: "dev@example.com",
      role: "client_viewer",
      workspaceId: "ws-client-a",
    });
    const { devAcceptUrl } = await dispatchInvitationEmail({
      actor: owner,
      state,
      invitation,
      token,
      locale: "en",
      origin: "http://localhost:3000",
    });
    expect(invitation.deliveryStatus).toBe("local_outbox");
    expect(invitation.deliveryProvider).toBe("local_outbox");
    expect(devAcceptUrl).toBe(`http://localhost:3000/en/auth/accept-invitation/${token}`);
    expect(invitationAcceptUrl("https://postvera.example/", "bn", "tok")).toBe(
      "https://postvera.example/auth/accept-invitation/tok",
    );
  });

  it("builds bn/en invitation emails with the accept link and escaped names", () => {
    const base = {
      to: "client@example.com",
      organizationName: "OmniScope <Digital>",
      workspaceName: "Client & Co",
      inviterName: "Rasel",
      role: "client_owner" as const,
      acceptUrl: "https://postvera.example/auth/accept-invitation/secret-token",
      expiresAt: "2026-12-29T00:00:00.000Z",
    };
    const en = buildInvitationEmail({ ...base, locale: "en" });
    expect(en.subject).toContain("invited you to Postvera");
    expect(en.text).toContain(base.acceptUrl);
    expect(en.text).toContain("client@example.com");
    expect(en.html).toContain("OmniScope &lt;Digital&gt;");
    expect(en.html).not.toContain("<Digital>");
    const bn = buildInvitationEmail({ ...base, locale: "bn" });
    expect(bn.subject).toContain("ইনভাইট");
    expect(bn.text).toContain(base.acceptUrl);
  });
});
