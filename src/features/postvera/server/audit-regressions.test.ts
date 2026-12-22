import { describe, expect, it } from "vitest";
import { hasPermission } from "@/domain/postvera/permissions";
import { localPath, signLocalUpload, verifyLocalUpload } from "@/infrastructure/storage/storage";
import { createContent, updateVariant } from "./content-service";
import { cancelPublication, processDuePublications } from "./publishing-service";
import { decideApproval, reschedulePublication, scheduleContent } from "./schedule-service";
import { createDemoState, DEMO_ACTORS } from "./seed";
import { updateWorkspace } from "./service";

// Relative times: fixed clock times become "missed" as real time passes.
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000);

const owner = DEMO_ACTORS[0];
const clientA = DEMO_ACTORS[2];
if (!owner || !clientA) throw new Error("demo actors missing");

describe("audit regressions", () => {
  it("per-workspace role does not leak to another workspace", () => {
    const actor = {
      ...clientA,
      workspaceIds: ["ws-client-a", "ws-client-b"],
      workspaceRoles: { "ws-client-a": "client_owner" as const, "ws-client-b": "client_viewer" as const },
    };
    expect(hasPermission(actor, "data.export", "ws-client-a")).toBe(true);
    expect(hasPermission(actor, "data.export", "ws-client-b")).toBe(false);
  });

  it("local storage path cannot escape upload root and signature binds purpose/size", () => {
    expect(() => localPath("../../etc/passwd")).toThrow(/Invalid storage key/);
    const expires = Date.now() + 60_000;
    const signature = signLocalUpload("workspaces/a/file.mp4", expires, "upload", 10, "video/mp4");
    expect(verifyLocalUpload("workspaces/a/file.mp4", expires, signature, "upload", 10, "video/mp4")).toBe(
      true,
    );
    expect(verifyLocalUpload("workspaces/a/file.mp4", expires, signature, "download")).toBe(false);
    expect(verifyLocalUpload("workspaces/a/file.mp4", expires, signature, "upload", 11, "video/mp4")).toBe(
      false,
    );
  });

  it("rejects duplicate platform and cross-workspace connection", () => {
    const state = createDemoState();
    expect(() =>
      createContent(state, owner, {
        workspaceId: "ws-client-a",
        title: "Duplicate",
        variants: [{ platform: "facebook" }, { platform: "facebook" }],
      }),
    ).toThrow(/Only one variant/);
    expect(() =>
      createContent(state, owner, {
        workspaceId: "ws-client-a",
        title: "Wrong connection",
        variants: [{ platform: "facebook", socialConnectionId: "connection-ws-client-b-facebook" }],
      }),
    ).toThrow(/not found/);
  });

  it("approval rejection prevents scheduled publication", async () => {
    const state = createDemoState();
    const content = state.contents[0];
    if (!content) throw new Error("content missing");
    content.approvalMode = "approval";
    scheduleContent(state, owner, {
      contentId: content.id,
      scheduledAtUtc: inHours(2).toISOString(),
      platforms: ["facebook"],
    });
    decideApproval(state, clientA, { contentId: content.id, decision: "rejected" });
    expect(state.publications[0]?.status).toBe("waiting_approval");
    await processDuePublications(state, owner, inHours(2.1));
    expect(state.publications[0]?.status).toBe("waiting_approval");
  });

  it("reschedule cannot bypass approval and published cannot cancel", () => {
    const state = createDemoState();
    const content = state.contents[0];
    if (!content) throw new Error("content missing");
    content.approvalMode = "approval";
    const [publication] = scheduleContent(state, owner, {
      contentId: content.id,
      scheduledAtUtc: inHours(2).toISOString(),
      platforms: ["facebook"],
    });
    if (!publication) throw new Error("publication missing");
    expect(reschedulePublication(state, owner, publication.id, inHours(26).toISOString()).status).toBe(
      "waiting_approval",
    );
    publication.status = "published";
    expect(() => cancelPublication(state, owner, publication.id)).toThrow(/cannot be cancelled/);
  });

  it("partial variant/workspace patches never erase fields with undefined", () => {
    const state = createDemoState();
    const variant = state.variants[0];
    if (!variant) throw new Error("variant missing");
    variant.mediaIds = [state.media[0]?.id ?? ""];
    const updated = updateVariant(state, owner, variant.id, {
      caption: "Edited caption",
      hashtags: undefined,
      mediaIds: undefined,
      coverMediaId: undefined,
    });
    expect(updated.caption).toBe("Edited caption");
    expect(updated.mediaIds).toEqual([state.media[0]?.id]);
    expect(updated.hashtags).toBeDefined();
    const workspace = updateWorkspace(state, owner, "ws-client-a", {
      approvalMode: "notify",
      name: undefined,
      timezone: undefined,
    });
    expect(workspace.approvalMode).toBe("notify");
    expect(workspace.name).toBe("Client A");
    expect(workspace.timezone).toBeTruthy();
  });

  it("client viewer cannot process due publications", async () => {
    const state = createDemoState();
    scheduleContent(state, owner, {
      contentId: "content-demo-1",
      scheduledAtUtc: inHours(2).toISOString(),
      platforms: ["facebook"],
    });
    const viewer = { ...clientA, role: "client_viewer" as const };
    await expect(processDuePublications(state, viewer, inHours(2.1))).resolves.toEqual([]);
    expect(state.publications[0]?.status).toBe("scheduled");
  });
});
