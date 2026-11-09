import { describe, expect, it } from "vitest";
import { expiredIds } from "../../src/lib/storage";
import { defaults } from "../../src/lib/preferences";

describe("4.0 §7: срок хранения", () => {
  const now = Date.parse("2026-11-09T12:00:00Z");
  const items = [
    { id: "old", date: "2026-08-01T10:00:00Z" },
    { id: "month", date: "2026-10-20T10:00:00Z" },
    { id: "fresh", date: "2026-11-08T10:00:00Z" },
  ];
  it("по умолчанию — бессрочно, ничего не удаляется", () => {
    expect(defaults.retentionDays).toBe(0);
    expect(expiredIds(items, 0, now)).toEqual([]);
  });
  it("удаляет только то, что старше срока", () => {
    expect(expiredIds(items, 30, now)).toEqual(["old"]);
    expect(expiredIds(items, 7, now)).toEqual(["old", "month"]);
    expect(expiredIds(items, 365, now)).toEqual([]);
  });
});
