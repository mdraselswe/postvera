import { z } from "zod";
import { PostveraError } from "@/domain/postvera/permissions";
import { resolveActor } from "@/features/postvera/server/actor";
import { createMediaRecord } from "@/features/postvera/server/content-service";
import {
  isStateConflict,
  loadStateWithRevision,
  persistState,
  scopedState,
} from "@/features/postvera/server/service";
import { presignUpload } from "@/infrastructure/storage/storage";
import { assertMutationRequest } from "@/features/postvera/server/request-guard";

const schema = z.object({
  workspaceId: z.string().min(1),
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  source: z.enum(["client_raw", "agency_final", "imported"]),
  note: z.string().max(1000).optional(),
  linkedFromId: z.string().nullable().optional(),
  checksum: z.string().max(128).nullable().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  durationSeconds: z.number().int().nonnegative().nullable().optional(),
});

export async function POST(request: Request) {
  try {
    assertMutationRequest(request, "postvera-upload", 60);
    const actor = await resolveActor(request);
    const input = schema.parse(await request.json());
    // Append-only media record: on a concurrent write, reload and recreate
    // (fresh id/storage key + presign) instead of failing the upload or
    // overwriting the concurrent change.
    let lastError: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { state, revision } = await loadStateWithRevision(actor);
      const media = createMediaRecord(state, actor, input);
      const upload = await presignUpload({
        storageKey: media.storageKey,
        mimeType: media.mimeType,
        sizeBytes: media.sizeBytes,
      });
      try {
        const newRevision = await persistState(actor, state, revision);
        return Response.json(
          { media, upload, state: scopedState(state, actor), actor, revision: newRevision },
          { headers: { "Cache-Control": "no-store" } },
        );
      } catch (error) {
        if (!isStateConflict(error)) throw error;
        lastError = error;
      }
    }
    throw lastError;
  } catch (error) {
    if (error instanceof Error && error.message.includes("bail out of prerendering")) throw error;
    if (error instanceof PostveraError)
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    return Response.json({ error: "Could not start upload" }, { status: 400 });
  }
}
