import { describe, expect, it } from "vitest";
import { scheduleContent } from "./schedule-service";
import { processDuePublications, processPublication, retryPublication } from "./publishing-service";
import { createDemoState, DEMO_ACTORS } from "./seed";

const owner = DEMO_ACTORS[0];
if (!owner) throw new Error("owner missing");

describe("publishing engine with fake connector", () => {
  it("Direct mode publishes all platforms and consumes quota once", async () => {
    const state = createDemoState();
    scheduleContent(state, owner, {
      contentId: "content-demo-1",
      scheduledAtUtc: "2026-12-22T13:00:00.000Z",
    });
    const results = await processDuePublications(state, owner, new Date("2026-12-22T13:05:00.000Z"));
    expect(results.every((item) => item.status === "published")).toBe(true);
    expect(state.quotaLedger.filter((item) => item.type === "consume")).toHaveLength(1);
    expect(state.contents[0]?.status).toBe("published");
    // Idempotent: processing again does not create new attempts.
    const attempts = state.attempts.length;
    await processPublication(state, owner, results[0]?.id ?? "");
    expect(state.attempts).toHaveLength(attempts);
  });

  it("missed schedule is held, not auto-published", async () => {
    const state = createDemoState();
    const [publication] = scheduleContent(state, owner, {
      contentId: "content-demo-1",
      scheduledAtUtc: "2026-12-22T10:00:00.000Z",
      platforms: ["facebook"],
    });
    const result = await processPublication(
      state,
      owner,
      publication?.id ?? "",
      undefined,
      new Date("2026-12-22T13:00:00.000Z"),
    );
    expect(result.status).toBe("held");
  });

  it("retryable failure backs off; permanent failure is partial", async () => {
    const state = createDemoState();
    const fb = state.variants.find((item) => item.platform === "facebook");
    const ig = state.variants.find((item) => item.platform === "instagram");
    if (fb) fb.options = { fakeOutcome: "retryable" };
    if (ig) ig.options = { fakeOutcome: "permanent" };
    scheduleContent(state, owner, {
      contentId: "content-demo-1",
      scheduledAtUtc: "2026-12-22T13:00:00.000Z",
    });
    await processDuePublications(state, owner, new Date("2026-12-22T13:05:00.000Z"));
    const byPlatform = Object.fromEntries(state.publications.map((item) => [item.platform, item.status]));
    expect(byPlatform.facebook).toBe("scheduled"); // retry queued
    expect(byPlatform.instagram).toBe("failed");
    expect(byPlatform.tiktok).toBe("published");
    expect(state.contents[0]?.status).toBe("scheduled");
  });

  it("manual retry after fixing fake outcome publishes without new quota", async () => {
    const state = createDemoState();
    const fb = state.variants.find((item) => item.platform === "facebook");
    if (fb) fb.options = { fakeOutcome: "permanent" };
    const [publication] = scheduleContent(state, owner, {
      contentId: "content-demo-1",
      scheduledAtUtc: "2026-12-22T13:00:00.000Z",
      platforms: ["facebook"],
    });
    await processDuePublications(state, owner, new Date("2026-12-22T13:05:00.000Z"));
    if (fb) fb.options = {};
    const retried = await retryPublication(state, owner, publication?.id ?? "");
    expect(retried.status).toBe("published");
    expect(state.quotaLedger.filter((item) => item.type === "reserve")).toHaveLength(1);
  });
});
