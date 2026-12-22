import { describe, expect, it } from "vitest";
import { createDemoState, DEMO_ACTORS } from "./server/seed";
import { markNotificationsRead, scopedState } from "./server/service";
import {
  ALL_WORKSPACES,
  filterStateByWorkspace,
  notificationRoute,
  resolveWorkspaceSelection,
  searchPostvera,
  unreadNotificationCount,
} from "./shell-logic";

const actor = (userId: string) => {
  const found = DEMO_ACTORS.find((item) => item.userId === userId);
  if (!found) throw new Error(`missing demo actor ${userId}`);
  return found;
};

describe("resolveWorkspaceSelection", () => {
  const workspaces = scopedState(createDemoState(), actor("demo-agency-owner")).workspaces;

  it("offers all-workspaces only to multi-workspace actors", () => {
    expect(resolveWorkspaceSelection(workspaces, null, null)).toBe(ALL_WORKSPACES);
    const single = workspaces.slice(0, 1);
    expect(resolveWorkspaceSelection(single, ALL_WORKSPACES, ALL_WORKSPACES)).toBe(single[0]?.id);
  });

  it("prefers the URL, then the stored preference, ignoring unauthorized ids", () => {
    expect(resolveWorkspaceSelection(workspaces, "ws-client-b", "ws-client-a")).toBe("ws-client-b");
    expect(resolveWorkspaceSelection(workspaces, "ws-not-mine", "ws-client-a")).toBe("ws-client-a");
    expect(resolveWorkspaceSelection(workspaces, "ws-not-mine", "also-not-mine")).toBe(ALL_WORKSPACES);
    expect(resolveWorkspaceSelection(workspaces, null, ALL_WORKSPACES)).toBe(ALL_WORKSPACES);
  });
});

describe("filterStateByWorkspace", () => {
  it("keeps only the selected workspace's rows plus org-wide rows", () => {
    const scoped = scopedState(createDemoState(), actor("demo-agency-owner"));
    const filtered = filterStateByWorkspace(scoped, "ws-client-b");
    expect(filtered.workspaces.map((workspace) => workspace.id)).toEqual(["ws-client-b"]);
    expect(filtered.media.every((media) => media.workspaceId === "ws-client-b")).toBe(true);
    expect(filtered.contents).toHaveLength(0);
    expect(filtered.organizations).toHaveLength(1);
    expect(filtered.members.some((member) => member.workspaceId === null)).toBe(true);
    expect(filterStateByWorkspace(scoped, ALL_WORKSPACES)).toBe(scoped);
  });
});

describe("searchPostvera", () => {
  const scoped = scopedState(createDemoState(), actor("demo-agency-owner"));

  it("finds workspaces, content, media and connections with routes", () => {
    const winter = searchPostvera(scoped, "winter offer");
    expect(winter.some((result) => result.kind === "content" && result.route === "/app/content")).toBe(true);
    expect(winter.some((result) => result.kind === "media" && result.route === "/app/media")).toBe(true);
    const client = searchPostvera(scoped, "client c");
    expect(client[0]).toMatchObject({ kind: "workspace", workspaceId: "ws-client-c" });
    const connection = searchPostvera(scoped, "tiktok");
    expect(connection.some((result) => result.kind === "connection")).toBe(true);
  });

  it("never returns data outside the authorized scoped state", () => {
    const clientA = scopedState(createDemoState(), actor("demo-client-a"));
    expect(searchPostvera(clientA, "client b")).toEqual([]);
    expect(searchPostvera(clientA, "product-carousel")).toEqual([]);
    expect(searchPostvera(clientA, "winter").length).toBeGreaterThan(0);
  });

  it("requires every token and handles empty queries", () => {
    expect(searchPostvera(scoped, "")).toEqual([]);
    expect(searchPostvera(scoped, "winter nonexistenttoken")).toEqual([]);
  });
});

describe("notifications", () => {
  it("personal notifications are visible only to their user", () => {
    const state = createDemoState();
    const owner = scopedState(state, actor("demo-agency-owner"));
    const clientA = scopedState(state, actor("demo-client-a"));
    expect(owner.notifications.some((item) => item.id === "notification-demo-personal")).toBe(true);
    // Client A can see workspace A but not the owner's personal notice.
    expect(clientA.notifications.some((item) => item.id === "notification-demo-personal")).toBe(false);
    expect(clientA.notifications.some((item) => item.id === "notification-demo-published")).toBe(true);
    // Nor workspace B/D notices.
    expect(clientA.notifications.some((item) => item.workspaceId === "ws-client-b")).toBe(false);
    expect(clientA.notifications.some((item) => item.workspaceId === "ws-client-d")).toBe(false);
  });

  it("read receipts are per-user: marking read does not hide it for others", () => {
    const state = createDemoState();
    const owner = actor("demo-agency-owner");
    const manager = actor("demo-agency-manager");
    // Manager already read the published notice in the seed; owner has not.
    expect(
      scopedState(state, manager).notifications.find((item) => item.id === "notification-demo-published")
        ?.readAt,
    ).toBeTruthy();
    expect(
      scopedState(state, owner).notifications.find((item) => item.id === "notification-demo-published")
        ?.readAt,
    ).toBeNull();

    markNotificationsRead(state, owner, "notification-demo-published");
    expect(
      scopedState(state, owner).notifications.find((item) => item.id === "notification-demo-published")
        ?.readAt,
    ).toBeTruthy();
    // Client A still sees it unread.
    expect(
      scopedState(state, actor("demo-client-a")).notifications.find(
        (item) => item.id === "notification-demo-published",
      )?.readAt,
    ).toBeNull();
  });

  it("mark-all only touches the actor's visible notifications and rejects foreign ids", () => {
    const state = createDemoState();
    const clientA = actor("demo-client-a");
    expect(() => markNotificationsRead(state, clientA, "notification-demo-approval")).toThrow();
    markNotificationsRead(state, clientA);
    expect(unreadNotificationCount(scopedState(state, clientA).notifications)).toBe(0);
    expect(unreadNotificationCount(scopedState(state, actor("demo-agency-owner")).notifications)).toBe(4);
  });

  it("routes notifications to the relevant page", () => {
    const state = createDemoState();
    const byId = (id: string) => {
      const found = state.notifications.find((item) => item.id === id);
      if (!found) throw new Error(id);
      return found;
    };
    expect(notificationRoute(byId("notification-demo-approval"))).toBe("/app/calendar");
    expect(notificationRoute(byId("notification-demo-published"))).toBe("/app/publishing");
    expect(notificationRoute(byId("notification-demo-connection"))).toBe("/app/settings");
    expect(notificationRoute(byId("notification-demo-personal"))).toBe("/app/content");
  });
});
