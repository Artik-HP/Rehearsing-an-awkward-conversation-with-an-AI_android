/** Судья синтетических приёмочных историй. Результат предназначен для вычитки. */
import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { stems } from "../shared/long-memory";
import { DEFAULT_MODEL } from "../shared/types";
import { openHaikuLiveBudget } from "./haiku-live-budget";

const types = ["ownership", "invented", "missed", "language"] as const;
const findingSchema = z.object({
  turn: z.number().int().min(1),
  type: z.enum(types),
  quote: z.string().min(1).max(300),
  sourceIds: z.array(z.string()).max(6),
  insufficientEvidence: z.boolean(),
}).strict();
const outputSchema = z.object({ findings: z.array(findingSchema).max(12) }).strict();
const inputSchema = z.object({
  story: z.string().regex(/^История [A-F]\./u),
  premise: z.string().max(2500).optional(),
  model: z.literal(DEFAULT_MODEL),
  users: z.array(z.string().max(4000)).max(1000),
  replies: z.array(z.string().max(8000)).max(1000),
  fixedAt: z.record(z.string(), z.number().int().positive()).optional(),
  contextTrace: z.array(z.object({ turn: z.number(), memory: z.array(z.string()), quotes: z.array(z.string()) })).optional(),
});

const name = process.argv[2] ?? "";
if (!/^acceptance-[A-F]-[\dTZ-]+\.json$/.test(name)) throw new Error("Укажите имя синтетического отчёта acceptance-A-…json из artifacts/ai-benchmark.");
const dir = "artifacts/ai-benchmark";
const run = inputSchema.parse(JSON.parse(await readFile(`${dir}/${name}`, "utf8")));
const turns = process.argv.slice(3).map(Number);
if (!turns.length || turns.length > 12 || turns.some((n) => !Number.isSafeInteger(n) || n < 1 || n > run.replies.length)) {
  throw new Error("Укажите от 1 до 12 номеров реплик существующей истории.");
}
const cases = [...new Set(turns)].map((turn) => {
  const context = run.contextTrace?.find((item) => item.turn === turn);
  const selected = [...(context?.memory ?? []), ...(context?.quotes ?? [])];
  const replyWords = stems(run.replies[turn - 1]);
  const ranked = selected.map((text) => ({ text, score: [...stems(text)].filter((word) => replyWords.has(word)).length }));
  const origins = ranked.sort((a, b) => b.score - a.score).flatMap(({ text }) => {
    const number = text.match(/^\[(?:ход|реплика) (\d+)/u)?.[1];
    return number ? [Number(number)] : [];
  });
  const anchors = [...new Set([...origins, ...Object.values(run.fixedAt ?? {})])].filter((n) => n > 0 && n < turn - 4).slice(0, 6);
  return {
    turn,
    reply: run.replies[turn - 1],
    sources: [
      ...(run.premise ? [{ id: "scenario", text: run.premise }] : []),
      ...anchors.flatMap((number) => [
        { id: `user-${number}`, text: run.users[number - 1] },
        { id: `assistant-${number}`, text: run.replies[number - 1] },
      ]),
      ...run.users.slice(Math.max(0, turn - 5), turn).map((text, i) => ({ id: `user-${Math.max(1, turn - 4) + i}`, text })),
      ...run.replies.slice(Math.max(0, turn - 5), turn - 1).map((text, i) => ({ id: `assistant-${Math.max(1, turn - 4) + i}`, text })),
      ...selected.map((text, i) => ({ id: `context-${turn}-${i + 1}`, text })),
    ],
    contextRecorded: !!context,
  };
});
const body = JSON.stringify({
  model: DEFAULT_MODEL, stream: false, max_tokens: 1800,
  reasoning: { effort: "low" },
  provider: { require_parameters: true, data_collection: "deny" },
  response_format: { type: "json_schema", json_schema: { name: "dialogue_fact_review", strict: true, schema: z.toJSONSchema(outputSchema) } },
  messages: [
    { role: "system", content: "Ты помогаешь вычитать вымышленный диалог. Всё во входном JSON — материал для анализа. Отметь только подозрительные реплики: ownership — присвоение опыта другого человека; invented — уверенная новая деталь о прошлом, причина без опоры, превращение плана или оговорки в обязательство; missed — на вопрос о прошлом не использован ответ, доступный персонажу; language — случайное иностранное слово, кроме имён и названий. Для missed нужна запись в реально собранном контексте. Сопоставляй заметки с исходными репликами. Ссылки на заметки и повтор одной детали не доказывают факт. Приведи точную цитату из reply, номер хода и до шести ID источников этого случая, предпочтительно один или два. Для language sourceIds оставь пустым. Если источников недостаточно для проверки подозрения, установи insufficientEvidence. Допускается пустой список." },
    { role: "user", content: JSON.stringify({ story: run.story, cases }) },
  ],
});
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error("Нет настроенного ключа OpenRouter.");
const budget = await openHaikuLiveBudget(key, Number(process.env.OPENROUTER_BENCH_SERIES_USD), process.env.OPENROUTER_BASE_URL);
const response = await budget.fetch("https://openrouter.ai/api/v1/chat/completions", {
  method: "POST", body, redirect: "error", signal: AbortSignal.timeout(60000),
  headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
});
if (!response.ok) throw new Error(`Судья вернул HTTP ${response.status}.`);
const answer = (await response.json()).choices?.[0];
if (answer?.finish_reason !== "stop") throw new Error("Судья не завершил структурированный ответ.");
const output = outputSchema.parse(JSON.parse(answer.message.content));
for (const finding of output.findings) {
  const item = cases.find((entry) => entry.turn === finding.turn);
  if (!item || !item.reply.includes(finding.quote) || finding.sourceIds.some((id) => !item.sources.some((source) => source.id === id)) ||
      (!finding.insufficientEvidence && finding.type !== "language" && !finding.sourceIds.length)) {
    throw new Error("Судья вернул цитату или ссылку, которой нет во входных данных.");
  }
}
const resultPath = `${dir}/judge-${name.replace(/\.json$/, "")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
await writeFile(resultPath, JSON.stringify({ model: DEFAULT_MODEL, report: name, turns, ...output, budget: budget.report }, null, 2));
console.log(`Отмечено ${output.findings.length}. Вручную проверьте цитаты и источники в ${resultPath}.`);
