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
  return request.method === "GET" ? authHandler.GET(request) : authHandler.POST(request);
}

export const GET = handler;
export const POST = handler;
