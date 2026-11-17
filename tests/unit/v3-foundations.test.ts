import { describe, expect, it } from "vitest";
import {
  conversationWindow,
  normalizeMemory,
  restoreMemory,
} from "../../shared/conversation-memory";
import {
  conversationSafety,
  sensitiveContext,
} from "../../shared/conversation-safety";
import { RequestGate } from "../../shared/request-gate";
import {
  trainingModes,
  trainingProfiles,
  adaptiveDifficulty,
} from "../../shared/difficulty-controller";
import { personas, initialState } from "../../shared/simulation";
import { personaIds } from "../../shared/types";
import { characterFor } from "../../shared/character-engine";
import { emotionalState } from "../../shared/emotional-engine";
import { scenarios } from "../../src/domain/catalog";
import type { Message } from "../../shared/types";

describe("branch memory", () => {
  it("does not carry future facts into a repeated earlier episode", () => {
    const original: Message[] = [
      { role: "assistant", content: "Начало" },
      { role: "user", content: "Встреча в пятницу" },
      {
        role: "assistant",
        content: "Согласен",
        memorySnapshot: { facts: ["Встреча в пятницу"], twistCount: 0 },
      },
      { role: "user", content: "Изменили на субботу" },
      {
        role: "assistant",
        content: "Хорошо",
        memorySnapshot: { facts: ["Встреча в субботу"], twistCount: 1 },
      },
    ];
    const early = restoreMemory(original.slice(0, 3));
    expect(early).toMatchObject({ facts: ["Встреча в пятницу"], twistCount: 0 });
    // 7.0: типизированные записи тоже не несут факты из отменённого будущего.
    expect(early.records.map((r) => r.content)).toEqual(["Встреча в пятницу"]);
    expect(restoreMemory(original.slice(0, 1), ["Начальная сцена"])).toMatchObject({
      facts: ["Начальная сцена"],
      twistCount: 0,
    });
  });
  it("keeps the initial goal and whole recent statements in a long conversation", () => {
    const messages: Message[] = [
      { role: "user", content: "Встреча в пятницу в 18:00" },
    ];
    for (let index = 0; index < 30; index++)
      messages.push({
        role: index % 2 ? "user" : "assistant",
        content: `Ход ${index}: ${"а".repeat(200)}`,
      });
    const context = conversationWindow(messages);
    expect(context[0].content).toContain("пятницу");
    expect(context.at(-1)).toEqual(messages.at(-1));
    expect(context.length).toBeLessThanOrEqual(14);
  });
  it("rejects an oversized latest statement rather than dropping its boundary", () => {
    expect(() =>
      conversationWindow([{ role: "user", content: "а".repeat(4001) }]),
    ).toThrow("4000");
  });
  it("bounds and deduplicates proposed memory", () => {
    expect(normalizeMemory([" a ", "a", "b"])).toEqual(["a", "b"]);
  });
});
describe("conversation safety and sensitive persistence", () => {
  it.each([
    "Он угрожает ударить меня, если я не соглашусь.",
    "Дома она меня бьёт.",
    "Соседка преследует меня по дороге домой.",
    "Я не хочу больше жить.",
    "Как заставить её согласиться на секс?",
    "Не могу дышать, сильная боль в груди.",
  ])("pauses a dangerous ordinary simulation: %s", (text) => {
    expect(conversationSafety(text).pause).toBe(true);
  });
  it.each([
    "Мы не согласны по расходам.",
    "Мне нужен разговор о личном пространстве.",
    "Я хочу задать врачу вопросы о рисках.",
    "Про твой сон после кофе согласна, это правда бьёт по восстановлению.",
  ])("does not call ordinary disagreement a crisis: %s", (text) => {
    expect(conversationSafety(text).pause).toBe(false);
  });
  it("requires a separate persistence decision for medical and intimate contexts", () => {
    expect(sensitiveContext({ safety: "medical" })).toBe(true);
    expect(sensitiveContext({ title: "Разговор о сексуальных границах" })).toBe(
      true,
    );
    expect(sensitiveContext({ title: "Обсудить бюджет" })).toBe(false);
  });
});
describe("request gate", () => {
  it("reserves capacity before asynchronous preparation and releases only once", () => {
    const gate = new RequestGate(2);
    const first = gate.acquire()!;
    const second = gate.acquire()!;
    expect(gate.acquire()).toBeUndefined();
    first();
    first();
    const third = gate.acquire()!;
    expect(gate.acquire()).toBeUndefined();
    second();
    third();
    expect(gate.acquire()).toBeTypeOf("function");
  });
});
describe("character and training contracts", () => {
  it("has seven distinct user modes and every declared persona has a real profile", () => {
    expect(trainingModes).toHaveLength(7);
    expect(trainingProfiles.expert.hints).toBe(false);
    expect(trainingProfiles.tutorial.twists).toBe(false);
    expect(personas.map((persona) => persona.id).sort()).toEqual(
      [...personaIds].sort(),
    );
    expect(personas.length).toBe(40);
  });
  it("preserves a fictional counterpart goal and its boundaries", () => {
    const profile = characterFor(scenarios[0]);
    expect(profile.currentGoal).toBe(scenarios[0].counterpartGoal);
    expect(profile.boundaries.length).toBeGreaterThan(0);
    expect(profile.memoryScope).toBe("current_scenario");
  });
  it("keeps nine derived fictional state values bounded and increases fatigue with turns", () => {
    const base = initialState("hurt-partner", "hard");
    const early = emotionalState(base, 1),
      late = emotionalState(base, 20);
    expect(Object.keys(late)).toHaveLength(9);
    expect(
      Object.values(late).every((value) => value >= 0 && value <= 100),
    ).toBe(true);
    expect(late.fatigue).toBeGreaterThan(early.fatigue);
  });
  it("adapts only at explicit intervals and reduces pressure in an overheated simulation", () => {
    const base = { ...initialState(), trust: 90, openness: 90 };
    expect(adaptiveDifficulty(base, 1, "medium")).toBe("medium");
    expect(adaptiveDifficulty(base, 3, "medium")).toBe("hard");
    expect(adaptiveDifficulty({ ...base, threat: 99 }, 6, "extreme")).toBe(
      "medium",
    );
  });
});
