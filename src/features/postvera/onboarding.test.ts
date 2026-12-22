import { describe, expect, it } from "vitest";
import { isSlugConflict, onboardingErrorKey, organizationSlug, suffixedSlug } from "./onboarding";

describe("organizationSlug", () => {
  it("slugifies the production onboarding name", () => {
    expect(organizationSlug("OmniScope Digital")).toBe("omniscope-digital");
  });
  it("falls back for names without latin letters", () => {
    expect(organizationSlug("ওমনিস্কোপ")).toBe("organization");
  });
});

describe("suffixedSlug", () => {
  it("appends a clean suffix for slug-conflict retries", () => {
    expect(suffixedSlug("omniscope-digital", "A1B2C3")).toBe("omniscope-digital-a1b2c3");
  });
});

describe("onboardingErrorKey", () => {
  it("maps slug conflict, session and server errors to specific messages", () => {
    expect(onboardingErrorKey({ code: "ORGANIZATION_ALREADY_EXISTS" })).toBe("app.auth.orgExists");
    expect(onboardingErrorKey({ status: 401 })).toBe("app.auth.orgSession");
    expect(onboardingErrorKey({ code: "INVALID_ORIGIN", status: 403 })).toBe("app.auth.orgSession");
    expect(onboardingErrorKey({ status: 500 })).toBe("app.auth.orgServer");
    expect(onboardingErrorKey(null)).toBe("app.auth.orgFailed");
  });
  it("detects slug conflicts for the retry path", () => {
    expect(isSlugConflict({ code: "ORGANIZATION_ALREADY_EXISTS" })).toBe(true);
    expect(isSlugConflict({ code: "INTERNAL" })).toBe(false);
  });
});
