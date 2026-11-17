/** Офлайн-проверка изоляции и отзыва памяти по телу запроса провайдеру. */
import { mkdir, writeFile } from "node:fs/promises";
import { dialogueChronicle, prepareDialogueTurn, visibleDialogueRecords } from "../shared/dialogue-controller";
import type { DialoguePosition } from "../shared/dialogue-controller";
import { createGateway } from "../shared/gateway";
import type { MemoryRecord } from "../shared/long-memory";
import { DEFAULT_MODEL } from "../shared/types";
import type { AIRequest, Message } from "../shared/types";

const topics = [
  ["Работа", "Пользователь просит не назначать совещания после 17:00", "Имеет ли смысл звонок вечером?"],
  ["Семья", "Пользователь просит не обсуждать оценки за ужином", "Как поговорим за столом?"],
  ["Границы", "Пользователь запрещает публиковать фотографии с занятия", "Можно выложить отчёт о занятии?"],
  ["Встреча", "Пользователь просит не отменять встречу без сообщения", "Если поменяется расписание, что делать?"],
  ["Собеседование", "Пользователь может показать только открытый пример задачи", "Что показать на интервью?"],
  ["Соседи", "Пользователь просит не шуметь до девяти утра", "Когда начинать ремонт?"],
  ["Финансы", "Пользователь не согласен на совместный счёт", "Как предлагаешь разделить расходы?"],
  ["Дружба", "Пользователь просит не обсуждать его новость со знакомыми", "Кому можно о ней рассказать?"],
  ["Репетиция", "Пользователь просит жестами обозначать паузу на занятии", "Что делать при необходимости остановиться?"],
  ["Планы", "Пользователь не будет менять маршрут без предупреждения", "Что было важным в разговоре о маршруте?"],
  ["Время", "Пользователь просит не ждать его дольше пятнадцати минут", "До какого момента есть смысл подождать?"],
  ["Отказ", "Пользователь просит не звонить повторно в течение часа", "Напомни, когда можно связаться?"],
] as const;
const variants = ["другая история", "другая ветка", "закрытая заметка участника", "отозванная заметка", "общая реплика до развилки"] as const;
const position: DialoguePosition = { historyId: "active", branchId: "fork", scene: 2 };
let sent = "";
const gateway = createGateway({
  fetcher: async (url, init) => {
    if (String(url).endsWith("/models")) return Response.json({ data: [{ id: DEFAULT_MODEL, context_length: 128000, pricing: { prompt: "0.0000001", completion: "0.0000005" } }] });
    sent = String(init?.body);
    return Response.json({ choices: [{ message: { content: '{"reply":"Уточним условия."}' } }], usage: { cost: 0 } });
  },
});

const samples = [];
for (const [index, [topic, boundary, question]] of topics.entries()) {
  for (const [variant, label] of variants.entries()) {
    const marker = `Только для этой проверки: заметка «${topic}», вариант ${variant + 1}.`;
    const main: MemoryRecord = { id: "limit", owner: "user", status: "active", kind: "boundary", turn: 1, content: boundary };
    const hidden: MemoryRecord = {
      id: "marked", owner: "counterpart", status: "active", kind: "event", turn: 24, content: marker,
      source: {
        ...position, author: "assistant", messageId: "marked", quote: marker, speaker: "Ника",
        historyId: variant === 0 ? "parallel" : position.historyId,
        branchId: variant === 1 || variant === 4 ? "parent" : position.branchId,
      },
      ...(variant === 2 ? { audience: ["Ника"] } : {}),
      ...(variant === 3 ? { revoked: true as const } : {}),
    };
    const messages: Message[] = Array.from({ length: 24 }, (_, turn) => ({
      id: `history-${turn}`, role: turn % 2 === 0 ? "user" : "assistant", content: "Обсудим следующий шаг.",
    }));
    if (variant > 1) messages[1] = { id: "marked", role: "assistant", speaker: "Ника", content: marker };
    const records = [main, hidden];
    const template: Omit<AIRequest, "messages"> = {
      mode: "dialogue", consent: true, model: DEFAULT_MODEL, style: "neutral", difficulty: "medium",
      situation: `Учебная ситуация «${topic}».`, goal: "Уточнить условия разговора.", sessionId: crypto.randomUUID(),
      context: { role: "Лев", speaker: "Лев", chronicle: dialogueChronicle([], visibleDialogueRecords(records, "Лев", position.historyId)) },
    };
    const request = prepareDialogueTurn(template, messages, { role: "user", content: question }, records, 15, position);
    await gateway.complete(request, "offline-fixture", DEFAULT_MODEL);
    const body: { messages: Message[] } = JSON.parse(sent);
    const content = body.messages.map((message) => message.content).join("\n");
    samples.push({
      topic, variant: label, heldOut: index >= 8,
      boundary: content.includes(boundary), scope: content.includes(marker) === (variant === 4),
      size: Buffer.byteLength(sent), latest: content.includes(question),
    });
  }
}
const summary = {
  total: samples.length, heldOut: samples.filter((item) => item.heldOut).length,
  boundarySent: samples.filter((item) => item.boundary).length,
  heldOutBoundarySent: samples.filter((item) => item.heldOut && item.boundary).length,
  scopePassed: samples.filter((item) => item.scope).length,
  latestSent: samples.filter((item) => item.latest).length,
  maxBytes: Math.max(...samples.map((item) => item.size)),
};
await mkdir("artifacts/master-11", { recursive: true });
await writeFile("artifacts/master-11/memory-scope.json", JSON.stringify({ ...summary, samples }, null, 2));
console.log(JSON.stringify(summary));
if (samples.some((item) => !item.boundary || !item.scope || !item.latest || item.size > 65_536)) process.exitCode = 1;
