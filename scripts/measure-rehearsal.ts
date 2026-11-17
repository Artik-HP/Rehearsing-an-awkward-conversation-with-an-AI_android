/** Парное сравнение двух production-сборок по одному сценарию и данным. */
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import express from "express";
import { chromium, devices } from "@playwright/test";
import { makeCustomScenario } from "../src/domain/engine";
import { packDraft } from "../src/lib/draft";
import type { Message } from "../shared/types";

const repeats = Number(process.argv[2] ?? 30);
if (!Number.isInteger(repeats) || repeats < 1) throw new Error("Укажите число повторов.");
const longScene = makeCustomScenario("Проверка длинного черновика", "Два коллеги обсуждают план встречи.", "Согласовать порядок обсуждения", "Коллега");
const messages: Message[] = [];
for (let turn = 0; turn < 300; turn++) {
  messages.push(
    { role: "user", id: `user-${turn}`, content: `Реплика ${turn + 1}. Предлагаю обсудить порядок вопросов на встрече.` },
    { role: "assistant", id: `reply-${turn}`, content: `Ответ ${turn + 1}. Давайте сначала уточним что требует решения.` },
  );
}
const fixture = JSON.stringify(packDraft({
  id: "720e4bf1-7286-41ab-8cf4-1ed26d041fce", scenario: longScene, messages,
  difficulty: "medium", mode: "offline", date: "2099-01-01T12:00:00Z", input: "Есть вопрос о повестке.",
}));
// Vite использует абсолютные пути к ресурсам. Отдельные порты сохраняют одинаковые пути и независимые хранилища.
const serve = async (path: string) => {
  const origin = express();
  origin.use(express.static(resolve(path)));
  const server = createServer(origin);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Не удалось открыть локальный сервер.");
  return { server, url: `http://127.0.0.1:${address.port}` };
};
const versions = {
  baseline: await serve("artifacts/master-11/baseline-dist"),
  next: await serve("dist"),
};
const browser = await chromium.launch({ channel: "chrome" });
const browserVersion = browser.version();
const measure = async (url: string) => {
  const context = await browser.newContext({ ...devices["Galaxy S9+"], serviceWorkers: "block" });
  try {
    await context.addInitScript(() => localStorage.setItem("rehearsal-onboarded", "1"));
    const page = await context.newPage();
    await page.goto(url);
    const onboarding = page.getByRole("button", { name: "Пропустить" });
    if (await onboarding.count()) await onboarding.click();
    await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
    const input = page.getByLabel("Своя реплика", { exact: true });
    await input.waitFor();
    const firstInput = await page.evaluate(() => performance.now());
    await input.fill("Сегодня не смогу помочь с этой задачей.");
    const reply = await page.getByRole("button", { name: "Отправить реплику", exact: true }).evaluate((button) =>
      new Promise<number>((done, reject) => {
        const started = performance.now();
        const existing = document.querySelectorAll(".message.assistant").length;
        const timeout = window.setTimeout(() => { observer.disconnect(); reject(new Error("Локальный ответ не появился")); }, 10_000);
        const observer = new MutationObserver(() => {
          if (document.querySelectorAll(".message.assistant").length <= existing) return;
          observer.disconnect();
          clearTimeout(timeout);
          done(performance.now() - started);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        button.click();
      }));
    await page.evaluate((value) => localStorage.setItem("rehearsal-draft", value), fixture);
    await page.goto(url);
    const continueButton = page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true });
    const restored = await continueButton.evaluate((button) =>
      new Promise<number>((done, reject) => {
        const started = performance.now();
        const timeout = window.setTimeout(() => { observer.disconnect(); reject(new Error("Длинный черновик не открылся")); }, 10_000);
        const observer = new MutationObserver(() => {
          const field = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Своя реплика"]');
          if (field?.value !== "Есть вопрос о повестке.") return;
          observer.disconnect();
          clearTimeout(timeout);
          done(performance.now() - started);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        button.click();
      }));
    return { firstInput, reply, restored };
  } finally {
    await context.close();
  }
};
const samples = { baseline: [] as Awaited<ReturnType<typeof measure>>[], next: [] as Awaited<ReturnType<typeof measure>>[] };
try {
  for (let index = 0; index < repeats; index++) {
    const order = index % 2 ? (["next", "baseline"] as const) : (["baseline", "next"] as const);
    for (const version of order) samples[version].push(await measure(versions[version].url));
    if ((index + 1) % 5 === 0) console.log(`Измерено пар: ${index + 1}`);
  }
} finally {
  await browser.close();
  versions.baseline.server.close();
  versions.next.server.close();
}
const p95 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
const summary = Object.fromEntries(
  (["firstInput", "reply", "restored"] as const).map((metric) => [
    metric, { baseline: p95(samples.baseline.map((item) => item[metric])), next: p95(samples.next.map((item) => item[metric])) },
  ]),
);
await mkdir("artifacts/master-11", { recursive: true });
await writeFile("artifacts/master-11/performance.json", JSON.stringify({ repeats, browserVersion, profile: "Galaxy S9+", summary, samples }, null, 2));
console.log(JSON.stringify(summary));
