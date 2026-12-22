import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/config/env";

/** Meta data-deletion callback: verify signed_request, return status URL. */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const signed = form?.get("signed_request");
  const secret = serverEnv().META_APP_SECRET;
  if (typeof signed !== "string" || !secret) {
    return NextResponse.json({ error: "signed_request required" }, { status: 400 });
  }
  const [encodedSignature, payload] = signed.split(".");
  if (!encodedSignature || !payload) {
    return NextResponse.json({ error: "malformed signed_request" }, { status: 400 });
  }
  const expected = createHmac("sha256", secret).update(payload).digest();
  const provided = Buffer.from(encodedSignature, "base64url");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 403 });
  }
  const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
    user_id?: string;
  };
  const confirmationCode = `postvera-${Date.now().toString(36)}`;
  // Actual credential deletion is handled by the support runbook keyed by
  // Meta user id; this endpoint acknowledges and gives a tracking URL.
  void data.user_id;
  return NextResponse.json({
    url: `${request.nextUrl.origin}/en/data-deletion?code=${confirmationCode}`,
    confirmation_code: confirmationCode,
  });
}
