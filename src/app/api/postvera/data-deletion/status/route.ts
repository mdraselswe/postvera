import { NextResponse, type NextRequest } from "next/server";
import { PostveraError } from "@/domain/postvera/permissions";
import { lookupDeletionStatus } from "@/features/postvera/server/deletion-service";
import { assertRateLimit } from "@/features/postvera/server/request-guard";

/**
 * Public deletion-status lookup by confirmation code. Returns only generic
 * status, timestamps and aggregate counts — never personal data. Unknown
 * and malformed codes are indistinguishable (404).
 */
export async function GET(request: NextRequest) {
  try {
    assertRateLimit(request, "deletion-status", 30);
    const code = request.nextUrl.searchParams.get("code") ?? "";
    const status = code.length >= 16 && code.length <= 128 ? await lookupDeletionStatus(code) : null;
    if (!status) {
      return NextResponse.json(
        { error: "Deletion request not found" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PostveraError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Status lookup failed" }, { status: 500 });
  }
}
