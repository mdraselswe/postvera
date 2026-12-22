import { PostveraError } from "@/domain/postvera/permissions";

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Same-origin guard for cookie-authenticated mutations (defense in depth with SameSite). */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const url = new URL(request.url);
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    throw new PostveraError("forbidden", "Invalid request origin", 403);
  }
  // Next may normalize request.url's host (e.g. 127.0.0.1 -> localhost);
  // the Host header is what the browser actually addressed.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const expected = host ? `${originUrl.protocol}//${host}` : url.origin;
  if (originUrl.origin !== expected && originUrl.origin !== url.origin) {
    throw new PostveraError("forbidden", "Cross-origin request blocked", 403);
  }
}

/** Small in-process limiter for pilot scale; replace with shared store when horizontally scaled. */
export function assertRateLimit(request: Request, key: string, limit = 120, windowMs = 60_000): void {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const identity = forwarded || request.headers.get("x-real-ip") || "local";
  const bucketKey = `${key}:${identity}`;
  const now = Date.now();
  const bucket = buckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    throw new PostveraError("rate_limited", "Too many requests; try again shortly", 429);
  }
}

export function assertMutationRequest(request: Request, key: string, limit = 120): void {
  assertSameOrigin(request);
  assertRateLimit(request, key, limit);
}
