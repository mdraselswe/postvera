import { z } from "zod";
import { PostveraError } from "@/domain/postvera/permissions";
import {
  cancelAccountDeletion,
  executeAccountDeletion,
  getAccountDeletionStatus,
  requestAccountDeletion,
} from "@/features/postvera/server/account-deletion-service";
import { resolveActor } from "@/features/postvera/server/actor";
import { assertMutationRequest } from "@/features/postvera/server/request-guard";

const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("request"),
    emailConfirmation: z.string().min(3).max(320),
    password: z.string().min(1).max(256).optional(),
    executeNow: z.boolean().optional(),
  }),
  z.object({ action: z.literal("cancel") }),
  // Platform-admin early execution of a pending request (support path).
  z.object({ action: z.literal("execute"), requestId: z.string().min(1).max(128) }),
]);

function fail(error: unknown) {
  if (error instanceof PostveraError) {
    return Response.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (error instanceof z.ZodError) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  console.error("Account deletion failed", error instanceof Error ? error.message : "unknown");
  return Response.json({ error: "Could not complete account deletion request" }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const actor = await resolveActor(request);
    return Response.json(await getAccountDeletionStatus(actor), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    assertMutationRequest(request, "account-deletion", 20);
    const actor = await resolveActor(request);
    const body = bodySchema.parse(await request.json());
    if (body.action === "request") {
      return Response.json(await requestAccountDeletion(actor, body), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (body.action === "cancel") {
      return Response.json(await cancelAccountDeletion(actor), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (actor.role !== "platform_admin" || actor.demo) {
      throw new PostveraError("forbidden", "Platform admin required", 403);
    }
    const outcome = await executeAccountDeletion(body.requestId);
    return Response.json(
      { executed: outcome.status === "completed", status: outcome.status, counts: outcome.counts },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
