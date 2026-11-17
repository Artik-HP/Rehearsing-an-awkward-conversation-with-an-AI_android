import { describe, expect, it } from "vitest";
import { personalRecommendations } from "../../src/domain/recommendations";
import { scenarios } from "../../src/domain/catalog";
import type { Attempt } from "../../src/lib/storage";

const attempt = (id: string, date: string, lines: string[]): Attempt =>
  ({
    id,
    date,
    scenario: scenarios[0],
    messages: lines.flatMap((content) => [
      { role: "assistant" as const, content: "…" },
      { role: "user" as const, content },
    ]),
    difficulty: "medium",
    mode: "offline",
  }) as unknown as Attempt;

describe("4.0 §15: персональные рекомендации", () => {
  it("одна попытка — не основание для вывода", () => {
    expect(personalRecommendations([attempt("a", "2026-11-01", ["Ты всегда опаздываешь!"])])).toEqual([]);
  });
  it("повторяющаяся привычка даёт объяснимую рекомендацию", () => {
    const list = personalRecommendations([
      attempt("a", "2026-11-01", ["Ты всегда опаздываешь!"]),
      attempt("b", "2026-11-03", ["Ты никогда меня не слушаешь."]),
      attempt("c", "2026-11-05", ["Мне важно договориться о субботе."]),
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ focus: "Спокойствие в конфликте", seen: 2, of: 3 });
    expect(list[0].example).toMatch(/всегда|никогда/);
  });
  it("оспоренное наблюдение не поднимает рекомендацию до порога", () => {
    const first = attempt("a", "2026-11-01", ["Ты всегда опаздываешь!"]);
    const second = attempt("b", "2026-11-03", ["Ты никогда меня не слушаешь."]);
    expect(personalRecommendations([{ ...first, disputedHabits: ["generalizing"] }, second])).toEqual([]);
  });
});
