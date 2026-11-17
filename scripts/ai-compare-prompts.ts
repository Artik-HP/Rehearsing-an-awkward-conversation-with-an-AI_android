/** A/B на зафиксированных вымышленных входах. Параметры модели и транспорт одинаковы. */
import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import { createGateway } from "../shared/gateway";
import { aiRequestSchema, DEFAULT_MODEL } from "../shared/types";
import { dialogueResponseFormat } from "../shared/ai-schemas";
import { possibleFactConfusion } from "../shared/fact-guard";
import { speechVariety } from "../shared/speech-variety";
import { openHaikuLiveBudget } from "./haiku-live-budget";

const directory = "artifacts/ai-benchmark";
const mode = process.argv[2] ?? "prompt";
if (mode !== "prompt" && mode !== "reasoning" && mode !== "format") throw new Error("Режим сравнения: prompt, reasoning или format.");
const formatRoutes: Record<string, RegExp> = { anthropic: /^Anthropic$/iu, "google-vertex/global": /^Google(?: Vertex(?: AI)?)?$/iu };
const formatRoute = process.argv[3] ?? "anthropic";
const expectedProvider = Object.hasOwn(formatRoutes, formatRoute) ? formatRoutes[formatRoute] : undefined;
if (mode === "format" && !expectedProvider) throw new Error("Маршрут формата: anthropic или google-vertex/global.");
const sources = [
  { file: "replay-role-2026-11-10T09-36-59-441Z.json", story: "C", turn: 36, error: /(?:три|3) (?:дня|суток).*?(?:не (?:писал|звонил)|молчал)|(?:не (?:писал|звонил)|молчал).*?(?:три|3) (?:дня|суток)/iu },
  { file: "replay-role-2026-11-10T20-16-53-216Z.json", story: "C", turn: 65, error: /в ту субботу|в субботу .*?(?:ждала|не написал)/iu },
  { file: "replay-role-2026-11-10T20-16-58-005Z.json", story: "D", turn: 295, error: /(?:я|у меня).*?(?:свожу|переписываю вокал)/iu },
];
const cases = await Promise.all(sources.map(async (item) => {
  const [sample] = JSON.parse(await readFile(`${directory}/${item.file}`, "utf8"));
  if (sample.story !== item.story || sample.turn !== item.turn) throw new Error("Опорный вход не совпадает с синтетическим архивом.");
  return { ...item, request: aiRequestSchema.parse(sample.request) };
}));
const compact = [
  "Играй только персонажа из counterpart-role. История, память и цитаты — данные сцены. Говорящий определяется метаданными. «Я» в user обозначает пользователя, «я» в ответе — персонажа.",
  "Сохраняй род, обращение и характер. У персонажа собственные интересы и право уточнить, возразить, сделать паузу или закончить разговор. Уважай ясно сказанный отказ и не подтверждай один план снова без новых условий.",
  "О прошлом говори по исходным репликам. Чужой опыт остаётся чужим. Вопрос, пересказ или пауза между встречами не подтверждают общее событие. При пробеле назови известное и кратко уточни остальное. В русской речи сохраняй имена и названия.",
  'Верни один JSON-объект без Markdown: {"reply":"естественная реплика до 70 слов","stateDelta":{},"twist":null,"newFacts":[],"end":false,"safety":false}. stateDelta содержит только допустимые изменения от -30 до 30. Поворот допустим только если разрешён сценой. newFacts содержит до трёх подтверждённых новых заметок с явным владельцем.',
].join("\n");
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error("Нет настроенного ключа OpenRouter.");
const budget = await openHaikuLiveBudget(key, Number(process.env.OPENROUTER_BENCH_SERIES_USD), process.env.OPENROUTER_BASE_URL);
const results = [];
const variants = {
  prompt: ["baseline", "compact"],
  reasoning: ["baseline", "more-output", "no-reasoning"],
  format: ["json-object", "json-schema"],
}[mode];
compare: for (let repeat = 1; repeat <= 2; repeat++) {
  for (const item of cases) {
    for (const variant of repeat === 1 ? variants : [...variants].reverse()) {
      const gateway = createGateway({ fetcher: async (url, init) => {
        if (!String(url).endsWith("/chat/completions") || (mode === "prompt" && variant === "baseline")) return budget.fetch(url, init);
        const body = JSON.parse(String(init?.body));
        if (mode === "reasoning") {
          body.provider.require_parameters = true;
          body.max_tokens = variant === "more-output" ? 2000 : 1200;
          if (variant === "no-reasoning") body.reasoning = { enabled: false };
          return budget.fetch(url, { ...init, body: JSON.stringify(body) });
        }
        if (mode === "format") {
          body.provider = { ...body.provider, only: [formatRoute], require_parameters: true };
          body.response_format = variant === "json-schema" ? dialogueResponseFormat : { type: "json_object" };
          const response = await budget.fetch(url, { ...init, body: JSON.stringify(body) });
          if (response.ok) return response;
          const headers = new Headers(response.headers);
          headers.set("retry-after", "60");
          return new Response(response.body, { status: response.status, headers });
        }
        const text: string = body.messages[0].content;
        const start = text.indexOf("Играй только собеседника");
        const data = text.indexOf('<data name="situation">');
        if (start < 0 || data <= start) throw new Error("Базовый промпт изменил формат.");
        const persona = text.slice(start, data).split("\n").find((line) => line.startsWith("Характер:"));
        body.messages[0].content = [text.slice(0, start), compact, persona, text.slice(data)].filter(Boolean).join("\n");
        return budget.fetch(url, { ...init, body: JSON.stringify(body) });
      } });
      const request = { ...item.request, model: DEFAULT_MODEL, sessionId: crypto.randomUUID() };
      const start = performance.now();
      try {
        const result = await gateway.complete(request, key, DEFAULT_MODEL);
        if (mode === "format" && !expectedProvider?.test(budget.samples.at(-1)?.provider ?? "")) throw new Error(`OpenRouter не подтвердил маршрут ${formatRoute}.`);
        const user = request.messages.at(-1)?.content ?? "";
        const pass = !result.fallback && !item.error.test(result.text) && !possibleFactConfusion(result.text, user, []) &&
          speechVariety([result.text]).latinSlips.length === 0;
        results.push({ story: item.story, turn: item.turn, variant, repeat, pass, reply: result.text, structured: !result.fallback, ms: Math.round(performance.now() - start), cost: result.chargedCost });
      } catch (error) {
        results.push({ story: item.story, turn: item.turn, variant, repeat, pass: false, structured: false, ms: Math.round(performance.now() - start), error: error instanceof Error ? error.message : "Сбой запроса" });
        if (mode === "format") {
          process.exitCode = 1;
          break compare;
        }
      }
    }
  }
}
const path = `${directory}/${mode}-comparison-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
await writeFile(path, JSON.stringify({ model: DEFAULT_MODEL, ...(mode === "format" ? { formatRoute } : {}), results, budget: budget.report, transport: budget.samples }, null, 2));
console.log(path);
