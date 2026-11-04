import { expect, it } from "vitest";
import { evaluateOutput } from "../../shared/ai-schemas";
import { groundEvaluation } from "../../shared/evaluation-evidence";
it("removes invented quotes and statements from the counterpart attributed to the user", () => {
  const data = evaluateOutput.parse({
    userWanted: "Уточнить",
    achieved: "Попробовали",
    facts: [],
    interpretations: [],
    misunderstandings: [],
    helped: [{ quote: "Хочу обсудить время", note: "Просьба" }],
    escalated: [{ quote: "Ты всегда мне врёшь", note: "Выдумано" }],
    harsh: [{ quote: "Мне некогда", note: "На самом деле это собеседник" }],
    improvedPhrases: ["Уточним время."],
    alternatives: [{ instead: "Не произносил", better: "Пример" }],
  });
  const result = groundEvaluation(data, [
    { role: "user", content: "Хочу  обсудить время встречи." },
    { role: "assistant", content: "Мне некогда" },
  ]);
  expect(result.helped).toHaveLength(1);
  expect(result.escalated).toHaveLength(0);
  expect(result.harsh).toHaveLength(0);
  expect(result.alternatives).toHaveLength(0);
  expect(result.limits).toContain("3 неподтверждённых");
});
