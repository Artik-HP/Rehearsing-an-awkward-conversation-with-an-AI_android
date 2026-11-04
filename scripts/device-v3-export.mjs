// Exercise Activity saved state with a large synthetic export, then cancel the system picker.
// No user recording is read and no document is saved.
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const serial = process.env.ANDROID_SERIAL;
if (!serial) throw new Error("ANDROID_SERIAL required");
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
sh("forward", "tcp:9234", `localabstract:webview_devtools_remote_${pid}`);
let browser;
const report = {
  date: new Date().toISOString(),
  syntheticBytes: 512 * 1024,
  documentSaved: false,
};
try {
  browser = await chromium.connectOverCDP("http://127.0.0.1:9234", {
    timeout: 15000,
  });
  const page = browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((page) => page.url().startsWith("https://localhost"));
  await page.evaluate(() => {
    window.__auditExport = { status: "pending" };
    void window.Capacitor.Plugins.RehearsalNative.exportFile({
      filename: "rehearsal-audit-synthetic.txt",
      mimeType: "text/plain",
      base64: btoa("x".repeat(512 * 1024)),
    }).then(
      () => (window.__auditExport = { status: "saved" }),
      (error) =>
        (window.__auditExport = {
          status: "cancelled",
          message: error.message,
        }),
    );
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  report.pickerOpened = /documentsui|DocumentsUI/.test(
    sh("shell", "dumpsys", "activity", "activities")
      .split("\n")
      .filter((line) => /topResumedActivity/.test(line))
      .join(" "),
  );
  if (!report.pickerOpened)
    throw new Error("System document picker did not become active.");
  sh("shell", "input", "keyevent", "4");
  await new Promise((resolve) => setTimeout(resolve, 700));
  let result = await page.evaluate(() => window.__auditExport);
  if (result.status === "pending") {
    sh("shell", "input", "keyevent", "4");
    await new Promise((resolve) => setTimeout(resolve, 700));
    result = await page.evaluate(() => window.__auditExport);
  }
  report.result = result;
  report.processSurvived =
    sh("shell", "pidof", "com.artik.rehearsal").split(" ")[0] === pid;
  report.temporaryExportsRemaining = sh('shell','run-as','com.artik.rehearsal','ls','-1','cache')
    .split('\n').filter(name=>/^rehearsal-export-.*\.tmp$/.test(name.trim())).length;
  if (
    result.status !== "cancelled" ||
    !report.processSurvived ||
    report.temporaryExportsRemaining !== 0
  )
    throw new Error("Large export cancellation or cleanup failed.");
  report.status = "PASS";
  console.log(JSON.stringify(report));
} catch (error) {
  report.status = "FAIL";
  report.error = error.message;
  throw error;
} finally {
  await writeFile(
    "artifacts/audit-v3/device-export.json",
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
  sh("forward", "--remove", "tcp:9234");
}
