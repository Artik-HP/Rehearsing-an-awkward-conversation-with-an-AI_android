import { describe, expect, it } from "vitest";
import { branchAt, eventsFromMessages, verifyLog } from "../../shared/event-log";
import { speechVariety } from "../../shared/speech-variety";
import { addMemory } from "../../shared/long-memory";
import type { Message } from "../../shared/types";

describe("7.0 §6: журнал событий", () => {
  const records = addMemory([], ["Собеседница отказалась от свидания в субботу"], 1);
  const messages: Message[] = [
    { role: "assistant", content: "Привет" },
    { role: "user", content: "Пойдём в субботу в кино?" },
    { role: "assistant", content: "Нет, в субботу не могу.", memorySnapshot: { facts: [], twistCount: 0, records } },
    { role: "user", content: "Понял." },
  ];
  const log = eventsFromMessages(messages, "c1");
  it("нумерация непрерывна, память ссылается на исходную реплику", () => {
    expect(verifyLog(log)).toEqual([]);
    const mem = log.find((e) => e.type === "memory_update")!;
    expect(mem.sourceEventIds).toEqual(["c1:2"]);
    expect(log.filter((e) => e.type === "message")).toHaveLength(4);
  });
  it("правка реплики создаёт ветку и не меняет исходный журнал", () => {
    const before = JSON.stringify(log);
    const branch = branchAt(log, 2, "Пойдём в воскресенье?", "c1-b");
    expect(branch.at(-1)?.content).toBe("Пойдём в воскресенье?");
    expect(branch.every((e) => e.conversationId === "c1-b")).toBe(true);
    expect(JSON.stringify(log)).toBe(before);
  });
  it("проверка находит разрыв и битую ссылку", () => {
    const broken = [log[0], { ...log[1], sequence: 5 }, { ...log[2], sourceEventIds: ["нет"] }];
    expect(verifyLog(broken).length).toBeGreaterThanOrEqual(2);
  });
  it("при ветвлении после записи памяти переносит её ссылки в общий префикс", () => {
    const branch = branchAt(log, 5, "Понял, вернёмся к этому позже.", "c1-b");
    expect(verifyLog(branch)).toEqual([]);
    expect(branch.find((event) => event.type === "memory_update")?.sourceEventIds).toEqual(["c1-b:2"]);
  });
});

describe("7.0 §18: разнообразие речи", () => {
  it("находит шаблонные начала, вопрос в каждой реплике и шаблонные фразы", () => {
    const r = speechVariety(Array.from({ length: 10 }, (_, i) => `Я понимаю твои чувства. Как ты думаешь, вариант ${i}?`));
    expect(r.topStartShare).toBe(1);
    expect(r.questionShare).toBe(1);
    expect(r.boilerplate).toBe(10);
    expect(r.repeatedSentences).toBeGreaterThan(0);
  });
  it("разнообразная речь не даёт ложных тревог", () => {
    const r = speechVariety(["Хм, ну не знаю.", "Слушай, а ты куда хотел пойти?", "Мне кажется, рано об этом.", "Ладно, давай в субботу."]);
    expect(r.topStartShare).toBeLessThan(0.5);
    expect(r.boilerplate).toBe(0);
  });
});
it("выделяет латиницу и повтор плана, различая новую дату и названия", () => {
  const report = speechVariety([
    "Хорошая idea, напишу вечером в Telegram.",
    "Напишу вечером, договорились.",
    "Я напишу вечером.",
    "Завтра напишу утром, если будет сеть.",
  ]);
  expect(report.latinSlips).toEqual([1]);
  expect(report.repeatedPlans).toEqual([]);
  expect(speechVariety(["Я напишу вечером.", "Напишу вечером!", "Вечером я напишу."]).repeatedPlans).toEqual([3]);
});
