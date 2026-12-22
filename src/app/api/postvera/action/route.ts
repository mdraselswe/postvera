import { ZodError } from "zod";
import { PostveraError } from "@/domain/postvera/permissions";
import { resolveActor } from "@/features/postvera/server/actor";
import { runAction } from "@/features/postvera/server/actions";

export async function POST(request: Request) {
  try {
    const actor = await resolveActor(request);
    const body: unknown = await request.json();
    return Response.json(await runAction(actor, body), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("bail out of prerendering")) throw error;
    if (error instanceof PostveraError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof ZodError) {
      return Response.json(
        { error: "Invalid request", issues: error.issues.map((issue) => issue.message) },
        { status: 400 },
      );
    }
    console.error("Postvera action failed", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "Could not complete action" }, { status: 500 });
  }
}
