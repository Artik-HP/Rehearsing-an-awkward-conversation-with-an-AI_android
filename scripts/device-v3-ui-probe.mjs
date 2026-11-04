// Только чтение: открывает каталог и эталонный ScenarioV3, ничего не отправляет и не сохраняет.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
const serial = process.env.ANDROID_SERIAL;
if (!serial) throw new Error("ANDROID_SERIAL is required");
const adb = fileURLToPath(new URL("../.tools/android-sdk/platform-tools/adb.exe", import.meta.url));
const sh = (...a) => execFileSync(adb, ["-s", serial, ...a], { encoding: "utf8", timeout: 20000 }).trim();
sh("shell", "am", "start", "-W", "-n", "com.artik.rehearsal/.MainActivity");
const pid = sh("shell", "pidof", "com.artik.rehearsal").split(" ")[0];
sh("forward", "tcp:9232", `localabstract:webview_devtools_remote_${pid}`);
let browser;
for (let i = 0; i < 20 && !browser; i++)
  browser = await chromium.connectOverCDP("http://127.0.0.1:9232", { timeout: 1500 }).catch(() => new Promise((r) => setTimeout(() => r(undefined), 500)));
try {
  let page;
  for (let i = 0; i < 20 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith("https://localhost"));
    if (!page) await new Promise((r) => setTimeout(r, 500));
  }
  if (!page) throw new Error("Application WebView unavailable");
  await page.evaluate(() => (location.hash = "#catalog"));
  await page.getByLabel("Поиск сценариев").fill("отменяет выходные");
  const t0 = Date.now();
  await page.getByRole("heading", { name: "Партнёр снова отменяет выходные ради работы" }).click();
  await page.getByText("Роли, границы и что для вас важно").click();
  const opened = Date.now() - t0;
  const text = await page.locator(".context-card").innerText();
  const openings = await page.locator(".reply-choices > *").count();
  await page.screenshot({ path: "artifacts/audit-v3/device-v3-scenario.png" });
  await page.evaluate(() => (location.hash = "#catalog"));
  await page.getByLabel("Поиск сценариев").fill("Отношения 3.0");
  await page.locator(".scenario-card").first().waitFor();
  const batchCards = await page.locator(".scenario-card").count();
  await page.locator(".scenario-card").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: "artifacts/audit-v3/device-v3-catalog.png" });
  const result = {
    opened: true,
    openMs: opened,
    hasRoles: /Граница:/.test(text),
    hiddenLeak: /сокращени/i.test(text),
    replyChoices: openings,
    batchCards,
  };
  console.log(JSON.stringify(result));
  await page.evaluate(() => (location.hash = "#home"));
} finally {
  await browser?.close();
  sh("forward", "--remove", "tcp:9232");
}
