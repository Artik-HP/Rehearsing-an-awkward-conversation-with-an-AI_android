import { describe, expect, it } from "vitest";
import { reverseRoles } from "../../shared/role-reversal";
import { aiRequestSchema } from "../../shared/types";
import { scenarios } from "../../src/domain/catalog";

describe("4.0 §11: поменяться ролями", () => {
  const scenario = scenarios.find((s) => s.id === "partner-v3-cancelled-weekend")!;
  const r = reverseRoles(scenario);
  it("ИИ получает цель пользователя, пользователь — цель собеседника", () => {
    expect(r.counterpartGoal).toBe(scenario.goal);
    expect(r.goal).toBe(scenario.counterpartGoal);
    expect(r.situation).toMatch(/ПОМЕНЯТЬСЯ РОЛЯМИ/);
    expect(r.situation).toMatch(new RegExp(scenario.role));
  });
  it("первая реплика ИИ — ясная стартовая фраза пользователя", () => {
    expect(r.firstLine).toBe(scenario.nodes.start.choices.find((c) => c.skill === "clear")!.text);
  });
  it("переставленные поля проходят схему запроса для всей библиотеки", () => {
    for (const s of scenarios) {
      const x = reverseRoles(s);
      const ok = aiRequestSchema.safeParse({
        mode: "dialogue",
        consent: true,
        sessionId: "6f1c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a",
        difficulty: "medium",
        style: "neutral",
        situation: x.situation,
        goal: x.goal,
        messages: [{ role: "assistant", content: x.firstLine }, { role: "user", content: "Ответ за собеседника." }],
        context: { role: x.role, counterpartGoal: x.counterpartGoal, hiddenInterests: [] },
      });
      expect(ok.success, s.id).toBe(true);
    }
  });
});
