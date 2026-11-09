import { describe, expect, it } from "vitest";
import { allowTwist, chooseReaction, emotionalInertia, initialState, scaleChange, tuningBias } from "../../shared/simulation";
import type { Tuning } from "../../shared/simulation";

const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const tuning = (objections: Tuning["objections"]): Tuning => ({ objections, emotionality: "normal", twists: "normal" });

describe("3.0 §9: тонкая настройка", () => {
  it("настойчивые возражения заметно чаще выбирают давление, мягкие — спокойную реакцию", () => {
    const candidates = [
      { id: "calm", kind: "calm" as const },
      { id: "pressure", kind: "pressure" as const },
    ];
    const count = (t: Tuning) => {
      const random = rng(7);
      let n = 0;
      for (let i = 0; i < 400; i++)
        if (chooseReaction(candidates, { state: initialState(), difficulty: "medium", visits: {}, turn: 2, maxTurns: 12, twistsEnabled: false, random, tuning: t }) === "pressure") n++;
      return n;
    };
    const low = count(tuning("low"));
    const high = count(tuning("high"));
    expect(high).toBeGreaterThan(low + 60);
    expect(tuningBias("pressure", tuning("normal"))).toBe(0);
  });
  it("эмоциональность масштабирует изменение состояния и не выходит за 0–100", () => {
    const before = initialState();
    const after = { ...before, trust: before.trust - 20, irritation: Math.min(100, before.irritation + 30) };
    const low = scaleChange(before, after, "low");
    const high = scaleChange(before, after, "high");
    expect(before.trust - low.trust).toBeLessThan(before.trust - after.trust);
    expect(before.trust - high.trust).toBeGreaterThan(before.trust - after.trust);
    expect(high.irritation).toBeLessThanOrEqual(100);
    expect(scaleChange(before, after, "normal")).toEqual(after);
  });
  it("частота поворотов меняет вероятность, но не обходит базовые запреты", () => {
    const run = (frequency: "low" | "high") => {
      const random = rng(11);
      let n = 0;
      for (let i = 0; i < 500; i++) if (allowTwist({ level: 4, turn: 3, used: 0, lastWasTwist: false, state: initialState(), random, frequency })) n++;
      return n;
    };
    expect(run("high")).toBeGreaterThan(run("low") * 2);
    expect(allowTwist({ level: 2, turn: 3, used: 0, lastWasTwist: false, state: initialState(), random: () => 0, frequency: "high" })).toBe(false);
  });
});

describe("4.0 §6: эмоциональная инерция", () => {
  const before = { ...initialState(), irritation: 80 };
  const after = { ...before, irritation: 50 };
  it("сильно раздражённый собеседник иногда успокаивается лишь частично", () => {
    expect(emotionalInertia(before, after, "empathy", "hard", () => 0).irritation).toBe(70);
    expect(emotionalInertia(before, after, "empathy", "hard", () => 0.99)).toEqual(after);
  });
  it("не действует, если раздражение невысокое или реплика не успокаивающая", () => {
    const calm = { ...initialState(), irritation: 30 };
    expect(emotionalInertia(calm, { ...calm, irritation: 10 }, "empathy", "hard", () => 0).irritation).toBe(10);
    expect(emotionalInertia(before, after, "harsh", "hard", () => 0)).toEqual(after);
  });
  it("на высоких уровнях инерция срабатывает чаще", () => {
    const rate = (d: "easy" | "extreme") => {
      let n = 0;
      for (let i = 0; i < 1000; i++) if (emotionalInertia(before, after, "empathy", d, () => (i + 0.5) / 1000).irritation !== 50) n++;
      return n;
    };
    expect(rate("extreme")).toBeGreaterThan(rate("easy"));
  });
});
