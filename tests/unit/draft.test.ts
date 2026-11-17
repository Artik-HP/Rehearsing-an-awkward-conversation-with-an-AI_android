import { expect, it } from "vitest";
import { decodeDraft, packDraft } from "../../src/lib/draft";
import type { Draft } from "../../src/lib/draft";
import { makeCustomScenario } from "../../src/domain/engine";
import type { MemoryRecord } from "../../shared/long-memory";

const base = (): Draft => ({
  id: "test-history", scenario: makeCustomScenario("Знакомство", "Два вымышленных участника договариваются о прогулке.", "Выбрать маршрут", "Новая знакомая"),
  messages: [], difficulty: "medium", mode: "ai", date: "2026-11-10T20:00:00Z",
});

it("восстанавливает 300 ходов с версиями записей и сокращает повторяющиеся снимки", () => {
  const draft = base();
  const records: MemoryRecord[] = Array.from({ length: 100 }, (_, turn) => ({
    id: `record-${turn}`, kind: "fact", owner: "user", status: "active", turn,
    content: `Синтетическая реплика о маршруте ${turn}. `.repeat(4).trim(),
  }));
  for (let turn = 1; turn <= 300; turn++) {
    const snapshot = records.slice(0, turn).map((record) => ({ ...record }));
    if (turn === 150) snapshot[0].status = "disputed";
    draft.messages.push({ role: "user", content: `Вопрос ${turn}.` }, {
      role: "assistant", content: `Ответ ${turn}.`,
      memorySnapshot: { facts: snapshot.slice(-60).map((record) => record.content), twistCount: 0, records: snapshot },
    });
  }
  draft.branches = [{ id: "discarded", label: "Вариант 1", fromIndex: 101, messages: draft.messages.slice(0, 280), date: draft.date }];
  const serialized = JSON.stringify(packDraft(draft));
  expect(serialized.length).toBeLessThan(500_000);
  expect(serialized.length).toBeLessThan(JSON.stringify(draft).length / 10);
  expect(decodeDraft(JSON.parse(serialized))).toEqual(draft);
});

it("из старого незавершённого запроса восстанавливает ввод отдельно от истории", () => {
  const draft = base();
  const previous = { role: "assistant" as const, content: "Привет." };
  draft.messages = [previous, { role: "user", content: "Обсудим время?" }];
  expect(decodeDraft(draft)).toMatchObject({ messages: [previous], input: "Обсудим время?" });
});
