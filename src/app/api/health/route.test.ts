import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/health", () => {
  it("returns safe service status without secrets", async () => {
    const response = GET();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({
      status: "ok",
      service: "postvera-web",
      renderMode: "server",
    });
    expect(JSON.stringify(body)).not.toMatch(/secret|token|password/i);
  });
});
