import { describe, expect, it } from "vitest";
import { mapTikTokError, validateTikTokInput } from "./tiktok";

describe("TikTok connector fixtures", () => {
  it("maps invalid token to auth failure", () => {
    expect(mapTikTokError(401, { error: { code: "access_token_invalid", message: "bad" } }).kind).toBe(
      "auth_failure",
    );
  });
  it("requires video media", () => {
    expect(
      validateTikTokInput({
        workspaceId: "w",
        publicationId: "p",
        idempotencyKey: "k",
        platform: "tiktok",
        socialConnectionId: null,
        caption: "hi",
        hashtags: [],
        firstComment: "",
        media: [{ id: "m", mimeType: "image/png", storageKey: "k", fileName: "a.png" }],
        options: {},
        credential: "token",
      }),
    ).toContain("video");
  });
});
