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

const productionEnv = (extra: Record<string, string> = {}) =>
  serverSchema.parse({
    APP_ENV: "production",
    DATABASE_URL: "postgres://example.invalid/postvera",
    BETTER_AUTH_SECRET: "x".repeat(32),
    BETTER_AUTH_URL: "https://postvera.example.com",
    TOKEN_ENCRYPTION_KEY: "y".repeat(32),
    EMAIL_FROM: "Postvera <noreply@mail.example.com>",
    RESEND_API_KEY: "re_test_1234567890",
    ...extra,
  });

describe("optional social integrations", () => {
  it("redirect URIs alone (deploy config, no credentials yet) do not fail production", () => {
    // Regression: render.yaml always sets META/TIKTOK_REDIRECT_URI while
    // the credentials stay blank until app review; the gate threw and
    // every signed-in user got a generic load error.
    const env = productionEnv({
      META_REDIRECT_URI: "https://postvera.example.com/api/postvera/oauth/meta/callback",
      TIKTOK_REDIRECT_URI: "https://postvera.example.com/api/postvera/oauth/tiktok/callback",
    });
    expect(() => assertProductionEnv(env)).not.toThrow();
    expect(integrationStatus(env).meta).toBe(false);
    expect(integrationStatus(env).tiktok).toBe(false);
  });

  it("a credential without the rest of its group still fails closed", () => {
    const env = productionEnv({ META_APP_ID: "123" });
    expect(() => assertProductionEnv(env)).toThrow(/META_APP_SECRET/);
    expect(() => assertProductionEnv(env)).toThrow(/META_REDIRECT_URI/);
  });
});

describe("demo mode safety", () => {
  it("rejects demo mode in production", () => {
    const env = serverSchema.parse({ APP_ENV: "production", POSTVERA_DEMO_MODE: "true" });
    expect(() => assertProductionEnv(env)).toThrow(/DEMO_MODE/);
  });
});
