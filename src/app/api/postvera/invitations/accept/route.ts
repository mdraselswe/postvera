import { z, ZodError } from "zod";
import { PostveraError } from "@/domain/postvera/permissions";
import { acceptInvitation } from "@/features/postvera/server/invitation-service";
import { assertMutationRequest } from "@/features/postvera/server/request-guard";

const bodySchema = z.object({ token: z.string().min(20).max(200) });

/** Accept is POST-only: opening the email link never joins by itself. */
export async function POST(request: Request) {
  try {
    assertMutationRequest(request, "invitation-accept", 30);
    const { token } = bodySchema.parse(await request.json());
    return Response.json(await acceptInvitation(request, token), {
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  } catch (error) {
    if (error instanceof PostveraError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof ZodError) {
      return Response.json({ error: "Invalid invitation link", code: "invitation_invalid" }, { status: 400 });
    }
    console.error("Invitation accept failed", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "Could not accept this invitation" }, { status: 500 });
  }
}
