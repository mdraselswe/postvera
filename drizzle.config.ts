import { defineConfig } from "drizzle-kit";

// drizzle-kit runs outside Next; this config is the one documented exception
// to reading DATABASE_URL directly. Generate works offline with the
// placeholder; migrate requires a real DATABASE_URL in the environment.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/infrastructure/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://postvera:postvera@localhost:5432/postvera",
  },
});
