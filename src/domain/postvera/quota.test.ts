import { describe, expect, it } from "vitest";
import { quotaSummary } from "./quota";

describe("quota ledger", () => {
  it("master content counts once; consume does not double count", () => {
    const period = { id: "p1", workspaceId: "w1", label: "Dec", startsAt: "", endsAt: "", quotaTotal: 12 };
    const ledger = [
      {
        id: "1",
        workspaceId: "w1",
        packagePeriodId: "p1",
        contentId: "c1",
        type: "reserve" as const,
        amount: 1,
        note: "",
        createdBy: "u",
        createdAt: "",
      },
      {
        id: "2",
        workspaceId: "w1",
        packagePeriodId: "p1",
        contentId: "c1",
        type: "consume" as const,
        amount: 1,
        note: "",
        createdBy: "u",
        createdAt: "",
      },
    ];
    expect(quotaSummary(period, ledger)).toMatchObject({ used: 1, remaining: 11, overQuota: false });
  });
});
