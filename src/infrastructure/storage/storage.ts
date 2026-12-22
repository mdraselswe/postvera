import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { hasObjectStorage, isDemoMode, serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";

export interface PresignedUpload {
  mode: "s3" | "local";
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}

function objectStorageConfigured() {
  return hasObjectStorage(serverEnv());
}

function bucket() {
  const env = serverEnv();
  return env.S3_BUCKET ?? env.R2_BUCKET;
}

function s3() {
  const env = serverEnv();
  const generic = Boolean(
    env.S3_ENDPOINT && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_BUCKET,
  );
  return new S3Client({
    region: generic ? (env.S3_REGION ?? "auto") : "auto",
    endpoint: generic ? env.S3_ENDPOINT : `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    forcePathStyle: generic ? env.S3_FORCE_PATH_STYLE : false,
    credentials: {
      accessKeyId: (generic ? env.S3_ACCESS_KEY_ID : env.R2_ACCESS_KEY_ID) ?? "",
      secretAccessKey: (generic ? env.S3_SECRET_ACCESS_KEY : env.R2_SECRET_ACCESS_KEY) ?? "",
    },
  });
}

function localSecret() {
  const env = serverEnv();
  const secret = env.TOKEN_ENCRYPTION_KEY ?? env.BETTER_AUTH_SECRET;
  if (secret) return secret;
  if (env.APP_ENV === "local") return "postvera-local-demo-only";
  throw new PostveraError("storage_unconfigured", "Local media signing secret is not configured", 503);
}

export type LocalObjectPurpose = "upload" | "download";

export function signLocalUpload(
  storageKey: string,
  expiresAt: number,
  purpose: LocalObjectPurpose = "upload",
  sizeBytes?: number,
  mimeType?: string,
): string {
  return createHmac("sha256", localSecret())
    .update(`${purpose}.${storageKey}.${expiresAt}.${sizeBytes ?? ""}.${mimeType ?? ""}`)
    .digest("hex");
}

export function verifyLocalUpload(
  storageKey: string,
  expiresAt: number,
  signature: string,
  purpose: LocalObjectPurpose = "upload",
  sizeBytes?: number,
  mimeType?: string,
) {
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;
  const expected = Buffer.from(signLocalUpload(storageKey, expiresAt, purpose, sizeBytes, mimeType));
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
  if (objectStorageConfigured()) {
    const url = await getSignedUrl(
      s3(),
      new PutObjectCommand({
        Bucket: bucket(),
        Key: input.storageKey,
        ContentType: input.mimeType,
        ContentLength: input.sizeBytes,
      }),
      { expiresIn: 15 * 60 },
    );
    return {
      mode: "s3",
      uploadUrl: url,
      method: "PUT",
      headers: { "Content-Type": input.mimeType },
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }
  if (!isDemoMode(env) && env.APP_ENV !== "local") {
    throw new PostveraError("storage_unconfigured", "Object media storage is not configured", 503);
  }
  const signature = signLocalUpload(input.storageKey, expiresAt, "upload", input.sizeBytes, input.mimeType);
  const params = new URLSearchParams({
    key: input.storageKey,
    expires: String(expiresAt),
    size: String(input.sizeBytes),
    type: input.mimeType,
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
  if (objectStorageConfigured()) {
    return getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket(), Key: storageKey }), {
      expiresIn: 60 * 60,
    });
  }
  const expiresAt = Date.now() + 60 * 60 * 1000;
  const params = new URLSearchParams({
    key: storageKey,
    expires: String(expiresAt),
    purpose: "download",
    signature: signLocalUpload(storageKey, expiresAt, "download"),
  });
  return `/api/postvera/uploads/local?${params.toString()}`;
}

export async function verifyStoredObject(storageKey: string) {
  if (objectStorageConfigured()) {
    const head = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: storageKey }));
    return { sizeBytes: head.ContentLength ?? 0, mimeType: head.ContentType ?? "" };
  }
  const file = localPath(storageKey);
  const info = await stat(file);
  return { sizeBytes: info.size, mimeType: "" };
}

export function localPath(storageKey: string): string {
  const root = path.resolve(process.cwd(), ".postvera-uploads");
  const safe = storageKey.replace(/\\/g, "/").replace(/^\/+/, "");
  const resolved = path.resolve(root, safe);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new PostveraError("invalid_media", "Invalid storage key", 400);
  }
  return resolved;
}

export async function writeLocalObject(storageKey: string, body: ArrayBuffer) {
  const file = localPath(storageKey);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(body));
}

export async function readLocalObject(storageKey: string) {
  return readFile(localPath(storageKey));
}

/** Delete a stored object (data-deletion execution). Missing is success. */
export async function deleteStoredObject(storageKey: string): Promise<void> {
  if (objectStorageConfigured()) {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: storageKey }));
    return;
  }
  await rm(localPath(storageKey), { force: true });
}
