import { readLocalObject, verifyLocalUpload, writeLocalObject } from "@/infrastructure/storage/storage";

function params(request: Request) {
  const url = new URL(request.url);
  return {
    key: url.searchParams.get("key") ?? "",
    expires: Number(url.searchParams.get("expires") ?? 0),
    signature: url.searchParams.get("signature") ?? "",
  };
}

export async function PUT(request: Request) {
  const { key, expires, signature } = params(request);
  if (!key || !verifyLocalUpload(key, expires, signature)) {
    return Response.json({ error: "Invalid or expired upload URL" }, { status: 403 });
  }
  await writeLocalObject(key, await request.arrayBuffer());
  return Response.json({ ok: true });
}

export async function GET(request: Request) {
  const { key, expires, signature } = params(request);
  if (!key || !verifyLocalUpload(key, expires, signature)) {
    return Response.json({ error: "Invalid or expired media URL" }, { status: 403 });
  }
  try {
    const body = await readLocalObject(key);
    return new Response(new Uint8Array(body), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return Response.json({ error: "Media not found" }, { status: 404 });
  }
}
