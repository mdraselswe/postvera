import { ZodError } from "zod";
import { PostveraError } from "@/domain/postvera/permissions";
import { resolveActor } from "@/features/postvera/server/actor";
import { getStateForActor } from "@/features/postvera/server/actions";

export async function GET(request: Request) {
  try {
    const actor = await resolveActor(request);
    return Response.json(await getStateForActor(actor), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("bail out of prerendering")) throw error;
    if (error instanceof PostveraError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof ZodError) {
      return Response.json({ error: "Invalid request" }, { status: 400 });
    }
    console.error("Postvera state failed", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "Could not load Postvera state" }, { status: 500 });
  }
}
