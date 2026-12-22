import { and, eq, lte } from "drizzle-orm";
import type { ActorContext } from "../src/domain/postvera/types";
import { closeDb, getDb, schema } from "../src/infrastructure/db/client";
import { getQueue, OUTBOX_QUEUE, PUBLISH_QUEUE } from "../src/infrastructure/queue/queue";
import { processPublication } from "../src/features/postvera/server/publishing-service";
import { loadDbState, persistDbState } from "../src/features/postvera/server/service";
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
  // Atomic claim: only one worker can move scheduled -> publishing.
  const claimed = await db
    .update(schema.postveraPublications)
    .set({ status: "publishing", updatedAt: new Date() })
    .where(
      and(
        eq(schema.postveraPublications.id, publicationId),
        eq(schema.postveraPublications.status, "scheduled"),
      ),
    )
    .returning();
  const row = claimed[0];
  if (!row) return;
  const organizationId = await organizationForWorkspace(row.workspaceId);
  if (!organizationId) return;
  const actor = systemActor(organizationId);
  const state = await loadDbState(actor);
  const publication = state.publications.find((item) => item.id === publicationId);
  if (publication) publication.status = "scheduled"; // engine performs its own claim checks
  await processPublication(state, actor, publicationId);
  await persistDbState(actor, state);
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
    await db
      .update(schema.postveraOutboxEvents)
      .set({ status: "dispatched", dispatchedAt: new Date() })
      .where(eq(schema.postveraOutboxEvents.id, event.id));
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

async function main() {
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
