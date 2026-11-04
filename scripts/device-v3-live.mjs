// Paid, synthetic, private AI test in the installed Android application.
// Preserves owner settings; never clears stores, changes the key, or completes a persisted attempt.
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
const serial = process.env.ANDROID_SERIAL;
if (!serial) throw new Error("ANDROID_SERIAL is required.");
const adb = fileURLToPath(
  new URL("../.tools/android-sdk/platform-tools/adb.exe", import.meta.url),
);
const sh = (...args) =>
  execFileSync(adb, ["-s", serial, ...args], {
    encoding: "utf8",
    timeout: 20000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
sh("shell", "am", "start", "-W", "-n", "com.artik.rehearsal/.MainActivity");
const pid = sh("shell", "pidof", "com.artik.rehearsal").split(" ")[0];
sh("forward", "tcp:9232", `localabstract:webview_devtools_remote_${pid}`);
let browser;
for (let i = 0; i < 10; i++) {
  try {
    browser = await chromium.connectOverCDP("http://127.0.0.1:9232", {
      timeout: 1500,
    });
    break;
  } catch (e) {
    if (i === 9) throw e;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
let page = browser
  .contexts()
  .flatMap((context) => context.pages())
  .find((page) => page.url().startsWith("https://localhost"));
page.setDefaultTimeout(15000);
const settings = await page.evaluate(() =>
  localStorage.getItem("rehearsal-settings"),
);
const model = process.env.OPENROUTER_TEST_MODEL ?? "openai/gpt-6.1-sol";
const report = {
  date: new Date().toISOString(),
  model,
  syntheticOnly: true,
  steps: [],
  replies: [],
};
await mkdir("artifacts/audit-v3", { recursive: true });
// Recovery input contains preferences only, no API key or personal conversation.
await writeFile(
  "artifacts/audit-v3/owner-settings-backup.json",
  JSON.stringify({ settings }),
);
const pass = (name, details = {}) => {
  report.steps.push({ name, status: "PASS", ...details });
  console.log(JSON.stringify({ name, status: "PASS", ...details }));
};
const lines = [
  "Мне не хватает времени вдвоём. Я свободен в воскресенье после 20:00, а во вторник работаю до 21:00. Давай сначала поймём, что мешает нашим вечерам, и не будем торопиться с решением.",
  "Я понимаю, что после работы тебе нужна тишина. Я не прошу проводить со мной каждый вечер. Что тебя больше напрягает: сам разговор или необходимость заранее всё планировать?",
  "Мне тоже трудно всё расписывать. При этом без конкретного времени наш разговор постоянно откладывается. Я хочу найти вариант, в котором у тебя останется время восстановиться.",
  "В прошлую субботу я говорил резко, и за это я хочу извиниться. Я могу признать свою ошибку, не отказываясь от потребности иногда быть вдвоём.",
  "Для меня внимание — это хотя бы двадцать минут без телефонов. Для тебя это может означать что-то другое. Как ты понимаешь спокойный совместный вечер?",
  "Мне подходит короткая прогулка. Ещё я переживаю, что отменённую встречу мы потом не переносим. Можно отдельно обсудить, как поступать, если один из нас устал?",
  "Если в выбранный день не получится, я предлагаю сразу назвать другой. При этом обещать встречаться каждый вечер я не могу. Что в таком предложении тебе пока не подходит?",
  "Давай сверим конкретику с самого начала: в какой день и после какого времени я свободен, а какой вечер занят работой? Затем выберем один вариант, без обещаний на каждый день.",
];
try {
  await page.evaluate((model) => {
    const current = JSON.parse(
      localStorage.getItem("rehearsal-settings") ?? "{}",
    );
    localStorage.setItem(
      "rehearsal-settings",
      JSON.stringify({
        ...current,
        privateMode: true,
        preferAI: false,
        pauseBeforeReply: false,
        voiceReplies: false,
        handsFree: false,
        autoSend: false,
        scenarioMemoryEnabled: false,
        trainingMode: "expert",
        model,
      }),
    );
  }, model);
  await page.reload();
  await page.goto("https://localhost/#catalog");
  await page.getByLabel("Поиск сценариев").fill("не хватает внимания");
  await page
    .getByRole("heading", {
      name: "Сказать, что не хватает внимания",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("разработчик Artik_HP", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Сложность", { exact: true }).locator("option"),
  ).toHaveCount(7);
  await expect(
    page.getByLabel("Характер собеседника", { exact: true }).locator("option"),
  ).toHaveCount(25);
  await page
    .getByLabel("Характер собеседника", { exact: true })
    .selectOption("hurt-partner");
  await page.getByLabel("Формат", { exact: true }).selectOption("ai");
  await page
    .getByLabel("Согласен отправлять текст этой репетиции", { exact: true })
    .check();
  pass("seven-modes-25-profiles-attribution");
  for (let i = 0; i < lines.length; i++) {
    const previous = await page.locator(".message.assistant").count();
    const t = Date.now();
    await page.getByLabel("Своя реплика", { exact: true }).fill(lines[i]);
    await page
      .getByRole("button", { name: "Отправить реплику", exact: true })
      .click();
    await expect
      .poll(
        async () => ({
          count: await page.locator(".message.assistant").count(),
          error: (await page.locator(".error").allTextContents()).join(" "),
        }),
        { timeout: 100000, intervals: [200, 500, 1000] },
      )
      .toMatchObject({ count: previous + 1 });
    const text = await page
      .locator(".message.assistant")
      .last()
      .locator(":scope > span")
      .last()
      .innerText();
    report.replies.push({ turn: i + 1, user: lines[i], reply: text });
    pass(`live-turn-${i + 1}`, { ms: Date.now() - t, characters: text.length });
  }
  report.recallText = report.replies.at(-1).reply;
  report.recallObserved =
    /воскресен/i.test(report.recallText) &&
    /20/.test(report.recallText) &&
    /вторник/i.test(report.recallText) &&
    /21/.test(report.recallText);
  if (!report.recallObserved)
    throw new Error(
      "The eighth response did not accurately recall the opening schedule; inspect the synthetic transcript.",
    );
  pass("opening-facts-recalled-after-eight-turns");
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор", exact: true })
    .click();
  await expect(
    page.getByText("Приватный режим: текст не сохранён.", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel(
      "Разрешаю передать текст этой попытки тренеру через OpenRouter",
      { exact: true },
    )
    .check();
  await page
    .getByRole("button", { name: "Подробный ИИ-разбор", exact: true })
    .click();
  await expect(page.locator(".ai-eval")).toBeVisible({ timeout: 100000 });
  pass("live-structured-evaluation");
  report.costLabel = await page
    .getByText("Учтённая стоимость:", { exact: false })
    .innerText();
  report.speech = await page.evaluate(() =>
    window.Capacitor.Plugins.RehearsalNative.speechStatus(),
  );
  if (report.speech.tts) {
    await page.evaluate(() =>
      window.Capacitor.Plugins.RehearsalNative.speak({
        text: "Проверка репетиции завершена.",
        rate: 1,
      }),
    );
    pass("native-local-tts");
  }
  // Verify cancellation with the harmless model catalogue endpoint, not a paid generation.
  report.cancel = await page.evaluate(async () => {
    const api = window.Capacitor.Plugins.RehearsalNative;
    const requestId = crypto.randomUUID();
    const start = performance.now();
    const pending = api.request({ path: "/models", requestId }).then(
      () => "completed",
      () => "cancelled",
    );
    await api.cancelRequest({ requestId });
    return { result: await pending, ms: performance.now() - start };
  });
  if (report.cancel.result !== "cancelled")
    throw new Error("Native cancellation was not observed.");
  pass("native-request-cancelled", report.cancel);
  await writeFile(
    "artifacts/audit-v3/samsung-v3.png",
    execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
      timeout: 15000,
    }),
  );
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.providerError = (
    await page
      .locator(".error")
      .allTextContents()
      .catch(() => [])
  ).join(" ");
  report.error = error.message;
  throw error;
} finally {
  if (page.isClosed()) {
    await browser.close().catch(() => undefined);
    sh("shell", "am", "start", "-W", "-n", "com.artik.rehearsal/.MainActivity");
    const currentPid = sh("shell", "pidof", "com.artik.rehearsal").split(
      " ",
    )[0];
    sh(
      "forward",
      "tcp:9232",
      `localabstract:webview_devtools_remote_${currentPid}`,
    );
    browser = await chromium.connectOverCDP("http://127.0.0.1:9232", {
      timeout: 15000,
    });
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((page) => page.url().startsWith("https://localhost"));
  }
  await page
    .evaluate((value) => {
      value === null
        ? localStorage.removeItem("rehearsal-settings")
        : localStorage.setItem("rehearsal-settings", value);
    }, settings)
    .catch(() => undefined);
  await page.goto("https://localhost/#home").catch(() => undefined);
  await page.reload().catch(() => undefined);
  report.settingsRestored =
    (await page
      .evaluate(() => localStorage.getItem("rehearsal-settings"))
      .catch(() => undefined)) === settings;
  await writeFile(
    "artifacts/audit-v3/device-live.json",
    JSON.stringify(report, null, 2),
  );
  await writeFile(
    `artifacts/audit-v3/device-live-${model.replace(/[^a-zA-Z0-9.-]/g, "_")}.json`,
    JSON.stringify(report, null, 2),
  );
  await browser.close();
  sh("forward", "--remove", "tcp:9232");
}
