import { describe, expect, it } from "vitest";
import { generateSlotDates, isMissed, zonedTimeToUtc } from "./scheduling";

describe("scheduling timezone", () => {
  it("Asia/Dhaka 19:00 converts to 13:00 UTC", () => {
    expect(zonedTimeToUtc("2026-12-22", "19:00", "Asia/Dhaka").toISOString()).toBe(
      "2026-12-22T13:00:00.000Z",
    );
  });

  it("Australia/Sydney DST is respected", () => {
    // December is AEDT (UTC+11).
    expect(zonedTimeToUtc("2026-12-22", "19:00", "Australia/Sydney").toISOString()).toBe(
      "2026-12-22T08:00:00.000Z",
    );
  });

  it("generates future posting slots and detects missed", () => {
    const dates = generateSlotDates({
      slots: [
        {
          id: "s1",
          workspaceId: "w1",
          weekday: 2,
          localTime: "19:00",
          platforms: ["facebook"],
          label: "Tue",
        },
      ],
      timezone: "Asia/Dhaka",
      days: 7,
      from: new Date("2026-12-22T00:00:00.000Z"),
      count: 1,
    });
    expect(dates[0]?.toISOString()).toBe("2026-12-22T13:00:00.000Z");
    expect(isMissed("2026-12-22T00:00:00.000Z", new Date("2026-12-22T01:00:00.000Z"))).toBe(true);
  });
});
