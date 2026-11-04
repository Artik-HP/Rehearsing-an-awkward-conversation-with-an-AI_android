// Диагностика обрезанных ответов: finish_reason, usage, длина. Ключ не выводится.
// Запуск: npx tsx scripts/ai-diagnose-truncation.ts <model>
import "dotenv/config";
import { systemPrompt } from "../shared/gateway";
import { maxTokensFor } from "../shared/ai-schemas";
import { aiRequestSchema } from "../shared/types";

const key = process.env.OPENROUTER_API_KEY ?? "";
const model = process.argv[2] ?? "anthropic/claude-haiku-5.5";
const request = aiRequestSchema.parse({
  mode: "drill",
  consent: true,
  difficulty: "hard",
  style: "supportive",
  situation: "Партнёр после работы сразу садится за телефон. Роль собеседника: Партнёр.",
  goal: "Договориться о времени вместе.",
  messages: [{ role: "user", content: "Тип давления: ultimatum (Ультиматум)." }],
  sessionId: crypto.randomUUID(),
});
for (const [format, reasoning] of [[true, undefined], [true, { effort: "low" }], [true, { enabled: false }], [false, { enabled: false }]] as const) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      max_tokens: maxTokensFor.drill,
      messages: [{ role: "system", content: systemPrompt(request) }, ...request.messages],
      ...(format ? { response_format: { type: "json_object" } } : {}),
      ...(reasoning ? { reasoning } : {}),
      provider: { data_collection: "deny" },
    }),
  });
  const json: any = await response.json();
  const content = json.choices?.[0]?.message?.content ?? "";
  console.log(
    JSON.stringify({
      response_format: format,
      reasoning: reasoning ?? null,
      reasoning_tokens: json.usage?.completion_tokens_details?.reasoning_tokens,
      finish: json.choices?.[0]?.finish_reason,
      native: json.choices?.[0]?.native_finish_reason,
      provider: json.provider,
      completion_tokens: json.usage?.completion_tokens,
      length: content.length,
      tail: content.slice(-50),
      error: json.error?.message?.slice(0, 120),
    }),
  );
}
