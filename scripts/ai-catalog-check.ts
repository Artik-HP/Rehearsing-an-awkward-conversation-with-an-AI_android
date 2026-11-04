// Проверка модели и цен в каталоге OpenRouter (ключ не выводится).
// Запуск: npx tsx scripts/ai-catalog-check.ts
import "dotenv/config";
import { RETRY_INPUT_RESERVE, createGateway, estimateCost } from "../shared/gateway";
import { maxTokensFor } from "../shared/ai-schemas";

const key = process.env.OPENROUTER_API_KEY ?? "";
const wanted = process.env.OPENROUTER_MODEL ?? "openai/gpt-6.1-sol";
if (!key) throw new Error("В .env нет OPENROUTER_API_KEY");
const gateway = createGateway({ baseUrl: process.env.OPENROUTER_BASE_URL });
const models = await gateway.models(key);
const model = models.find((m) => m.id === wanted);
console.log(`Каталог: ${models.length} моделей. Настроенная модель: ${wanted} — ${model ? "найдена" : "НЕ НАЙДЕНА"}.`);
if (model) {
  console.log(
    `Цена за 1M токенов: вход $${((model.prompt ?? 0) * 1e6).toFixed(3)}, выход $${((model.completion ?? 0) * 1e6).toFixed(3)}, контекст ${model.context}.`,
  );
  for (const [mode, tokens] of Object.entries(maxTokensFor)) {
    // Замер живого прогона: самый длинный промпт ≈ 2100 токенов по оценке шлюза.
    const est = estimateCost(model, 2100, tokens) ?? 0;
    const reserve = est + RETRY_INPUT_RESERVE * (estimateCost(model, 2100, 0) ?? 0);
    console.log(`${mode.padEnd(12)} max_tokens=${tokens} → оценка ≤ ${est.toFixed(5)}, резерв ${reserve.toFixed(5)}${reserve > Number(process.env.AI_MAX_REQUEST_USD ?? 0.05) ? " ⚠ выше лимита" : ""}`);
  }
  console.log(`Лимит на запрос (AI_MAX_REQUEST_USD): $${process.env.AI_MAX_REQUEST_USD ?? "0.05"}`);
}
