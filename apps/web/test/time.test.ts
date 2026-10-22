import { describe, expect, it } from "vitest";
import { sizeLabel, timeAgo } from "../src/shared/time.ts";

const NOW = Date.UTC(2026, 9, 22, 12, 0, 0);

describe("timeAgo", () => {
  it.each([
    [NOW - 10_000, "just now"],
    [NOW - 5 * 60_000, "5 min ago"],
    [NOW - 3 * 3_600_000, "3 h ago"],
    [NOW - 2 * 86_400_000, "2 d ago"],
  ])("%s → %s", (timestamp, expected) => {
    expect(timeAgo(timestamp, NOW)).toBe(expected);
  });

  it("shows a date after a week", () => {
    expect(timeAgo(NOW - 30 * 86_400_000, NOW)).toMatch(/Sep|22/);
  });
});

describe("sizeLabel", () => {
  it("uses bytes, then kilobytes", () => {
    expect(sizeLabel(406)).toBe("406 B");
    expect(sizeLabel(2048)).toBe("2.0 KB");
  });
});
