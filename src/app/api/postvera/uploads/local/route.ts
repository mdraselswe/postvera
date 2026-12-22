import { MAX_MEDIA_BYTES } from "@/domain/postvera/media";
import { readLocalObject, verifyLocalUpload, writeLocalObject } from "@/infrastructure/storage/storage";

function params(request: Request) {
  const url = new URL(request.url);
  return {
    key: url.searchParams.get("key") ?? "",
    expires: Number(url.searchParams.get("expires") ?? 0),
    size: Number(url.searchParams.get("size") ?? 0),
    type: url.searchParams.get("type") ?? "",
    purpose: url.searchParams.get("purpose") === "download" ? ("download" as const) : ("upload" as const),
    signature: url.searchParams.get("signature") ?? "",
  };
}

export async function PUT(request: Request) {
  const { key, expires, size, type, signature } = params(request);
  if (
    !key ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size > MAX_MEDIA_BYTES ||
    !verifyLocalUpload(key, expires, signature, "upload", size, type)
  ) {
    return Response.json({ error: "Invalid or expired upload URL" }, { status: 403 });
  }
  const declared = Number(request.headers.get("content-length") ?? size);
  if (declared !== size) {
    return Response.json({ error: "Upload size does not match signed size" }, { status: 400 });
  }
  const body = await request.arrayBuffer();
  if (body.byteLength !== size) {
    return Response.json({ error: "Upload size does not match signed size" }, { status: 400 });
  }
  await writeLocalObject(key, body);
  return Response.json({ ok: true });
}

export async function GET(request: Request) {
  const { key, expires, purpose, signature } = params(request);
  if (!key || purpose !== "download" || !verifyLocalUpload(key, expires, signature, "download")) {
    return Response.json({ error: "Invalid or expired media URL" }, { status: 403 });
  }
  try {
    const body = await readLocalObject(key);
    return new Response(new Uint8Array(body), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return Response.json({ error: "Media not found" }, { status: 404 });
  }
}
