import { PgBoss } from "pg-boss";
import { serverEnv } from "@/config/env";

export const PUBLISH_QUEUE = "postvera.publish";
export const OUTBOX_QUEUE = "postvera.outbox";
export const MEDIA_QUEUE = "postvera.media";
export const HEALTH_QUEUE = "postvera.health";

let boss: PgBoss | undefined;

export async function getQueue(): Promise<PgBoss> {
  if (boss) return boss;
  const url = serverEnv().DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for the worker queue");
  boss = new PgBoss({ connectionString: url, instanceName: "postvera-worker" });
  boss.on("error", (error) => console.error("pg-boss error", error.message));
  await boss.start();
  await boss.createQueue(PUBLISH_QUEUE, {
    policy: "singleton",
    retryLimit: 5,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 900,
  });
  await boss.createQueue(OUTBOX_QUEUE, { retryLimit: 5, retryDelay: 30, retryBackoff: true });
  await boss.createQueue(MEDIA_QUEUE, { retryLimit: 3, retryDelay: 60, retryBackoff: true });
  await boss.createQueue(HEALTH_QUEUE, { retryLimit: 2, retryDelay: 300 });
  return boss;
}

export async function enqueuePublication(publicationId: string, scheduledAtUtc: string) {
  const queue = await getQueue();
  return queue.send(
    PUBLISH_QUEUE,
    { publicationId },
    {
      startAfter: new Date(scheduledAtUtc),
      singletonKey: publicationId,
      retryLimit: 5,
      retryDelay: 60,
      retryBackoff: true,
    },
  );
}

export async function closeQueue(): Promise<void> {
  await boss?.stop({ graceful: true, timeout: 30_000 });
  boss = undefined;
}
