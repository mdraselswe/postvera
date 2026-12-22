import { z, ZodError } from "zod";
import { PostveraError } from "@/domain/postvera/permissions";
import { previewInvitation } from "@/features/postvera/server/invitation-service";
import { assertMutationRequest } from "@/features/postvera/server/request-guard";

const bodySchema = z.object({ token: z.string().min(20).max(200) });

/**
 * Invitation preview is a POST so the token travels in the body, not in
 * URLs/logs beyond the original email link. It never mutates membership.
 */
export async function POST(request: Request) {
  try {
    assertMutationRequest(request, "invitation-preview", 60);
    const { token } = bodySchema.parse(await request.json());
    return Response.json(await previewInvitation(request, token), {
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  } catch (error) {
    if (error instanceof PostveraError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof ZodError) {
      return Response.json({ error: "Invalid invitation link", code: "invitation_invalid" }, { status: 400 });
    }
    console.error("Invitation preview failed", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "Could not load this invitation" }, { status: 500 });
  }
}
