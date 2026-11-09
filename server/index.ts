import "dotenv/config";
import { DEFAULT_MODEL } from "../shared/types.js";
import { createApp } from "./app.js";
const host = process.env.HOST ?? "127.0.0.1";
if (
  !["127.0.0.1", "localhost", "::1"].includes(host) &&
  !process.env.APP_ACCESS_TOKEN
)
  throw new Error(
    "Для внешнего доступа обязателен APP_ACCESS_TOKEN и HTTPS-прокси.",
  );
const positive = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
createApp({
  apiKey: process.env.OPENROUTER_API_KEY,
  model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
  baseUrl: process.env.OPENROUTER_BASE_URL,
  origin: process.env.APP_ORIGIN,
  accessToken: process.env.APP_ACCESS_TOKEN,
  maxRequestUsd: positive(process.env.AI_MAX_REQUEST_USD, 0.05),
  dailyBudgetUsd: positive(process.env.AI_DAILY_BUDGET_USD, 1),
  staticDir: "dist",
}).listen(positive(process.env.PORT, 3001), host, () =>
  console.log(`Rehearsal API: http://${host}:${process.env.PORT ?? 3001}`),
);
