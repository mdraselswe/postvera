import { describe, expect, it } from "vitest";
import { assertProductionEnv, integrationStatus, serverSchema } from "./env";

describe("Postvera environment schema", () => {
  it("demo mode is explicit-only and fails closed without the flag", () => {
    const env = serverSchema.parse({});
    expect(env.APP_ENV).toBe("local");
    expect(integrationStatus(env)).toEqual({
      database: false,
      auth: false,
      mediaStorage: false,
      email: false,
      meta: false,
      tiktok: false,
      demoMode: false,
    });
    expect(() => assertProductionEnv(env)).not.toThrow();
    const demo = serverSchema.parse({ POSTVERA_DEMO_MODE: "true" });
    expect(integrationStatus(demo).demoMode).toBe(true);
  });

  it("names missing production variables without exposing values", () => {
    const env = serverSchema.parse({ APP_ENV: "production" });
    expect(() => assertProductionEnv(env)).toThrow(/DATABASE_URL/);
    expect(() => assertProductionEnv(env)).toThrow(/TOKEN_ENCRYPTION_KEY/);
    // Invitations + email verification need a provider outside local.
    expect(() => assertProductionEnv(env)).toThrow(/EMAIL_FROM/);
    expect(() => assertProductionEnv(env)).toThrow(/RESEND_API_KEY/);
  });
});

describe("demo mode safety", () => {
  it("rejects demo mode in production", () => {
    const env = serverSchema.parse({ APP_ENV: "production", POSTVERA_DEMO_MODE: "true" });
    expect(() => assertProductionEnv(env)).toThrow(/DEMO_MODE/);
  });
});
