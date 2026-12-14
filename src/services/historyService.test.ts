import { describe, expect, it } from "vitest";

import { parseHistoryTimestamp } from "./historyService";

describe("parseHistoryTimestamp", () => {
  it("reads the backend's zone-less format as UTC, not local time", () => {
    const parsed = parseHistoryTimestamp("2025-01-02 03:04:05");
    expect(parsed?.toISOString()).toBe("2025-01-02T03:04:05.000Z");
  });

  it("keeps the date independent of the machine's time zone", () => {
    // Whatever the test host's zone is, the instant must not shift.
    const parsed = parseHistoryTimestamp("2025-06-01 23:30:00");
    expect(parsed?.getTime()).toBe(Date.parse("2025-06-01T23:30:00Z"));
  });

  it("accepts ISO strings that already carry a zone", () => {
    expect(parseHistoryTimestamp("2025-01-02T03:04:05Z")?.toISOString()).toBe(
      "2025-01-02T03:04:05.000Z",
    );
    expect(
      parseHistoryTimestamp("2025-01-02T04:04:05+01:00")?.toISOString(),
    ).toBe("2025-01-02T03:04:05.000Z");
  });

  it("returns null for missing or unparsable values", () => {
    expect(parseHistoryTimestamp("")).toBeNull();
    expect(parseHistoryTimestamp("not a date")).toBeNull();
  });
});
