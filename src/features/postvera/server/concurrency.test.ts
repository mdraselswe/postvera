import { beforeEach, describe, expect, it, vi } from "vitest";
import { PostveraError } from "@/domain/postvera/permissions";
import type { ActorContext } from "@/domain/postvera/types";
import { runAction } from "./actions";
import { acceptInvitation } from "./invitation-service";
import { persistPublishingOutcome, processDuePublications, processPublication } from "./publishing-service";
import { scheduleContent } from "./schedule-service";
import { createDemoState, DEMO_ACTORS } from "./seed";
import { demoRevision, demoState, loadStateWithRevision, persistState, resetDemoState } from "./service";

const ownerCandidate = DEMO_ACTORS[0];
if (!ownerCandidate) throw new Error("owner missing");
const owner: ActorContext = ownerCandidate;

const future = () => new Date(Date.now() + 3_600_000).toISOString();
const past = () => new Date(Date.now() - 60_000).toISOString();

async function currentRevision(): Promise<number> {
  return (await loadStateWithRevision(owner)).revision;
}

function conflictCode(error: unknown): string | undefined {
  return error instanceof PostveraError ? error.code : undefined;
}

beforeEach(() => {
  resetDemoState();
});

describe("aggregate revision compare-and-swap (demo mirrors DB)", () => {
  it("two loads at the same revision: first persist wins, second conflicts and writes nothing", async () => {
    const first = await loadStateWithRevision(owner);
    const second = await loadStateWithRevision(owner);
    expect(second.revision).toBe(first.revision);

    const firstWorkspace = first.state.workspaces.find((item) => item.id === "ws-client-a");
    const secondWorkspace = second.state.workspaces.find((item) => item.id === "ws-client-a");
    if (!firstWorkspace || !secondWorkspace) throw new Error("workspace missing");
    firstWorkspace.name = "First writer";
    secondWorkspace.name = "Second writer";

    await persistState(owner, first.state, first.revision);
    await expect(persistState(owner, second.state, second.revision)).rejects.toMatchObject({
      code: "state_conflict",
      status: 409,
    });
    expect(demoState().workspaces.find((item) => item.id === "ws-client-a")?.name).toBe("First writer");
  });

  it("mutating a loaded clone does not leak into the stored aggregate before persist", async () => {
    const loaded = await loadStateWithRevision(owner);
    const workspace = loaded.state.workspaces.find((item) => item.id === "ws-client-a");
    if (!workspace) throw new Error("workspace missing");
    workspace.name = "Unpersisted";
    expect(demoState().workspaces.find((item) => item.id === "ws-client-a")?.name).not.toBe("Unpersisted");
  });
});

describe("concurrent strict actions", () => {
  it("two content creates based on the same revision: one succeeds, one 409s, retry succeeds", async () => {
    const revision = await currentRevision();
    const create = (title: string) =>
      runAction(owner, {
        type: "content.create",
        workspaceId: "ws-client-a",
        title,
        approvalMode: "direct",
        variants: [{ platform: "facebook", caption: title }],
        expectedRevision: revision,
      });
    const results = await Promise.allSettled([create("Concurrent A"), create("Concurrent B")]);
    const fulfilled = results.filter((item) => item.status === "fulfilled");
    const rejected = results.filter((item) => item.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(conflictCode((rejected[0] as PromiseRejectedResult).reason)).toBe("state_conflict");

    const titles = demoState().contents.map((item) => item.title);
    expect(titles.filter((title) => title.startsWith("Concurrent"))).toHaveLength(1);

    // The loser retries against the fresh revision and lands cleanly.
    const loserTitle = titles.includes("Concurrent A") ? "Concurrent B" : "Concurrent A";
    await runAction(owner, {
      type: "content.create",
      workspaceId: "ws-client-a",
      title: loserTitle,
      approvalMode: "direct",
      variants: [{ platform: "facebook", caption: loserTitle }],
      expectedRevision: await currentRevision(),
    });
    expect(demoState().contents.filter((item) => item.title.startsWith("Concurrent"))).toHaveLength(2);
  });

  it("schedule vs approval based on the same revision cannot both apply", async () => {
    const created = await runAction(owner, {
      type: "content.create",
      workspaceId: "ws-client-a",
      title: "Needs approval",
      approvalMode: "approval",
      variants: [{ platform: "facebook", caption: "original caption" }],
      expectedRevision: await currentRevision(),
    });
    const contentId = (created.result as { id: string }).id;
    await runAction(owner, {
      type: "content.schedule",
      contentId,
      scheduledAtUtc: future(),
      platforms: ["facebook"],
      expectedRevision: await currentRevision(),
    });
    const variantId = demoState().variants.find((item) => item.contentId === contentId)?.id;
    if (!variantId) throw new Error("variant missing");

    const revision = await currentRevision();
    const results = await Promise.allSettled([
      runAction(owner, {
        type: "content.approval",
        contentId,
        decision: "approved",
        expectedRevision: revision,
      }),
      runAction(owner, {
        type: "variant.update",
        variantId,
        caption: "edited while approving",
        expectedRevision: revision,
      }),
    ]);
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((item) => item.status === "rejected")).toHaveLength(1);

    const content = demoState().contents.find((item) => item.id === contentId);
    const variant = demoState().variants.find((item) => item.id === variantId);
    const approvalApplied = content?.approvedVersion !== null && content?.status === "scheduled";
    const editApplied = variant?.caption === "edited while approving";
    // Exactly one side applied; the other was rejected wholesale.
    expect(approvalApplied).not.toBe(editApplied);
  });

  it("strict actions without expectedRevision are rejected", async () => {
    await expect(
      runAction(owner, {
        type: "workspace.create",
        name: "No revision client",
      }),
    ).rejects.toMatchObject({ code: "revision_required", status: 400 });
  });

  it("a stale strict action conflicts before mutating anything", async () => {
    const staleRevision = await currentRevision();
    await runAction(owner, {
      type: "workspace.create",
      name: "Bump revision",
      expectedRevision: staleRevision,
    });
    const before = demoState().workspaces.length;
    await expect(
      runAction(owner, {
        type: "workspace.create",
        name: "Stale workspace",
        expectedRevision: staleRevision,
      }),
    ).rejects.toMatchObject({ code: "state_conflict", status: 409 });
    expect(demoState().workspaces).toHaveLength(before);
    expect(demoState().workspaces.some((item) => item.name === "Stale workspace")).toBe(false);
  });
});

describe("retryable actions reload instead of failing", () => {
  async function scheduleNotifyContent(): Promise<string> {
    const created = await runAction(owner, {
      type: "content.create",
      workspaceId: "ws-client-a",
      title: "Notify content",
      approvalMode: "notify",
      variants: [{ platform: "facebook", caption: "notify" }],
      expectedRevision: await currentRevision(),
    });
    await runAction(owner, {
      type: "content.schedule",
      contentId: (created.result as { id: string }).id,
      scheduledAtUtc: future(),
      platforms: ["facebook"],
      expectedRevision: await currentRevision(),
    });
    const notification = demoState().notifications.find(
      (item) => item.kind === "content_scheduled" && item.workspaceId === "ws-client-a",
    );
    if (!notification) throw new Error("notification missing");
    return notification.id;
  }

  it("notification.read with a stale revision still marks read", async () => {
    const notificationId = await scheduleNotifyContent();
    const staleRevision = await currentRevision();
    await runAction(owner, {
      type: "workspace.create",
      name: "Concurrent bump",
      expectedRevision: staleRevision,
    });
    const result = await runAction(owner, {
      type: "notification.read",
      notificationId,
      expectedRevision: staleRevision,
    });
    expect(result.state.notifications.find((item) => item.id === notificationId)?.readAt).toBeTruthy();
    expect(
      demoState().notificationReads.some(
        (read) => read.notificationId === notificationId && read.userId === owner.userId,
      ),
    ).toBe(true);
  });

  it("content.comment with a stale revision appends exactly once", async () => {
    const staleRevision = await currentRevision();
    await runAction(owner, {
      type: "workspace.create",
      name: "Concurrent bump",
      expectedRevision: staleRevision,
    });
    await runAction(owner, {
      type: "content.comment",
      contentId: "content-demo-1",
      body: "appended despite stale revision",
      kind: "comment",
      expectedRevision: staleRevision,
    });
    expect(
      demoState().comments.filter((item) => item.body === "appended despite stale revision"),
    ).toHaveLength(1);
  });
});

describe("publishing claim race and outcome merge", () => {
  it("two concurrent processPublication calls on one state publish once", async () => {
    const state = createDemoState();
    const [publication] = scheduleContent(state, owner, {
      contentId: "content-demo-1",
      scheduledAtUtc: past(),
      publishNow: true,
      platforms: ["facebook"],
    });
    if (!publication) throw new Error("publication missing");
    const results = await Promise.allSettled([
      processPublication(state, owner, publication.id),
      processPublication(state, owner, publication.id),
    ]);
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((item) => item.status === "rejected") as PromiseRejectedResult | undefined;
    expect(conflictCode(rejected?.reason)).toBe("already_claimed");
    expect(publication.attemptCount).toBe(1);
    expect(state.attempts).toHaveLength(1);
  });

  it("two concurrent process_due actions do not double-publish", async () => {
    await runAction(owner, {
      type: "content.schedule",
      contentId: "content-demo-1",
      scheduledAtUtc: past(),
      publishNow: true,
      expectedRevision: await currentRevision(),
    });
    const publicationCount = demoState().publications.length;
    await Promise.all([
      runAction(owner, { type: "publishing.process_due" }),
      runAction(owner, { type: "publishing.process_due" }),
    ]);
    expect(demoState().publications.every((item) => item.status === "published")).toBe(true);
    expect(demoState().attempts).toHaveLength(publicationCount);
    expect(demoState().quotaLedger.filter((item) => item.type === "consume")).toHaveLength(1);
  });

  it("worker outcome merges onto a concurrent user edit without reverting it", async () => {
    await runAction(owner, {
      type: "content.schedule",
      contentId: "content-demo-1",
      scheduledAtUtc: past(),
      publishNow: true,
      platforms: ["facebook"],
      expectedRevision: await currentRevision(),
    });
    // Worker loads, then a user edit commits while the provider call runs.
    const worker = await loadStateWithRevision(owner);
    const before = structuredClone(worker.state);
    await processDuePublications(worker.state, owner);
    await runAction(owner, {
      type: "workspace.update",
      workspaceId: "ws-client-a",
      name: "Renamed during publish",
      expectedRevision: worker.revision,
    });

    const persisted = await persistPublishingOutcome(owner, before, worker.state, worker.revision);
    const mergedWorkspace = persisted.state.workspaces.find((item) => item.id === "ws-client-a");
    expect(mergedWorkspace?.name).toBe("Renamed during publish");
    expect(persisted.state.publications.every((item) => item.status === "published")).toBe(true);
    expect(demoState().workspaces.find((item) => item.id === "ws-client-a")?.name).toBe(
      "Renamed during publish",
    );
    expect(demoState().quotaLedger.filter((item) => item.type === "consume")).toHaveLength(1);
    const attemptsAfterMerge = demoState().attempts.length;

    // Merging the same outcome again is a no-op (no duplicate attempts/quota).
    const again = await loadStateWithRevision(owner);
    await persistPublishingOutcome(owner, before, worker.state, again.revision);
    expect(demoState().attempts).toHaveLength(attemptsAfterMerge);
    expect(demoState().quotaLedger.filter((item) => item.type === "consume")).toHaveLength(1);
  });
});

describe("direct writers invalidate stale aggregates", () => {
  it("demo invitation accept bumps the revision", async () => {
    vi.stubEnv("POSTVERA_DEMO_MODE", "true");
    try {
      const invited = await runAction(owner, {
        type: "member.invite",
        email: "concurrent-invitee@example.test",
        role: "client_viewer",
        workspaceId: "ws-client-a",
        locale: "en",
        expectedRevision: await currentRevision(),
      });
      const devAcceptUrl = (invited.result as { devAcceptUrl?: string }).devAcceptUrl;
      if (!devAcceptUrl) throw new Error("dev accept url missing");
      const token = devAcceptUrl.split("/").at(-1) ?? "";
      const revisionBeforeAccept = demoRevision();
      const stale = await loadStateWithRevision(owner);

      const accepted = await acceptInvitation(new Request("http://localhost/accept"), token);
      expect(accepted.status).toBe("accepted");
      expect(demoRevision()).toBe(revisionBeforeAccept + 1);

      // A persist based on the pre-accept revision now conflicts instead of
      // resurrecting the pending invitation.
      await expect(persistState(owner, stale.state, stale.revision)).rejects.toMatchObject({
        code: "state_conflict",
      });
      expect(demoState().invitations[0]?.status).toBe("accepted");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
