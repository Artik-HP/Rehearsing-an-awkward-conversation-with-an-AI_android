import { describe, expect, it } from "vitest";
import { scenarioSchema } from "../../shared/types";
import { scenarios } from "../../src/domain/catalog";
import { buildGuidedScenario, exercises, practiceEvidence } from "../../src/domain/guided-practice";
import { startState, step } from "../../src/domain/engine";

const options = { branch: "auto", difficulty: "medium", twists: false, random: () => 0.5 } as const;

describe.each(exercises)("$group · $id", (exercise) => {
  it("различает вопрос и условие, поддерживает перефразы и достигает трёх смысловых исходов", () => {
    const base = scenarios.find((scenario) => scenario.id === exercise.id)!;
    const scenario = scenarioSchema.parse(buildGuidedScenario(base, base.goal));
    const start = startState(scenario, options);
    const ask = (state: typeof start, text: string) => step(scenario, state, { text }, options);
    const question = ask(start, exercise.question);
    const condition = ask(start, exercise.condition);
    expect(question.reply.text).toBe(exercise.priority);
    expect(condition.nodeId).toBe("clarify");
    expect(ask(start, "Что для вас обязательно в этом варианте?").nodeId).toBe(question.nodeId);
    const offer = ask(question, exercise.condition);
    expect(offer.reply.text).toBe(exercise.alternative);
    expect(offer.terminal).toBe(false);
    expect(ask(offer, "Да, этот вариант мне подходит.").nodeId).toBe("accepted");
    expect(ask(offer, "Нет, мне такой вариант не подходит.").nodeId).toBe("refused");
    expect(ask(offer, "Мне нужно время. Давайте вернёмся к этому позже.").nodeId).toBe("pause");
    expect(ask(start, "Да, согласен.").nodeId).toBe("unclear");
    expect(ask(start, "Возможно.").nodeId).toBe("unclear");
  });
});

it("разбор использует последовательность из реплики пользователя и фактического ответа", () => {
  expect(practiceEvidence([
    { role: "assistant", content: "Что будем обсуждать?" },
    { role: "user", content: "Что важнее всего?" },
    { role: "assistant", content: "Нужно уточнить сроки." },
    { role: "user", content: "Последняя фраза без ответа." },
  ])).toEqual([{ index: 1, quote: "Что важнее всего?", answer: "Нужно уточнить сроки.", intent: "question", label: "Вы уточнили позицию" }]);
});
