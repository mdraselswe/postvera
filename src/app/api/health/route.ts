import { integrationStatus, serverEnv } from "@/config/env";
import { site } from "@/config";

/**
 * Safe liveness endpoint for local checks and future uptime monitoring.
 * It returns no secrets, client data or provider credentials.
 */
export function GET() {
  const env = serverEnv();
  return Response.json(
    {
      status: "ok",
      service: "postvera-web",
      version: env.APP_VERSION ?? "0.1.0",
      environment: env.APP_ENV,
      renderMode: site.render,
      time: new Date().toISOString(),
      integrations: integrationStatus(env),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
