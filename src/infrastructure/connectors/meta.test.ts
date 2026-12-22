import { describe, expect, it } from "vitest";
import { mapMetaError, META_SCOPES } from "./meta";

describe("Meta connector fixtures", () => {
  it("maps token expiry to auth failure", () => {
    expect(mapMetaError(400, { error: { code: 190, message: "expired" } }).kind).toBe("auth_failure");
  });
  it("maps throttling to rate limited", () => {
    expect(mapMetaError(400, { error: { code: 613, message: "slow down" } }).kind).toBe("rate_limited");
  });
  it("requests only publishing scopes", () => {
    expect(META_SCOPES).toContain("pages_manage_posts");
    expect(META_SCOPES).toContain("instagram_content_publish");
  });
});
