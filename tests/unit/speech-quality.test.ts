import { describe, expect, it } from "vitest";
import { femaleSelfSlips } from "../../shared/speech-variety";
import { systemPrompt } from "../../shared/gateway";
import { aiRequestSchema } from "../../shared/types";

describe("8.0 · этап 1: род собеседницы (цитаты из приёмочных историй 7.0.1)", () => {
  it("ловит мужской род о себе", () => {
    expect(femaleSelfSlips([
      "Если найдёте салфетки, я буду очень благодарен, а если нет, рукав и так уже историческая ценность.", // A #12
      "Если график выпишут поздно, лучше сразу скажи, не дожидаясь, пока я сам начну гадать.", // B #55
      "Главное, чтобы я знал хотя бы, что вообще случилось.", // B, проба
    ])).toEqual([1, 2, 3]);
  });
  it("не трогает женский род и чужие формы", () => {
    expect(femaleSelfSlips([
      "Рада, что не выбросил.",
      "Я бы так не смогла, честно.",
      "Ты знал, что я буду рада?",
      "Я сама не обижусь.",
      "Ты же сам говорил, что устал.",
    ])).toEqual([]);
  });
});

describe("8.0 · этап 1: не приписывать пользователю несказанное (история D 7.0.1, реплика 49)", () => {
  it("правило есть в промпте диалога", () => {
    const req = aiRequestSchema.parse({ mode: "dialogue", consent: true, model: "anthropic/claude-haiku-5.5", difficulty: "medium", style: "neutral", situation: "Переписка после знакомства в приложении.", goal: "Узнать друг друга", sessionId: "22222222-2222-4222-8222-222222222222", messages: [{ role: "user", content: "Кстати, я записался на курсы испанского." }] });
    expect(systemPrompt(req)).toMatch(/Не приписывай пользователю слов, которых нет в репликах, memory, summary или quotes, — даже вопросом «ты же говорил, что…\?»/);
  });
});
