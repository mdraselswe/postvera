import { and, eq, lte } from "drizzle-orm";
import type { ActorContext } from "../src/domain/postvera/types";
import { closeDb, getDb, schema } from "../src/infrastructure/db/client";
import { closeQueue, getQueue, OUTBOX_QUEUE, PUBLISH_QUEUE } from "../src/infrastructure/queue/queue";
import {
  claimPublications,
  persistPublishingOutcome,
  processPublication,
} from "../src/features/postvera/server/publishing-service";
import { bumpAggregateRevision, loadDbStateWithRevision } from "../src/features/postvera/server/service";
import { executeDueAccountDeletions } from "../src/features/postvera/server/account-deletion-service";

/**
 * Postvera worker. Run separately from the web app:
 *   pnpm worker
 * Requires DATABASE_URL. Claims due publications atomically, processes them
 * through connector adapters, and dispatches outbox events to pg-boss.
 */

async function organizationForWorkspace(workspaceId: string): Promise<string | null> {
  const db = getDb();
  const [workspace] = await db
    .select()
    .from(schema.postveraWorkspaces)
    .where(eq(schema.postveraWorkspaces.id, workspaceId));
  return workspace?.organizationId ?? null;
}

function systemActor(organizationId: string): ActorContext {
  return {
    userId: "postvera-worker",
    email: "worker@postvera.internal",
    name: "Postvera Worker",
    organizationId,
    organizationType: "agency",
    role: "platform_admin",
    workspaceIds: [],
    demo: false,
  };
}

async function processOne(publicationId: string) {
  const db = getDb();
  const [row] = await db
    .select({ workspaceId: schema.postveraPublications.workspaceId })
    .from(schema.postveraPublications)
    .where(eq(schema.postveraPublications.id, publicationId));
  if (!row) return;
  const organizationId = await organizationForWorkspace(row.workspaceId);
  if (!organizationId) return;
  const actor = systemActor(organizationId);
  // Atomic claim (revision bump + conditional scheduled -> publishing):
  // only one worker/action wins; the provider call runs after the claim
  // transaction commits, holding no lock.
  const claimed = await claimPublications(actor, [publicationId], ["scheduled"]);
  if (claimed.length === 0) return;
  const { state, revision } = await loadDbStateWithRevision(actor);
  const before = structuredClone(state);
  await processPublication(state, actor, publicationId, undefined, new Date(), { claimed: true });
  // A user edit committed during the provider call merges instead of
  // overwriting it or repeating the provider call.
  await persistPublishingOutcome(actor, before, state, revision);
}

async function dispatchOutbox() {
  const db = getDb();
  const pending = await db
    .select()
    .from(schema.postveraOutboxEvents)
    .where(eq(schema.postveraOutboxEvents.status, "pending"))
    .limit(100);
  const queue = await getQueue();
  for (const event of pending) {
    const publicationId = event.payload.publicationId;
    if (typeof publicationId === "string") {
      await queue.send(
        PUBLISH_QUEUE,
        { publicationId },
        {
          startAfter: new Date(String(event.payload.scheduledAtUtc ?? Date.now())),
          singletonKey: publicationId,
        },
      );
    }
    // Mark dispatched conditionally with a revision bump first, so a
    // stale aggregate persist can neither revert it to pending nor
    // deadlock against this writer.
    const organizationId = await organizationForWorkspace(event.workspaceId);
    if (organizationId) {
      await db.transaction(async (tx) => {
        await bumpAggregateRevision(tx, organizationId);
        await tx
          .update(schema.postveraOutboxEvents)
          .set({ status: "dispatched", dispatchedAt: new Date() })
          .where(
            and(
              eq(schema.postveraOutboxEvents.id, event.id),
              eq(schema.postveraOutboxEvents.status, "pending"),
            ),
          );
      });
    }
  }
}

async function enqueueDue() {
  const db = getDb();
  const due = await db
    .select()
    .from(schema.postveraPublications)
    .where(
      and(
        eq(schema.postveraPublications.status, "scheduled"),
        lte(schema.postveraPublications.scheduledAtUtc, new Date()),
      ),
    )
    .limit(100);
  const queue = await getQueue();
  for (const publication of due) {
    await queue.send(PUBLISH_QUEUE, { publicationId: publication.id }, { singletonKey: publication.id });
  }
}

async function processDueDirect() {
  const db = getDb();
  const due = await db
    .select({ id: schema.postveraPublications.id })
    .from(schema.postveraPublications)
    .where(
      and(
        eq(schema.postveraPublications.status, "scheduled"),
        lte(schema.postveraPublications.scheduledAtUtc, new Date()),
      ),
    )
    .limit(100);
  for (const publication of due) await processOne(publication.id);
  return due.length;
}

async function runOnce() {
  try {
    await dispatchOutbox();
    const processed = await processDueDirect();
    await executeDueAccountDeletions();
    console.info(`Postvera worker once complete: ${processed} due publication(s) checked`);
  } finally {
    // pg-boss keeps timers/pool open; without stopping it --once never exits.
    await closeQueue();
    await closeDb();
  }
}

async function main() {
  if (process.argv.includes("--once")) {
    await runOnce();
    return;
  }
  const queue = await getQueue();
  await queue.work<{ publicationId: string }>(
    PUBLISH_QUEUE,
    { batchSize: 1, localConcurrency: 4, pollingIntervalSeconds: 2 },
    async (jobs) => {
      for (const job of jobs) await processOne(job.data.publicationId);
      return { ok: true };
    },
  );
  await queue.work(OUTBOX_QUEUE, { batchSize: 1 }, async () => {
    await dispatchOutbox();
    return { ok: true };
  });
  await queue.schedule(OUTBOX_QUEUE, "* * * * *", {}, { key: "outbox-dispatch" });
  // Account deletions past their grace period execute here, on the same
  // 30-second sweep as publishing (see data-retention-and-deletion.md).
  await executeDueAccountDeletions().catch((error: Error) =>
    console.error("executeDueAccountDeletions failed", error.message),
  );
  // Drain anything already due at startup instead of waiting for the timers.
  await dispatchOutbox().catch((error: Error) => console.error("dispatchOutbox failed", error.message));
  await enqueueDue().catch((error: Error) => console.error("enqueueDue failed", error.message));
  const timer = setInterval(() => {
    dispatchOutbox().catch((error: Error) => console.error("dispatchOutbox failed", error.message));
    enqueueDue().catch((error: Error) => console.error("enqueueDue failed", error.message));
    executeDueAccountDeletions().catch((error: Error) =>
      console.error("executeDueAccountDeletions failed", error.message),
    );
  }, 30_000);
  console.info("Postvera worker started");
  let stopping = false;
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      if (stopping) return;
      stopping = true;
      clearInterval(timer);
      queue
        .stop({ graceful: true, timeout: 30_000 })
        .then(() => closeDb())
        .then(
          () => process.exit(0),
          () => process.exit(1),
        );
    });
  }
}

main().catch((error: Error) => {
  console.error("Postvera worker failed", error.message);
  process.exit(1);
});
