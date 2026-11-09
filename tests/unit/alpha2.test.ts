import { expect, it } from "vitest";
import {
  preparationOpening,
  preparationPlan,
  emptyPreparation,
  preparationSteps,
} from "../../src/domain/preparation";
import { perspectiveOutput } from "../../shared/ai-schemas";
import { groundPerspective } from "../../shared/perspective-evidence";
import { createGateway } from "../../shared/gateway";
import { makeCustomScenario } from "../../src/domain/engine";
it("uses professional address and does not invent previous cancellations in a personal scenario", () => {
  const scenario = makeCustomScenario(
    "Приём",
    "Хочу обсудить вопросы на следующем приёме.",
    "Составить список вопросов",
    "Врач",
  );
  expect(scenario.nodes.start.text).toContain("Вы хотели");
  expect(scenario.nodes.memory.text).not.toContain("в прошлый раз");
  expect(scenario.nodes.pressure.text).toContain("Объясните");
});
it("keeps the user boundary and pause distinct from a generated opening", () => {
  const draft = {
    ...emptyPreparation,
    situation: "Два переноса встречи",
    role: "Партнёр",
    fact: "встречу дважды перенесли.",
    goal: "выбрать один вечер",
    boundary: "Не обещать каждый вечер",
    question: "Что тебе удобно?",
  };
  expect(preparationOpening(draft)).toContain("выбрать один вечер.");
  expect(preparationOpening(draft)).not.toContain("Не обещать каждый вечер");
  expect(preparationPlan(draft)).toContain(
    "Моя граница: Не обещать каждый вечер",
  );
  expect(preparationSteps[2]).toHaveLength(3);
  expect(preparationSteps[10].length).toBeGreaterThan(
    preparationSteps[5].length,
  );
});
it("removes invented evidence and quotes assigned to the wrong speaker", () => {
  const data = perspectiveOutput.parse({
    summary: "Гипотезы",
    limits: "Это симуляция.",
    hypotheses: [
      {
        interpretation: "Возможно, усталость.",
        quote: "Мне нужна пауза",
        speaker: "assistant",
        question: "Когда вернёмся?",
      },
      {
        interpretation: "Возможно, сомнение.",
        quote: "Мне нужна пауза",
        speaker: "user",
        question: "Что смущает?",
      },
      {
        interpretation: "Возможно, страх.",
        quote: "Ты всегда неправ",
        speaker: "assistant",
        question: "Чего опасаешься?",
      },
    ],
  });
  const result = groundPerspective(data, [
    { role: "assistant", content: "Мне нужна пауза сейчас." },
    { role: "user", content: "Хорошо, обсудим время." },
  ]);
  expect(result.hypotheses).toHaveLength(1);
  expect(result.limits).toContain("2 неподтверждённых");
});
it("runs perspective through the same gateway and removes a quote from its service instruction", async () => {
  const payload = {
    summary: "Возможный взгляд",
    limits: "Не чтение мыслей.",
    hypotheses: [
      {
        interpretation: "Возможно, устал.",
        quote: "Мне нужна пауза",
        speaker: "assistant",
        question: "Обсудим завтра?",
      },
    ],
  };
  const gateway = createGateway({
    fetcher: async (url) =>
      String(url).endsWith("/models")
        ? Response.json({
            data: [
              {
                id: "test/model",
                context_length: 100000,
                pricing: { prompt: "0.0000001", completion: "0.0000001" },
              },
            ],
          })
        : Response.json({
            choices: [
              {
                message: { content: JSON.stringify(payload) },
                finish_reason: "stop",
              },
            ],
            usage: { cost: 0.0001 },
          }),
  });
  const result = await gateway.complete(
    {
      mode: "perspective",
      consent: true,
      model: "test/model",
      difficulty: "medium",
      style: "neutral",
      situation: "Разговор о времени",
      goal: "Уточнить время",
      sessionId: crypto.randomUUID(),
      messages: [
        { role: "assistant", content: "Мне нужна пауза." },
        { role: "user", content: "Предложи гипотезы." },
      ],
    },
    "synthetic-key",
  );
  expect((result.data as any).hypotheses).toHaveLength(1);
  expect(result.text).toContain("Обсудим завтра?");
});
