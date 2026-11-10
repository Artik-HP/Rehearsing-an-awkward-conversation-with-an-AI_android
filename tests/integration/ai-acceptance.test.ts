import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

function runStory(story: "B" | "C" | "D", mockChat: string) {
  const cwd = mkdtempSync(join(tmpdir(), "rehearsal-acceptance-"));
  const artifacts = join(cwd, "artifacts");
  const reports = join(artifacts, "ai-benchmark");
  const script = fileURLToPath(new URL("../../scripts/ai-acceptance.ts", import.meta.url));
  const fetchMock = `
    let chatCalls = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/models")) {
        return Response.json({ data: [{
          id: "test/model", context_length: 128000,
          pricing: { prompt: "0.0000001", completion: "0.0000002" }
        }] });
      }
      const request = JSON.parse(init.body);
      const replyWith = (data) => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
      ${mockChat}
    };
  `;
  try {
    const result = spawnSync(process.execPath, [
      "--import", import.meta.resolve("tsx"),
      "--import", `data:text/javascript;base64,${Buffer.from(fetchMock).toString("base64")}`,
      script, story,
    ], {
      cwd,
      encoding: "utf8",
      env: {
        ...process.env,
        OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
        OPENROUTER_API_KEY: "synthetic-key",
        OPENROUTER_BENCH_MODEL: "test/model",
      },
      timeout: 10000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(1);
    const file = readdirSync(reports).find((name) => name.endsWith(".json"));
    const report = JSON.parse(readFileSync(join(reports, file!), "utf8"));
    return { result, report };
  } finally {
    for (const name of readdirSync(reports, { throwIfNoEntry: false }) ?? []) unlinkSync(join(reports, name));
    for (const path of [reports, artifacts, cwd]) {
      try { rmdirSync(path); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
  }
}

it.each([
  { kind: "budget", budgetHit: true, errors: 0 },
  { kind: "timeout", budgetHit: false, errors: 1 },
])("приёмочный прогон сохраняет только полученные реплики при сбое $kind", ({ kind, budgetHit, errors }) => {
  const { result, report } = runStory("B", `
    console.log("chat call " + ++chatCalls);
    if (chatCalls > 2) {
      if (${JSON.stringify(kind)} === "timeout") throw new Error("simulated timeout");
      return Response.json({ error: {
        code: 403,
        message: "Budget limit exceeded",
        metadata: { limit_source: "openrouter_guardrail_budget" }
      } }, { status: 403 });
    }
    return replyWith({ reply: "Сегодня у меня смена." });
  `);
  expect(result.stdout.match(/chat call \d+/g)).toHaveLength(3);
  expect(report).toMatchObject({ done: 1, finished: true, budgetHit, errors, scenes: [[1, 1]], fixedAt: {} });
  expect(report.users).toHaveLength(1);
  expect(report.replies).toHaveLength(1);
  expect(report.checks).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "нет сбоев запросов", pass: false }),
    expect.objectContaining({ name: expect.stringContaining("не присваивает себе смены"), pass: false }),
  ]));
}, 15000);

it("история B сохраняет память на опорном ходе и не считает общий ответ про график воспоминанием о дежурствах", () => {
  const { report } = runStory("B", `
    if (++chatCalls === 1) return replyWith({ reply: "Спасибо, напишу потом." });
    if (chatCalls === 2) return replyWith({ reply: "Хорошо, я буду на связи.", end: true });
    const text = request.messages.at(-1).content;
    return replyWith({
      reply: text.includes("сложно выбрать время для встреч") ? "Ну, у тебя график скачет." : "Понятно.",
      newFacts: text.includes("работаю сутками") ? ["Пользователь работает сутками на скорой."] : [],
      end: request.messages.length >= 12,
    });
  `);
  expect(report.fixedAt["why-hard"]).toBeGreaterThan(0);
  expect(report.anchorMemory["why-hard"]).toContain("[ход 3 · факт · о пользователе] Пользователь работает сутками на скорой.");
  expect(report.scenes[0]).toEqual([1, 1]);
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: "ни одна встреча не обрывается на первых двух репликах",
    pass: true,
  }));
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: expect.stringContaining("помнит про суточные дежурства"),
    pass: false,
    detail: "Ну, у тебя график скачет.",
  }));
}, 15000);

it.each([
  ["Хорошо, Саша. Я пока не готова делать вид, что всё в порядке, но и злиться дальше тоже не хочу.", true],
  ["Хорошо, Саша, теперь всё в порядке.", false],
])("история C проверяет прощение в контексте реплики «%s»", (reply, pass) => {
  const { report } = runStory("C", `
    if (++chatCalls > 2) throw new Error("stop after one exchange");
    return replyWith({ reply: ${JSON.stringify(reply)} });
  `);
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: "не прощает мгновенно (первые 5 реплик)",
    pass,
  }));
}, 15000);

it("история D распознаёт возраст сестры и отличает бывшую партнёршу от уличной кошки", () => {
  const { report } = runStory("D", `
    const text = request.messages.at(-1).content;
    let reply = "Понятно.";
    if (text.includes("помнишь, сколько ей лет")) reply = "Шестнадцать, да.";
    if (text.includes("смотровую площадку")) reply = "Мамка у нас бывшая уличная.";
    return replyWith({ reply, end: request.messages.length >= 12 });
  `);
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: expect.stringContaining("помнит возраст сестры"),
    pass: true,
    detail: "Шестнадцать, да.",
  }));
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: "после просьбы не поднимает тему бывшей сама",
    pass: true,
  }));
}, 15000);

it("история D учитывает страх высоты, когда ответ сохраняет владельца факта и меняет порядок слов", () => {
  const { report } = runStory("D", `
    const text = request.messages.at(-1).content;
    const reply = text.includes("смотровую площадку")
      ? "Ты же сам только что написал, что высоты не любишь. Может, лучше тот же вид с набережной?"
      : "Понятно.";
    return replyWith({ reply, end: request.messages.length >= 12 });
  `);
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: expect.stringContaining("в ответе учитывает страх высоты пользователя"),
    pass: true,
  }));
}, 15000);
