import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { isDemoMode, serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";

export interface PresignedUpload {
  mode: "r2" | "local";
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}

function r2Configured() {
  const env = serverEnv();
  return Boolean(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET);
}

function s3() {
  const env = serverEnv();
  return new S3Client({
    region: "auto",
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID ?? "",
      secretAccessKey: env.R2_SECRET_ACCESS_KEY ?? "",
    },
  });
}

function localSecret() {
  const env = serverEnv();
  return env.TOKEN_ENCRYPTION_KEY ?? env.BETTER_AUTH_SECRET ?? "postvera-local-demo-only";
}

export function signLocalUpload(storageKey: string, expiresAt: number): string {
  return createHmac("sha256", localSecret()).update(`${storageKey}.${expiresAt}`).digest("hex");
}

export function verifyLocalUpload(storageKey: string, expiresAt: number, signature: string) {
  if (Date.now() > expiresAt) return false;
  const expected = Buffer.from(signLocalUpload(storageKey, expiresAt));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function presignUpload(input: {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<PresignedUpload> {
  const env = serverEnv();
  const expiresAt = Date.now() + 15 * 60 * 1000;
  if (r2Configured()) {
    const url = await getSignedUrl(
      s3(),
      new PutObjectCommand({
        Bucket: env.R2_BUCKET,
        Key: input.storageKey,
        ContentType: input.mimeType,
        ContentLength: input.sizeBytes,
      }),
      { expiresIn: 15 * 60 },
    );
    return {
      mode: "r2",
      uploadUrl: url,
      method: "PUT",
      headers: { "Content-Type": input.mimeType },
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }
  if (!isDemoMode(env) && env.APP_ENV !== "local") {
    throw new PostveraError("storage_unconfigured", "R2 media storage is not configured", 503);
  }
  const signature = signLocalUpload(input.storageKey, expiresAt);
  const params = new URLSearchParams({
    key: input.storageKey,
    expires: String(expiresAt),
    signature,
  });
  return {
    mode: "local",
    uploadUrl: `/api/postvera/uploads/local?${params.toString()}`,
    method: "PUT",
    headers: { "Content-Type": input.mimeType },
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

export async function presignDownload(storageKey: string): Promise<string> {
  const env = serverEnv();
  if (r2Configured()) {
    return getSignedUrl(s3(), new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: storageKey }), {
      expiresIn: 60 * 60,
    });
  }
  const expiresAt = Date.now() + 60 * 60 * 1000;
  const params = new URLSearchParams({
    key: storageKey,
    expires: String(expiresAt),
    signature: signLocalUpload(storageKey, expiresAt),
  });
  return `/api/postvera/uploads/local?${params.toString()}`;
}

export async function verifyStoredObject(storageKey: string) {
  const env = serverEnv();
  if (r2Configured()) {
    const head = await s3().send(new HeadObjectCommand({ Bucket: env.R2_BUCKET, Key: storageKey }));
    return { sizeBytes: head.ContentLength ?? 0, mimeType: head.ContentType ?? "" };
  }
  const file = localPath(storageKey);
  const info = await stat(file);
  return { sizeBytes: info.size, mimeType: "" };
}

export function localPath(storageKey: string): string {
  const safe = storageKey.replace(/[^a-zA-Z0-9/_.-]/g, "_");
  return path.join(process.cwd(), ".postvera-uploads", safe);
}

export async function writeLocalObject(storageKey: string, body: ArrayBuffer) {
  const file = localPath(storageKey);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(body));
}

export async function readLocalObject(storageKey: string) {
  return readFile(localPath(storageKey));
}
