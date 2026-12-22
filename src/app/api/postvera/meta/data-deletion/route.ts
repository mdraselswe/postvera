import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/config/env";
import { PostveraError } from "@/domain/postvera/permissions";
import {
  executeMetaDataDeletion,
  verifyMetaSignedRequest,
} from "@/features/postvera/server/deletion-service";
import { assertRateLimit } from "@/features/postvera/server/request-guard";

/**
 * Meta data-deletion callback. Verifies the signed_request HMAC, deletes
 * stored credentials and Meta-derived data in one transaction, and returns
 * Meta's required { url, confirmation_code } JSON. Idempotent: a retried
 * callback for the same event returns the same confirmation code.
 */
export async function POST(request: NextRequest) {
  try {
    assertRateLimit(request, "meta-data-deletion", 60);
    const secret = serverEnv().META_APP_SECRET;
    if (!secret || !serverEnv().DATABASE_URL) {
      // Fail closed and retryable: never acknowledge a deletion we cannot
      // actually perform.
      return NextResponse.json(
        { error: "Meta data deletion is not configured" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    let signedRequest: string | null = null;
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body: unknown = await request.json().catch(() => null);
      if (body && typeof body === "object" && "signed_request" in body) {
        const value = (body as { signed_request: unknown }).signed_request;
        signedRequest = typeof value === "string" ? value : null;
      }
    } else {
      const form = await request.formData().catch(() => null);
      const value = form?.get("signed_request");
      signedRequest = typeof value === "string" ? value : null;
    }
    if (!signedRequest) {
      return NextResponse.json(
        { error: "signed_request required" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const signed = verifyMetaSignedRequest(signedRequest, secret);
    const result = await executeMetaDataDeletion(signed, secret);
    return NextResponse.json(
      {
        url: `${request.nextUrl.origin}/en/data-deletion/?code=${encodeURIComponent(result.confirmationCode)}`,
        confirmation_code: result.confirmationCode,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof PostveraError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    console.error("Meta data deletion failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json(
      { error: "Data deletion failed; retry" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
