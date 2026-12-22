import { describe, expect, it } from "vitest";
import { canAccessWorkspace, hasPermission, requirePermission } from "./permissions";
import type { ActorContext } from "./types";

const base: ActorContext = {
  userId: "u1",
  email: "a@example.com",
  name: "A",
  organizationId: "org1",
  organizationType: "agency",
  role: "content_creator",
  workspaceIds: ["ws-a"],
  demo: true,
};

describe("permissions and client isolation", () => {
  it("creator can draft but cannot direct publish or approve", () => {
    expect(hasPermission(base, "content.create")).toBe(true);
    expect(hasPermission(base, "content.publish")).toBe(false);
    expect(hasPermission(base, "content.approve")).toBe(false);
  });

  it("assigned team member cannot access another client workspace", () => {
    expect(canAccessWorkspace(base, "ws-a")).toBe(true);
    expect(canAccessWorkspace(base, "ws-b")).toBe(false);
    expect(() => requirePermission(base, "workspace.view", "ws-b")).toThrow("Workspace not found");
  });

  it("agency owner is organization-wide and can publish directly", () => {
    const owner = { ...base, role: "agency_owner" as const, workspaceIds: [] };
    expect(canAccessWorkspace(owner, "ws-b")).toBe(true);
    expect(hasPermission(owner, "content.publish")).toBe(true);
    expect(hasPermission(owner, "quota.override")).toBe(true);
  });

  it("client viewer is read-only; approver can approve but not publish", () => {
    const viewer = { ...base, role: "client_viewer" as const };
    const approver = { ...base, role: "client_approver" as const };
    expect(hasPermission(viewer, "content.comment")).toBe(false);
    expect(hasPermission(approver, "content.approve")).toBe(true);
    expect(hasPermission(approver, "content.publish")).toBe(false);
  });
});
