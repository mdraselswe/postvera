import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken } from "./token-encryption";

describe("token encryption", () => {
  it("round-trips and never contains plaintext", () => {
    const { encrypted, keyVersion } = encryptToken("secret-token-value");
    expect(keyVersion).toBe(1);
    expect(encrypted).not.toContain("secret-token-value");
    expect(decryptToken(encrypted)).toBe("secret-token-value");
  });

  it("rejects tampered ciphertext", () => {
    const { encrypted } = encryptToken("secret-token-value");
    const tampered = `${encrypted.slice(0, -2)}aa`;
    expect(() => decryptToken(tampered)).toThrow();
  });
});
