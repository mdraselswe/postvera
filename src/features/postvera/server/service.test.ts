import { describe, expect, it } from "vitest";
import { inviteMember } from "./invitation-service";
import { createWorkspace, scopedState } from "./service";
import { createDemoState, DEMO_ACTORS } from "./seed";

const owner = DEMO_ACTORS[0];
const creator = DEMO_ACTORS[1];
const clientA = DEMO_ACTORS[2];
if (!owner || !creator || !clientA) throw new Error("demo actors missing");

describe("workspace service isolation", () => {
  it("client A sees only Client A workspace", () => {
    const scoped = scopedState(createDemoState(), clientA);
    expect(scoped.workspaces.map((workspace) => workspace.id)).toEqual(["ws-client-a"]);
  });

  it("creator sees assigned A+B only and cannot create workspace/invite", () => {
    const state = createDemoState();
    expect(scopedState(state, creator).workspaces).toHaveLength(2);
    expect(() => createWorkspace(state, creator, { name: "Nope" })).toThrow(/permission/);
    expect(() =>
      inviteMember(state, creator, {
        email: "x@example.com",
        role: "client_viewer",
        workspaceId: "ws-client-a",
      }),
    ).toThrow(/permission/);
  });

  it("owner creates workspace with Direct default, brand kit and package period", () => {
    const state = createDemoState();
    const workspace = createWorkspace(state, owner, { name: "Client F", quotaTotal: 20 });
    expect(workspace.approvalMode).toBe("direct");
    expect(state.brandKits.some((kit) => kit.workspaceId === workspace.id)).toBe(true);
    expect(state.packagePeriods.find((period) => period.workspaceId === workspace.id)?.quotaTotal).toBe(20);
  });
});
