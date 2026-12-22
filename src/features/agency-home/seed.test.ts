import { describe, expect, it } from "vitest";
import { agencySeed, packagePercent } from "./seed";

describe("agency foundation seed", () => {
  it("keeps Direct as the default approval mode for most sample clients", () => {
    expect(agencySeed.clients.filter((client) => client.approvalMode === "direct")).toHaveLength(3);
  });

  it("calculates package usage from master contents", () => {
    const client = agencySeed.clients[0];
    expect(client).toBeDefined();
    if (client) expect(packagePercent(client)).toBe(75);
  });
});
