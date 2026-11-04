// Живая проверка версии 2.0 на подключённом Android-устройстве.
// Запуск: ANDROID_SERIAL=<serial> node scripts/device-v2-check.mjs
// Приложение должно быть установлено и открыто. Скрипт управляет WebView через
// Chrome DevTools Protocol (только debug-сборка), сетевые ИИ-запросы не выполняет.
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";

const adb = fileURLToPath(new URL("../.tools/android-sdk/platform-tools/adb.exe", import.meta.url));
const serial = process.env.ANDROID_SERIAL;
if (!serial) throw new Error("Укажите ANDROID_SERIAL.");
const sh = (...args) =>
  execFileSync(adb, ["-s", serial, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 20000 }).trim();
const out = "artifacts/android/v2";
await mkdir(out, { recursive: true });
const shot = async (name) =>
  writeFile(`${out}/${name}.png`, execFileSync(adb, ["-s", serial, "exec-out", "screencap", "-p"], { timeout: 15000 }));
const report = {
  date: new Date().toISOString(),
  model: sh("shell", "getprop", "ro.product.model"),
  android: sh("shell", "getprop", "ro.build.version.release"),
  version: sh("shell", "dumpsys", "package", "com.artik.rehearsal").match(/versionName=(\S+)/)?.[1],
  steps: [],
};
const pass = (step, details = {}) => {
  report.steps.push({ step, status: "PASS", ...details });
  console.log(`PASS ${step}`, Object.keys(details).length ? JSON.stringify(details) : "");
};
const pid = sh("shell", "pidof", "com.artik.rehearsal").split(" ")[0];
if (!pid) throw new Error("Откройте приложение на телефоне.");
sh("forward", "tcp:9224", `localabstract:webview_devtools_remote_${pid}`);
let browser;
for (let i = 0; i < 10; i++) {
  try {
    browser = await chromium.connectOverCDP("http://127.0.0.1:9224", { timeout: 2000 });
    break;
  } catch (e) {
    if (i === 9) throw e;
    await new Promise((r) => setTimeout(r, 500));
  }
}
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith("https://localhost"));
if (!page) throw new Error("WebView приложения не найден.");
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
// Проверка идёт в реальном приложении владельца: настройки сохраняются и восстанавливаются,
// а приватный режим не даёт тестовым разговорам попасть в историю.
const savedSettings = await page.evaluate(() => localStorage.getItem("rehearsal-settings"));
const ownerSettings = (() => {
  try {
    return JSON.parse(savedSettings ?? "{}");
  } catch {
    return {};
  }
})();
report.ownerSettingsSnapshot = {
  preferAI: ownerSettings.preferAI ?? false,
  pauseBeforeReply: ownerSettings.pauseBeforeReply ?? false,
  privateMode: ownerSettings.privateMode ?? false,
};
report.keyConfigured = (await page.evaluate(() => window.Capacitor.Plugins.RehearsalNative.keyStatus())).configured;
await page.evaluate((s) => {
  localStorage.setItem(
    "rehearsal-settings",
    JSON.stringify({ ...s, privateMode: true, preferAI: false, pauseBeforeReply: false, hints: true, showState: true, voiceReplies: false, handsFree: false, model: "anthropic/claude-haiku-5.5" }),
  );
}, ownerSettings);
report.ownerModel = ownerSettings.model || "(по умолчанию)";
// Настройки читаются при запуске приложения — нужна полная перезагрузка.
await page.reload();
try {
  await page.goto("https://localhost/#home");
  await expect(page.getByText("разработчик Artik_HP", { exact: true })).toBeVisible();
  const startMs = Date.now();
  await page.goto("https://localhost/#catalog");
  await expect(page.getByText(/1[89]\d ситуаци/)).toBeVisible();
  pass("catalog-182", { ms: Date.now() - startMs, overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth) });
  await shot("01-catalog");

  // Автономная репетиция с выбором реакции и свободным ответом.
  await page.getByLabel("Поиск сценариев").fill("не хватает внимания");
  await page.getByRole("heading", { name: "Сказать, что не хватает внимания" }).click();
  await expect(page.locator(".message.assistant").first()).toContainText("задумчивый");
  await page.getByLabel("Сложность").selectOption("emotional");
  await page.getByLabel("Реакция собеседника").selectOption("guilt");
  await shot("02-rehearsal-setup");
  await page.getByRole("button", { name: /Мне не хватает твоего внимания/ }).first().click();
  await expect(page.locator(".message.assistant").nth(1)).toContainText("плохой партнёр");
  await expect(page.locator(".state-panel")).toBeVisible();
  pass("offline-guilt-branch-and-state-panel");
  await page.getByLabel("Своя реплика").fill("Я понимаю, что ты много работаешь. Предлагаю ужинать без телефонов.");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await expect(page.locator(".message.user")).toHaveCount(2);
  pass("free-text-reply", { lastReply: (await page.locator(".message.assistant").last().innerText()).slice(0, 80) });
  await shot("03-dialogue");
  // Вернуться к моменту и сказать по-другому.
  await page.getByRole("button", { name: "Повторить эпизод 2", exact: true }).click();
  await page.getByLabel("Своя реплика").fill("Ты вечно в телефоне, меня это достало!");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await expect(page.getByText("Ещё один разговор стал понятнее")).toBeVisible();
  await expect(page.getByText("Наблюдаемые факты")).toBeVisible();
  await expect(page.getByText("Один разговор — несколько исходов")).toBeVisible();
  pass("analysis-facts-interpretations-and-outcomes");
  await shot("04-analysis");

  // Режим «Врач»: список вопросов и памятка.
  await page.goto("https://localhost/#modes");
  await page.getByRole("tab", { name: "Врач" }).click();
  await page.getByLabel("Причина обращения").selectOption("Побочные эффекты");
  await page.getByLabel("Новый вопрос врачу").fill("Какие побочные эффекты встречаются чаще всего?");
  await page.getByRole("button", { name: "Добавить вопрос" }).click();
  await page.getByRole("button", { name: "Начать репетицию приёма" }).click();
  await expect(page.getByText("Мой список вопросов врачу")).toBeVisible();
  await page.getByLabel("Своя реплика").fill("Подскажите, какие побочные эффекты встречаются чаще всего?");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await expect(page.getByText("Памятка на настоящий приём")).toBeVisible();
  await expect(page.locator(".memo pre")).toContainText("✓ Какие побочные");
  pass("doctor-mode-questions-and-memo");
  await shot("05-doctor-memo");

  // Режим «Сказать нет» с собственной просьбой.
  await page.goto("https://localhost/#modes");
  await page.getByRole("tab", { name: "Сказать нет" }).click();
  await page.getByLabel("Что вас просят сделать").fill("одолжить машину на выходные");
  await page.getByRole("button", { name: "Начать тренировку отказа" }).click();
  await expect(page.locator(".message.assistant").first()).toContainText("одолжить машину на выходные");
  await page.getByRole("button", { name: /^Нет, я не смогу одолжить/ }).click();
  await expect(page.locator(".message.assistant")).toHaveCount(2);
  pass("refusal-mode", { reaction: (await page.locator(".message.assistant").nth(1).innerText()).slice(0, 80) });
  await shot("05b-refusal");

  // Стресс-тест: пять реплик давления подряд.
  await page.goto("https://localhost/#drills");
  await page.getByRole("tab", { name: "Стресс-тест" }).click();
  for (let i = 0; i < 5; i++) {
    await page.getByLabel("Ответ в стресс-тесте").fill("Я понимаю тебя. Мой ответ остаётся прежним.");
    await page.getByRole("button", { name: "Ответить в стресс-тесте" }).click();
  }
  await expect(page.getByText("Позиция сохранена в 5 из 5 ответов.")).toBeVisible();
  pass("stress-test");
  await shot("05c-stress");

  // Прогресс и сохранённые попытки.
  await page.goto("https://localhost/#progress");
  await expect(page.getByRole("heading", { name: "Мой прогресс" })).toBeVisible();
  await expect(page.getByText(/Завершённые разговоры: \d+/)).toBeVisible();
  pass("progress-page");
  await shot("06-progress");

  // Голос: проверка локальных служб через нативный мост.
  const speech = await page.evaluate(() => window.Capacitor.Plugins.RehearsalNative.speechStatus());
  pass("native-speech-status", speech);
  if (speech.tts) {
    await page.evaluate(() => window.Capacitor.Plugins.RehearsalNative.speak({ text: "Проверка локального голоса.", rate: 1 }));
    pass("native-local-tts-speak");
  }
  if (speech.onDeviceRecognition) {
    // Без речи у микрофона локальный распознаватель должен завершиться понятной ошибкой,
    // а не зависнуть и не уйти в облако.
    // Два запуска подряд: второй не должен получить запоздалое событие первого сеанса.
    const attempts = [];
    for (let i = 0; i < 2; i++) {
      const started = Date.now();
      const recognition = await page.evaluate(() =>
        Promise.race([
          window.Capacitor.Plugins.RehearsalNative.recognize().then(
            (r) => ({ ok: true, text: r.text }),
            (e) => ({ ok: false, message: String(e?.message ?? e) }),
          ),
          new Promise((r) => setTimeout(() => r({ ok: false, message: "timeout" }), 20000)),
        ]),
      );
      attempts.push({ ...recognition, ms: Date.now() - started });
      if (recognition.message === "timeout") throw new Error("Локальное распознавание не ответило за 20 секунд");
      if (/код 11|занята/.test(recognition.message ?? "")) throw new Error(`Сеанс ${i + 1} получил чужое событие: ${recognition.message}`);
    }
    pass("native-on-device-recognition-twice", { attempts });
  }
  // Живой ИИ-режим на телефоне — только если владелец сам подключил ключ (ключ не вводится скриптом).
  if (report.keyConfigured) {
    await page.goto("https://localhost/#catalog");
    await page.getByLabel("Поиск сценариев").fill("не хватает внимания");
    await page.getByRole("heading", { name: "Сказать, что не хватает внимания" }).click();
    await page.getByLabel("Формат", { exact: true }).selectOption("ai");
    await page.getByLabel("Согласен отправлять текст этой репетиции").check();
    const t0 = Date.now();
    await page.getByLabel("Своя реплика").fill("Мне правда не хватает наших вечеров. Давай договоримся ужинать без телефонов.");
    await page.getByRole("button", { name: "Отправить реплику" }).click();
    await expect(page.locator(".message.assistant").nth(1)).toBeVisible({ timeout: 90000 });
    const aiReply = await page.locator(".message.assistant").nth(1).innerText();
    pass("phone-ai-dialogue", { ms: Date.now() - t0, reply: aiReply.slice(0, 120) });
    await page.getByRole("button", { name: "Варианты ответа от ИИ" }).click();
    await expect(page.locator(".ai-suggestions .choice-row").first()).toBeVisible({ timeout: 90000 });
    pass("phone-ai-suggestions", { count: await page.locator(".ai-suggestions .choice-row").count() });
    await shot("08-phone-ai");
    report.aiCostShown = await page.locator(".micro-copy", { hasText: "Учтённая стоимость" }).innerText().catch(() => "");
  }
  await page.goto("https://localhost/#settings");
  await expect(page.getByRole("heading", { name: "Тренировка и голос" })).toBeVisible();
  await shot("07-settings");
  if (errors.length) throw new Error(`Ошибки страницы: ${errors.join(" | ")}`);
  pass("no-page-errors");
} finally {
  // Возвращаем настройки владельца в точности как были.
  await page
    .evaluate((s) => (s === null ? localStorage.removeItem("rehearsal-settings") : localStorage.setItem("rehearsal-settings", s)), savedSettings)
    .catch(() => undefined);
  await page.goto("https://localhost/#home").catch(() => undefined);
  await page.reload().catch(() => undefined);
  report.settingsRestored =
    (await page.evaluate(() => localStorage.getItem("rehearsal-settings")).catch(() => "?")) === savedSettings;
  await writeFile(`${out}/report.json`, JSON.stringify(report, null, 2));
  await browser.close().catch(() => undefined);
  try {
    sh("forward", "--remove", "tcp:9224");
  } catch {
    /* порт уже освобождён */
  }
}
