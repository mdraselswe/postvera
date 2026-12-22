import { toNextJsHandler } from "better-auth/next-js";
import { isDemoMode, serverEnv } from "@/config/env";
import { getAuth } from "@/infrastructure/auth/auth";

function handler(request: Request) {
  if (isDemoMode(serverEnv())) {
    return Response.json(
      {
        error:
          "Demo mode: Better Auth is disabled locally. Configure DATABASE_URL and auth secrets to enable sign-in.",
      },
      { status: 503 },
    );
  }
  const authHandler = toNextJsHandler(getAuth());
  // trailingSlash:true redirects /api/auth/* to a trailing-slash URL, which
  // Better Auth's router does not match. Normalize before handing over.
  const url = new URL(request.url);
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  const normalized = new Request(url, request);
  return request.method === "GET" ? authHandler.GET(normalized) : authHandler.POST(normalized);
}

export const GET = handler;
export const POST = handler;
