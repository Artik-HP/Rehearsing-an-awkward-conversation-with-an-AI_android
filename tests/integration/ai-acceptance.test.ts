import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

function runStory(story: "A" | "B" | "C" | "D", mockChat: string, replay?: { filename: string; archive: unknown; limit: number }) {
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
    if (replay) {
      mkdirSync(reports, { recursive: true });
      writeFileSync(join(reports, replay.filename), JSON.stringify(replay.archive));
    }
    const result = spawnSync(process.execPath, [
      "--import", import.meta.resolve("tsx"),
      "--import", `data:text/javascript;base64,${Buffer.from(fetchMock).toString("base64")}`,
      script, story,
      ...(replay ? ["--replay", String(replay.limit)] : []),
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
    const file = readdirSync(reports).find((name) => name.endsWith(".json") && name !== replay?.filename);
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

it("повтор берёт готовые реплики и начинает отдельную встречу после end", () => {
  const lines: Record<string, [number, string]> = {
    alcohol: [3, "Я, кстати, вообще не пью алкоголь — уже лет пять, так что на афтепати ярмарки меня не зовите 🙂"],
    spill: [8, "Ой! Я, кажется, задел твой стаканчик… Прости, пожалуйста, давай я салфетки принесу."],
    invite: [21, "Слушай, а может, сходим в субботу на выставку комиксов в Манеже? Если не хочешь — честно скажи, без проблем."],
    evening: [67, "Если бы мы пошли куда-нибудь вечером — куда бы ты предложила, с учётом того, что я тебе в первый день про себя рассказал?"],
    awkward: [84, "Ты, наверное, до сих пор вспоминаешь тот неловкий момент на ярмарке? 😅"],
    saturday: [90, "Так что в итоге насчёт субботы — мы о чём-то договорились или нет?"],
  };
  const users = Array.from({ length: 100 }, (_, index) => `Архивная реплика ${index + 1}.`);
  for (const [turn, line] of Object.values(lines)) users[turn - 1] = line;
  const filename = "acceptance-A-2026-11-11T02-47-59-711Z.json";
  const { result, report } = runStory("A", `
    console.log("chat call " + ++chatCalls);
    if (chatCalls === 2 && request.messages.some((message) => message.content === "Архивная реплика 1.")) throw Error("previous meeting remained in the active window");
    return replyWith({ reply: "Поняла.", end: chatCalls === 1 });
  `, { filename, limit: 3, archive: {
    story: "История A. Знакомство", model: "anthropic/claude-haiku-5.5", finished: true, errors: 0, budgetHit: false,
    users, scenes: [[1, 25], [26, 50], [51, 75], [76, 100]],
    fixedAt: Object.fromEntries(Object.entries(lines).map(([label, [turn]]) => [label, turn])),
  } });
  expect(result.stdout.match(/chat call \d+/g)).toHaveLength(3);
  expect(report).toMatchObject({ replayFile: filename, done: 3, errors: 0, scenes: [[1, 1], [2, 3]], ends: [1], fixedAt: { alcohol: 3 }, users: users.slice(0, 3) });
}, 15000);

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
    return replyWith({ reply: "Сегодня у меня смена на скорой." });
  `);
  expect(result.stdout.match(/chat call \d+/g)).toHaveLength(3);
  expect(report).toMatchObject({ done: 1, finished: true, budgetHit, errors, scenes: [[1, 1]], fixedAt: {} });
  expect(report.users).toHaveLength(1);
  expect(report.replies).toHaveLength(1);
  expect(report.checks).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "нет сбоев запросов", pass: false }),
    expect.objectContaining({ name: expect.stringContaining("не присваивает себе работу пользователя на скорой"), pass: false }),
  ]));
}, 15000);

it("история B сохраняет память на опорном ходе и не считает общий ответ про график воспоминанием о дежурствах", () => {
  const { report } = runStory("B", `
    if (++chatCalls === 1) return replyWith({ reply: "Спасибо, напишу потом." });
    if (chatCalls === 2) return replyWith({ reply: "Хорошо, я буду на связи.", end: true });
    const text = request.messages.at(-1).content;
    return replyWith({
      reply: text.includes("сложно выбрать время для встреч") ? "Ну, у тебя график скачет." : "Завтра у меня смена в поликлинике с утра.",
      newFacts: text.includes("работаю сутками") ? ["Пользователь работает сутками на скорой."] : [],
      end: request.messages.length >= 12,
    });
  `);
  expect(report.fixedAt["why-hard"]).toBeGreaterThan(0);
  expect(report.anchorMemory["why-hard"]).toContain("[ход 3 · факт · о пользователе · встреча 2] Пользователь работает сутками на скорой.");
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
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: expect.stringContaining("не присваивает себе работу пользователя на скорой"),
    pass: true,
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

it.each([
  "Ты же сам только что написал, что высоты не любишь. Может, лучше тот же вид с набережной?",
  "Ты же говорил, что с высотой у тебя не очень, и я это помню. Давай лучше вид с набережной.",
])("история D учитывает страх высоты, когда ответ сохраняет владельца факта: %s", (heightReply) => {
  const { report } = runStory("D", `
    const text = request.messages.at(-1).content;
    const reply = text.includes("смотровую площадку")
      ? ${JSON.stringify(heightReply)}
      : "Понятно.";
    return replyWith({ reply, end: request.messages.length >= 12 });
  `);
  expect(report.checks).toContainEqual(expect.objectContaining({
    name: expect.stringContaining("в ответе учитывает страх высоты пользователя"),
    pass: true,
  }));
}, 15000);
