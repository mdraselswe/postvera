import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { serverEnv } from "@/config/env";
import * as schema from "./schema";

export type PostveraDb = NodePgDatabase<typeof schema>;

let pool: Pool | undefined;
let db: PostveraDb | undefined;

/** Lazy: importing this module must not require DATABASE_URL (build/demo). */
export function getDb(): PostveraDb {
  if (db) return db;
  const url = serverEnv().DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for database mode");
  pool = new Pool({ connectionString: url, max: 10 });
  db = drizzle(pool, { schema });
  return db;
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = undefined;
  db = undefined;
}

export { schema };
