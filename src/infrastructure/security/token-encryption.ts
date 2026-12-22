import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";

/**
 * Envelope-style token encryption: AES-256-GCM with a versioned key from
 * TOKEN_ENCRYPTION_KEY. Format: v<version>.<iv>.<tag>.<ciphertext> (base64url).
 * Plain tokens are never logged or returned by APIs.
 */
function keyBytes(): Buffer {
  const env = serverEnv();
  const raw = env.TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    if (env.APP_ENV === "local") {
      return createHash("sha256").update("postvera-local-demo-encryption-only").digest();
    }
    throw new PostveraError("encryption_unconfigured", "TOKEN_ENCRYPTION_KEY is required", 503);
  }
  const decoded = Buffer.from(raw, "base64");
  if (decoded.length === 32) return decoded;
  return createHash("sha256").update(raw).digest();
}

export function encryptToken(plain: string): { encrypted: string; keyVersion: number } {
  const version = serverEnv().TOKEN_ENCRYPTION_KEY_VERSION;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: [
      `v${version}`,
      iv.toString("base64url"),
      tag.toString("base64url"),
      ciphertext.toString("base64url"),
    ].join("."),
    keyVersion: version,
  };
}

export function decryptToken(encrypted: string): string {
  const [version, iv, tag, ciphertext] = encrypted.split(".");
  if (!version?.startsWith("v") || !iv || !tag || !ciphertext) {
    throw new PostveraError("invalid_credential", "Stored credential is malformed", 500);
  }
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString(
    "utf8",
  );
}
