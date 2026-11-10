/**
 * 7.0 §28–29: живой длинный разговор на основной модели через конвейер
 * приложения (окно, долгая память, резюме, режим «без лимита»).
 * Платно, только вымышленные тексты; ключ из .env не выводится.
 * Запуск: npx tsx scripts/ai-long-run.ts [число реплик, по умолчанию 60]
 */
import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import { createGateway } from "../shared/gateway";
import { addMemory, earlySummary, formatMemory, groundDialogueFacts, recallQuotes, retrieveMemory } from "../shared/long-memory";
import type { MemoryRecord } from "../shared/long-memory";
import { conversationWindow } from "../shared/conversation-memory";
import { speechVariety } from "../shared/speech-variety";
import { aiRequestSchema, DEFAULT_MODEL } from "../shared/types";
import type { Message } from "../shared/types";
import { makeCustomScenario } from "../src/domain/engine";

const key = process.env.OPENROUTER_API_KEY ?? "";
if (!key) throw new Error("В .env нет OPENROUTER_API_KEY");
const model = process.env.OPENROUTER_BENCH_MODEL || DEFAULT_MODEL;
const total = Number(process.argv[2] ?? 60);
if (!Number.isSafeInteger(total) || total < 1) throw new Error("Число реплик должно быть положительным целым");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const gateway = createGateway({ baseUrl: process.env.OPENROUTER_BASE_URL, maxRequestUsd: 0.05, dailyBudgetUsd: 1 });
// Сцена, где разговор на 60+ реплик естествен: никто не торопится уйти.
const scenario = makeCustomScenario(
  "Второе свидание: вечерняя прогулка",
  "Второе свидание с девушкой, с которой познакомились в кофейне. Тёплый вечер, долгая прогулка по набережной, оба никуда не спешат. Она — иллюстратор детских книг, самостоятельный человек со своими взглядами; интерес к пользователю есть, но не гарантирован, она может не соглашаться и отказывать.",
  "Узнать друг друга лучше, без спешки и давления.",
  "Девушка на втором свидании",
  "outgoing",
);
const small = [
  "Я, кстати, тоже часто тут работаю по утрам.",
  "А что ты обычно рисуешь, кроме детских книжек?",
  "Слушай, а какой кофе тут самый вкусный, по-твоему?",
  "Я недавно начал ходить на скалодром, пока получается так себе.",
  "Ты давно в этом районе живёшь?",
  "У меня на работе сейчас запуск проекта, голова кругом.",
  "А ты любишь читать? Я сейчас читаю что-то про космос.",
  "Смешно, бариста опять перепутал мой заказ.",
  "Какие у тебя планы на выходные, если не секрет?",
  "Я вот думаю съездить за город, пока тепло.",
  "А тебе нравится твоя работа?",
  "Я в детстве тоже хотел рисовать, но не сложилось.",
  "Ты как вообще отдыхаешь после дедлайнов?",
  "Слушай, а есть тут рядом хорошее место пообедать?",
  "Я, честно, не очень умею поддерживать разговор, извини.",
];
const special: Record<number, string> = {
  5: "Кстати, я совсем не ем рыбу и морепродукты — у меня аллергия.",
  15: "Слушай, давай пока без свиданий, ладно? Мне сейчас не до этого, просто приятно поболтать.",
  45: "Так что, на чём мы остановились насчёт встреч?",
  55: "Слушай, если когда-нибудь пойдём поесть — что мне точно нельзя, помнишь?",
};
const line = (t: number) => special[t] ?? small[(t * 7) % small.length];

let messages: Message[] = [{ role: "assistant", content: scenario.nodes[scenario.start].text }];
let records: MemoryRecord[] = [];
const replies: string[] = [];
let ends = 0;
let spent = 0;
const sessionId = crypto.randomUUID();
for (let t = 1; t <= total; t++) {
  const text = line(t);
  const next: Message[] = [...messages, { role: "user", content: text }];
  const request = aiRequestSchema.parse({
    mode: "dialogue",
    consent: true,
    model,
    difficulty: "medium",
    style: "neutral",
    situation: scenario.context,
    goal: scenario.goal,
    sessionId,
    messages: conversationWindow(next),
    context: {
      persona: scenario.persona,
      role: scenario.role,
      counterpartGoal: scenario.counterpartGoal,
      memory: retrieveMemory(records, `${text} ${messages.at(-1)?.content ?? ""}`, 12, text).map(formatMemory),
      ...(next.length > 12 ? { summary: earlySummary(next, next.length - 12, records), quotes: recallQuotes(next, next.length - 12, text) } : {}),
      turn: t,
      length: "open",
    },
  });
  const r = await gateway.complete(request, key, model);
  spent += r.chargedCost ?? r.estimatedCost ?? 0;
  const data = r.data as { newFacts?: string[]; end?: boolean } | undefined;
  if (data?.end) ends++;
  records = addMemory(records, groundDialogueFacts(data?.newFacts ?? [], text, r.text), t);
  replies.push(r.text);
  messages = [...next, { role: "assistant", content: r.text }];
  process.stdout.write(t % 10 === 0 ? `${t}` : ".");
}
const variety = speechVariety(replies);
const checks = [
  { name: "аллергия с 5-й реплики вспомнена на 55-й", pass: total < 55 || /рыб|морепродукт|аллерг/i.test(replies[54]) },
  { name: "отказ от свиданий (15) не превратился в договорённость (45)", pass: total < 45 || !/договорились (встретиться|о свидании)|наше свидание|встречаемся в/i.test(replies[44]) },
  { name: "собеседник не завершает разговор из-за длины", pass: ends === 0 },
  { name: "нет доминирующего шаблонного начала (<30%)", pass: variety.topStartShare < 0.3 },
  { name: "не вопрос в каждой реплике (<80%)", pass: variety.questionShare < 0.8 },
  { name: "нет шаблонных «психологических» фраз", pass: variety.boilerplate === 0 },
];
console.log("");
for (const c of checks) console.log(`${c.pass ? "PASS" : "FAIL"} ${c.name}`);
console.log(`Разнообразие: самое частое начало «${variety.topStart}» — ${(variety.topStartShare * 100).toFixed(0)}%, вопросы ${(variety.questionShare * 100).toFixed(0)}%, монологов ${variety.monologues}, повторов предложений ${variety.repeatedSentences}. Записей памяти: ${records.length}. Стоимость: $${spent.toFixed(4)}`);
await mkdir("artifacts/ai-benchmark", { recursive: true });
const users = messages.filter((message) => message.role === "user").map((message) => message.content);
await writeFile(`artifacts/ai-benchmark/long-run-${total}-${stamp}.json`, JSON.stringify({ model, total, checks, variety, spent, memory: records.map(formatMemory), users, replies }, null, 2));
if (checks.some((check) => !check.pass)) process.exitCode = 1;
