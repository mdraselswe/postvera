import { describe, expect, it } from "vitest";
import { assertProductionEnv, integrationStatus, serverSchema } from "./env";

describe("Postvera environment schema", () => {
  it("allows Phase 0 local boot with no integration secrets", () => {
    const env = serverSchema.parse({});
    expect(env.APP_ENV).toBe("local");
    expect(integrationStatus(env)).toEqual({
      database: false,
      auth: false,
      mediaStorage: false,
      email: false,
      meta: false,
      tiktok: false,
      demoMode: true,
    });
    expect(() => assertProductionEnv(env)).not.toThrow();
  });

  it("names missing production variables without exposing values", () => {
    const env = serverSchema.parse({ APP_ENV: "production" });
    expect(() => assertProductionEnv(env)).toThrow(/DATABASE_URL/);
    expect(() => assertProductionEnv(env)).toThrow(/TOKEN_ENCRYPTION_KEY/);
  });
});

describe("demo mode safety", () => {
  it("rejects demo mode in production", () => {
    const env = serverSchema.parse({ APP_ENV: "production", POSTVERA_DEMO_MODE: "true" });
    expect(() => assertProductionEnv(env)).toThrow(/DEMO_MODE/);
  });
});
