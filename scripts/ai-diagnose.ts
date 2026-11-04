// Диагностика ошибок OpenRouter: печатает код и сообщение провайдера (ключ не выводится).
// Запуск: npx tsx scripts/ai-diagnose.ts [repeat]
import "dotenv/config";

const key = process.env.OPENROUTER_API_KEY ?? "";
const model = process.env.OPENROUTER_MODEL ?? "openai/gpt-6.1-sol";
const repeat = Number(process.argv[2] ?? 3);
for (let i = 0; i < repeat; i++) {
  for (const provider of [{ data_collection: "deny" }, undefined]) {
    const started = Date.now();
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 60,
        messages: [
          { role: "system", content: 'Ответь JSON: {"soft":"…","neutral":"…","confident":"…"}' },
          { role: "user", content: "Я не смогу помочь с переездом в субботу." },
        ],
        response_format: { type: "json_object" },
        ...(provider ? { provider } : {}),
      }),
    });
    const json: any = await response.json().catch(() => ({}));
    console.log(
      JSON.stringify({
        attempt: i + 1,
        dataCollectionDeny: !!provider,
        http: response.status,
        ms: Date.now() - started,
        provider: json.provider,
        error: json.error ? { code: json.error.code, message: String(json.error.message).slice(0, 300), metadata: json.error.metadata } : undefined,
        ok: !!json.choices?.[0]?.message?.content,
      }),
    );
  }
}
