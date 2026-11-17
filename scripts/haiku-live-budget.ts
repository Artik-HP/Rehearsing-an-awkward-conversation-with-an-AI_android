import { createHash } from "node:crypto";
import { appendFileSync, closeSync, mkdirSync, openSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_MODEL } from "../shared/types";

const api = "https://openrouter.ai/api/v1";
const root = "artifacts/ai-benchmark";
const dailyLimit = 2;

interface LedgerEntry {
  id: string;
  day: string;
  baseline: number;
  usd: number;
}

interface RequestSample {
  bytes: number;
  latencyMs: number;
  status?: number;
  finishReason?: string;
  promptTokens?: number;
  completionTokens?: number;
  cachedPromptTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  provider?: string;
  chargedUsd?: number;
}

function sourceFingerprint(): string {
  const project = fileURLToPath(new URL("../", import.meta.url));
  const directories = ["shared", "src/domain", "src/lib", "android/app/src/main/java"];
  const sources = directories.flatMap((directory) => readdirSync(join(project, directory), { recursive: true, encoding: "utf8" })
    .filter((path) => /\.(?:ts|tsx|java)$/u.test(path))
    .map((path) => join(directory, path).replaceAll("\\", "/")));
  sources.push("src/components/Rehearsal.tsx");
  const hash = createHash("sha256");
  for (const path of sources.sort()) hash.update(path).update("\0").update(readFileSync(join(project, path))).update("\0");
  return hash.digest("hex");
}

export async function openHaikuLiveBudget(key: string, seriesLimit: number, baseUrl = api) {
  if (baseUrl.replace(/\/$/, "") !== api || !(seriesLimit > 0 && seriesLimit <= dailyLimit)) {
    throw new Error("Для платной приёмки нужны официальный OpenRouter API и предел серии от $0 до $2.");
  }
  const headers = { Authorization: `Bearer ${key}` };
  const metadata = async (path: string, authenticated = false) => {
    const response = await fetch(api + path, { headers: authenticated ? headers : undefined, redirect: "error", signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`Метаданные OpenRouter недоступны: HTTP ${response.status}.`);
    return (await response.json()).data;
  };
  const [keyData, routeData] = await Promise.all([
    metadata("/key", true),
    metadata(`/models/${DEFAULT_MODEL}/endpoints`),
  ]);
  const day = new Date().toISOString().slice(0, 10);
  const creditFrom = process.env.OPENROUTER_BENCH_CREDIT_FROM;
  const creditLimit = process.env.OPENROUTER_BENCH_CREDIT_USD === undefined ? undefined : Number(process.env.OPENROUTER_BENCH_CREDIT_USD);
  if ((creditFrom !== undefined || creditLimit !== undefined) &&
      (!creditFrom || !/^\d{4}-\d{2}-\d{2}$/u.test(creditFrom) || creditFrom > day ||
        creditLimit === undefined || !Number.isFinite(creditLimit) || creditLimit <= 0)) {
    throw new Error("Для остатка счёта укажите положительную сумму и дату начала UTC, которая уже наступила.");
  }
  if (!Number.isFinite(keyData?.usage_daily) || !Number.isFinite(keyData?.byok_usage_daily) ||
      !(keyData.limit_remaining === null || Number.isFinite(keyData.limit_remaining))) {
    throw new Error("OpenRouter не вернул проверяемый остаток бюджета.");
  }
  const routes: Array<{ pricing?: Record<string, string> }> = routeData?.endpoints ?? [];
  const input = Math.max(...routes.map(({ pricing }) => Math.max(Number(pricing?.prompt), Number(pricing?.input_cache_write ?? 0), Number(pricing?.input_cache_write_1h ?? 0))));
  const output = Math.max(...routes.map(({ pricing }) => Number(pricing?.completion)));
  if (!Number.isFinite(input) || input <= 0 || !Number.isFinite(output) || output <= 0) {
    throw new Error("Цены маршрутов Haiku 5.5 не подтверждены.");
  }
  const providerUsage = keyData.usage_daily + keyData.byok_usage_daily;
  mkdirSync(root, { recursive: true });
  const lockPath = `${root}/haiku-budget.lock`;
  const lock = openSync(lockPath, "wx");
  process.once("exit", () => {
    closeSync(lock);
    unlinkSync(lockPath);
  });
  const ledgerPath = `${root}/haiku-budget.jsonl`;
  const charges = new Map<string, LedgerEntry>();
  try {
    for (const line of readFileSync(ledgerPath, "utf8").trim().split("\n").filter(Boolean)) {
      const entry: LedgerEntry = JSON.parse(line);
      charges.set(entry.id, entry);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const today = [...charges.values()].filter((entry) => entry.day === day);
  const baseline = today[0]?.baseline ?? providerUsage;
  const recorded = today.reduce((sum, entry) => sum + entry.usd, 0);
  const creditSpentBeforeToday = creditFrom ? [...charges.values()].reduce((sum, entry) =>
    entry.day >= creditFrom && entry.day < day ? sum + entry.usd : sum, 0) : 0;
  const creditRemaining = (spentToday: number) => creditLimit === undefined ? Infinity : creditLimit - creditSpentBeforeToday - spentToday;
  const spentToday = Math.max(providerUsage, baseline + recorded);
  const remaining = Math.min(dailyLimit - spentToday, creditRemaining(spentToday), keyData.limit_remaining ?? dailyLimit);
  if (remaining < seriesLimit) throw new Error(`Запрошен резерв $${seriesLimit}, доступно $${Math.max(0, remaining).toFixed(6)}.`);

  type StopReason = "series" | "daily" | "key" | "credit";
  const report = { day, providerUsage, seriesLimit, creditLimit, creditFrom, input, output, sourceFingerprint: sourceFingerprint(), calls: 0, charged: 0, reserved: 0, stoppedBy: undefined as StopReason | undefined };
  const samples: RequestSample[] = [];
  const exhausted = (reason: StopReason) => {
    report.stoppedBy = reason;
    return Response.json({ error: { code: 403, message: "Budget limit exceeded", metadata: { limit_source: "local_acceptance_budget" } } }, { status: 403 });
  };
  const guardedFetch: typeof fetch = async (url, init) => {
    if (url === `${api}/models` && !init?.body) return fetch(url, init);
    if (url !== `${api}/chat/completions` || typeof init?.body !== "string" || new Date().toISOString().slice(0, 10) !== day) {
      throw new Error("Платный прогон вышел за согласованный маршрут или сутки UTC.");
    }
    const body = JSON.parse(init.body);
    const bytes = Buffer.byteLength(init.body);
    if (body.model !== DEFAULT_MODEL || !Number.isSafeInteger(body.max_tokens) || body.max_tokens < 1 || body.max_tokens > 3000 || bytes > 65536) {
      throw new Error("Запрос не соответствует проверенной конфигурации Haiku 5.5.");
    }
    const upper = (bytes + 300) * input + body.max_tokens * output;
    if (report.charged + report.reserved + upper > seriesLimit) return exhausted("series");
    const current = await metadata("/key", true);
    const used = current?.usage_daily + current?.byok_usage_daily;
    const keyRemaining = current?.limit_remaining;
    if (!Number.isFinite(used) || !(keyRemaining === null || Number.isFinite(keyRemaining))) {
      throw new Error("OpenRouter не подтвердил текущий бюджет.");
    }
    if (keyRemaining !== null && upper > keyRemaining) return exhausted("key");
    const effectiveSpent = Math.max(used, baseline + recorded + report.charged + report.reserved);
    if (upper > dailyLimit - effectiveSpent) return exhausted("daily");
    if (upper > creditRemaining(effectiveSpent)) return exhausted("credit");
    const entry: LedgerEntry = { id: crypto.randomUUID(), day, baseline, usd: upper };
    const write = (record: LedgerEntry) => appendFileSync(ledgerPath, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    write(entry);
    report.calls++;
    report.reserved += upper;
    const start = performance.now();
    const response = await fetch(url, init).catch((error: unknown) => {
      samples.push({ bytes, latencyMs: Math.round(performance.now() - start) });
      throw error;
    });
    const json = await response.clone().json().catch(() => undefined);
    const cost: unknown = json?.usage?.cost;
    const sample: RequestSample = { bytes, latencyMs: Math.round(performance.now() - start), status: response.status };
    if (typeof json?.choices?.[0]?.finish_reason === "string") sample.finishReason = json.choices[0].finish_reason;
    if (Number.isFinite(json?.usage?.prompt_tokens)) sample.promptTokens = json.usage.prompt_tokens;
    if (Number.isFinite(json?.usage?.completion_tokens)) sample.completionTokens = json.usage.completion_tokens;
    const promptDetails = json?.usage?.prompt_tokens_details;
    const completionDetails = json?.usage?.completion_tokens_details;
    if (Number.isFinite(promptDetails?.cached_tokens)) sample.cachedPromptTokens = promptDetails.cached_tokens;
    if (Number.isFinite(promptDetails?.cache_write_tokens)) sample.cacheWriteTokens = promptDetails.cache_write_tokens;
    if (Number.isFinite(completionDetails?.reasoning_tokens)) sample.reasoningTokens = completionDetails.reasoning_tokens;
    if (typeof json?.provider === "string") sample.provider = json.provider;
    if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) {
      write({ ...entry, usd: cost });
      report.reserved -= upper;
      report.charged += cost;
      sample.chargedUsd = cost;
    }
    samples.push(sample);
    return response;
  };
  return { fetch: guardedFetch, report, samples };
}
