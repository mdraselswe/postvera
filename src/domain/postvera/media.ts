import { PostveraError } from "./permissions";
import type { Platform } from "./types";

export const ALLOWED_MEDIA_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
]);

export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;

export function validateMedia(input: { mimeType: string; sizeBytes: number; fileName: string }) {
  if (!ALLOWED_MEDIA_TYPES.has(input.mimeType)) {
    throw new PostveraError("invalid_media", `Unsupported media type: ${input.mimeType}`, 400);
  }
  if (input.sizeBytes <= 0 || input.sizeBytes > MAX_MEDIA_BYTES) {
    throw new PostveraError("invalid_media", "Media size must be between 1 byte and 200 MB", 400);
  }
  if (!input.fileName.trim()) throw new PostveraError("invalid_media", "File name required", 400);
}

export function validateVariantForPlatform(input: {
  platform: Platform;
  caption: string;
  mediaCount: number;
  hasVideo: boolean;
}): string[] {
  const warnings: string[] = [];
  if (input.platform === "instagram" && input.mediaCount === 0)
    warnings.push("Instagram requires photo or video media");
  if (input.platform === "tiktok" && !input.hasVideo) warnings.push("TikTok requires a video");
  if (input.caption.length > 2200 && input.platform === "instagram")
    warnings.push("Instagram caption exceeds 2,200 characters");
  if (input.caption.length > 2200 && input.platform === "tiktok")
    warnings.push("TikTok caption is very long; check current platform limit before publishing");
  return warnings;
}
