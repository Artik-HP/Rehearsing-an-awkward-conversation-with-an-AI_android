// Проверка доступности моделей разных провайдеров с текущего подключения.
// Короткий запрос (~30 токенов), data_collection: deny. Ключ не выводится.
// Запуск: npx tsx scripts/ai-probe-models.ts
import "dotenv/config";
import { createGateway } from "../shared/gateway";

const key = process.env.OPENROUTER_API_KEY ?? "";
const catalog = await createGateway().models(key);
const families = [/^google\/gemini-[\d.]+-flash$/, /^anthropic\/claude-[\w.-]*haiku/, /^deepseek\/deepseek-chat/, /^qwen\/qwen[\d.]*-(max|plus)/, /^mistralai\/mistral-(medium|large)/, /^x-ai\/grok-[\d.]+-mini/, /^meta-llama\/llama-4-maverick/];
const candidates = families
  .map((re) => catalog.filter((m) => re.test(m.id) && m.prompt !== null).sort((a, b) => b.id.localeCompare(a.id))[0])
  .filter(Boolean);
for (const m of candidates) {
  const started = Date.now();
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: m.id,
      max_tokens: 30,
      messages: [{ role: "user", content: 'Ответь JSON: {"ok":"да"}' }],
      response_format: { type: "json_object" },
      provider: { data_collection: "deny" },
    }),
  });
  const json: any = await response.json().catch(() => ({}));
  console.log(
    `${m.id.padEnd(42)} ${json.error ? `ОШИБКА ${json.error.code}: ${String(json.error.message).slice(0, 70)}` : "доступна"} · ${Date.now() - started} мс · $${((m.prompt ?? 0) * 1e6).toFixed(2)}/$${((m.completion ?? 0) * 1e6).toFixed(2)} за 1M`,
  );
}
