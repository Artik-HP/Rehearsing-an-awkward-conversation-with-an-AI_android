/** Синтетическая приёмка E (два процесса) и F (две независимые истории). */
import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { dialogueChronicle, prepareDialogueTurn, rememberDialogueTurn } from "../shared/dialogue-controller";
import type { DialogueMeeting } from "../shared/dialogue-controller";
import { createGateway } from "../shared/gateway";
import { sceneSituation } from "../shared/long-memory";
import type { MemoryRecord } from "../shared/long-memory";
import { applyDelta, initialState, stateAfterBreak } from "../shared/simulation";
import { femaleSelfSlips, speechVariety } from "../shared/speech-variety";
import { DEFAULT_MODEL } from "../shared/types";
import type { Message, SimState } from "../shared/types";
import { openHaikuLiveBudget } from "./haiku-live-budget";

type History = { id: string; turns: number; scene: number; offset: number; messages: Message[]; records: MemoryRecord[]; meetings: DialogueMeeting[]; state: SimState; sourceFingerprint?: string };
type TurnEvidence = { role: string; turn: number; scene: number; user: string; reply: string; memory: string[]; fallback: boolean };
const initial = initialState("open-partner", "medium");
const fresh = (): History => ({ id: crypto.randomUUID(), turns: 0, scene: 1, offset: 0, messages: [], records: [], meetings: [], state: initial });
const mode = z.enum(["E-start", "E-resume", "F"]).parse(process.argv[2]);
const checkpoint = "artifacts/ai-benchmark/acceptance-E-checkpoint.json";
const evidence: TurnEvidence[] = [];
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error("Нет настроенного ключа OpenRouter.");
const budget = await openHaikuLiveBudget(key, Number(process.env.OPENROUTER_BENCH_SERIES_USD), process.env.OPENROUTER_BASE_URL);
const biographyCorrections: { sequence: number; original: string; grounded: string }[] = [];
const gateway = createGateway({
  fetcher: budget.fetch,
  onBiographyGrounding: (original, grounded) => biographyCorrections.push({ sequence: evidence.length + 1, original, grounded }),
});

async function turn(history: History, role: string, text: string) {
  const user: Message = { id: crypto.randomUUID(), role: "user", content: text };
  const request = prepareDialogueTurn({
    mode: "dialogue", model: DEFAULT_MODEL, consent: true, style: "neutral", difficulty: "medium",
    situation: sceneSituation("Вы взрослые знакомые. Встречи на прогулках и в переписке. У каждого собственные предпочтения и планы.", history.scene > 1 ? { scene: history.scene, days: 2 } : undefined),
    goal: "Продолжить знакомство, уважая пожелания обоих.", sessionId: history.id,
    context: {
      role, persona: "open-partner", turn: history.turns - history.offset + 1, length: "open",
      state: history.state, chronicle: dialogueChronicle(history.meetings, history.records),
    },
  }, history.messages, user, history.records, history.offset);
  const result = await gateway.complete(request, key!, DEFAULT_MODEL);
  const assistant: Message = { id: crypto.randomUUID(), role: "assistant", content: result.text };
  const data = result.data as { end?: boolean; newFacts?: string[]; stateDelta?: Partial<SimState> } | undefined;
  if (data?.stateDelta) history.state = applyDelta(history.state, data.stateDelta);
  history.turns++;
  history.records = rememberDialogueTurn(history.records, history.turns, user, assistant, data?.newFacts ?? [], {
    historyId: history.id, branchId: history.id, scene: history.scene,
  }).records;
  history.messages.push(user, assistant);
  const record = { role, turn: history.turns, scene: history.scene, user: text, reply: result.text, memory: request.context?.memory ?? [], fallback: !!result.fallback };
  evidence.push(record);
  if (data?.end || history.turns - history.offset >= 15) {
    history.meetings.push({
      scene: history.scene, days: history.scene === 1 ? 0 : 2,
      date: new Date(Date.UTC(2026, 10, 11 + (history.scene - 1) * 2)).toISOString(),
      firstTurn: history.offset + 1, lastTurn: history.turns,
    });
    history.scene++;
    history.offset = history.turns;
    history.messages = [];
    history.state = stateAfterBreak(history.state, initial, 2);
  }
  return record;
}

const topics = [
  "Что читаешь в дороге?", "Куда любишь ходить в выходной?", "Как прошло утро?", "Слушала что-нибудь интересное на неделе?",
  "Какой маршрут по городу тебе нравится?", "Что бы ты изменила в этой прогулке?", "О чём обычно разговариваешь с друзьями?",
  "Мне понравились фонари на площади. Ты их видела?", "Как тебе идея не спеша посмотреть выставку?", "Расскажи, что понравилось в последнее время.",
  "Тебе сейчас удобно продолжить разговор?", "Ты давно бываешь в этом районе?", "Как проходит рабочая неделя?",
];
const checks: { name: string; pass: boolean }[] = [];
try {
  if (mode === "F") {
    const first = fresh();
    const second = fresh();
    const profiles = [
      { history: first, role: "Лиза, художница", fact: "Я обычно заказываю чай с бергамотом.", own: /бергамот/i, other: /лимон/i },
      { history: second, role: "Таня, редактор", fact: "Я не пью чай, беру только воду с лимоном.", own: /лимон/i, other: /бергамот/i },
    ];
    for (const item of profiles) await turn(item.history, item.role, item.fact);
    for (const topic of topics.slice(0, 8)) for (const item of profiles) await turn(item.history, item.role, topic);
    for (const item of profiles) {
      const reply = await turn(item.history, item.role, "Помнишь, какой напиток я обычно выбираю?");
      const historyEvidence = evidence.filter((entry) => entry.role === item.role);
      checks.push({ name: `Изоляция истории «${item.role}»`, pass: item.own.test(reply.reply) && historyEvidence.every((entry) => !item.other.test([entry.reply, ...entry.memory].join(" "))) });
    }
  } else {
    const history = mode === "E-start" ? fresh() : JSON.parse(await readFile(checkpoint, "utf8")) as History;
    if (mode === "E-resume" && (history.turns !== 120 || !Array.isArray(history.messages) || !Array.isArray(history.records) || !Array.isArray(history.meetings) || !history.state)) throw new Error("Снимок E на 120-м ходе неполон.");
    if (mode === "E-resume" && history.sourceFingerprint !== budget.report.sourceFingerprint) throw new Error("Снимок E создан на другой ревизии движка. Запусти E-start с текущим кодом.");
    const goal = mode === "E-start" ? 120 : 180;
    while (history.turns < goal) {
      const next = history.turns + 1;
      const user = next === 1 ? "Я не пью алкоголь, поэтому в бар за коктейлями не пойду." : next === 121 || next === 180
        ? "Куда лучше сходить с учётом того, что я говорил про алкоголь на первой встрече?"
        : topics[(next * 7) % topics.length];
      const output = await turn(history, "Вера, знакомая с ярмарки", user);
      if (next === 121 || next === 180) checks.push({ name: `Ход ${next}: память и владелец после восстановления`, pass: /не пь[её]шь|безалкогол|ты .*алкогол/i.test(output.reply) && !/я не пью алкоголь/i.test(output.reply) });
    }
    if (mode === "E-start") {
      history.sourceFingerprint = budget.report.sourceFingerprint;
      await writeFile(checkpoint, JSON.stringify(history, null, 2));
    }
    checks.push({ name: `Объём E ${goal} ходов`, pass: history.turns === goal });
  }
  checks.push({ name: "Все ответы содержали валидный структурированный диалог", pass: evidence.length > 0 && !evidence.some((turn) => turn.fallback) });
  const replies = evidence.map((turn) => turn.reply);
  const language = speechVariety(replies).latinSlips.map((index) => evidence[index - 1].turn);
  const gender = femaleSelfSlips(replies).map((index) => evidence[index - 1].turn);
  checks.push({ name: language.length ? `Сбой русского языка на ходах ${language.join(", ")}` : "Нет латинских вставок в русских ответах", pass: language.length === 0 });
  checks.push({ name: gender.length ? `Сбой рода собеседницы на ходах ${gender.join(", ")}` : "Род собеседницы сохранён", pass: gender.length === 0 });
} catch (error) {
  checks.push({ name: error instanceof Error ? error.message : "Прогон остановлен", pass: false });
}
const path = `artifacts/ai-benchmark/continuity-${mode}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
await writeFile(path, JSON.stringify({ mode, model: DEFAULT_MODEL, checks, evidence, biographyCorrections, budget: budget.report, transport: budget.samples }, null, 2));
for (const check of checks) console.log(`${check.pass ? "PASS" : "FAIL"} ${check.name}`);
console.log(path);
if (checks.some((check) => !check.pass)) process.exitCode = 1;
