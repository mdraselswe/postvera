import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { assertMutationRequest } from "@/features/postvera/server/request-guard";

const schema = z.object({
  event: z.enum([
    "workspace_created",
    "content_scheduled",
    "approval_decided",
    "connection_started",
    "export_downloaded",
  ]),
  // Privacy-safe: coarse counts only, never captions, emails, tokens or client names.
  count: z.number().int().min(0).max(100000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    assertMutationRequest(request, "postvera-telemetry", 60);
  } catch {
    return NextResponse.json({ error: "request blocked" }, { status: 403 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid event" }, { status: 400 });
  console.warn(JSON.stringify({ type: "postvera_telemetry", ...parsed.data, at: new Date().toISOString() }));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
