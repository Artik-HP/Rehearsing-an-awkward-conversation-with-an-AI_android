// Read-only fingerprint of every user store, including Blob bytes. No record text leaves the WebView.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const serial = process.env.ANDROID_SERIAL;
const label = process.argv[2];
const snapshotDir = process.env.REHEARSAL_DEVICE_SNAPSHOT_DIR || "artifacts/audit-v3";
if (!serial || !["before", "after"].includes(label))
  throw new Error("ANDROID_SERIAL is required; argument: before or after.");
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
const port = "tcp:9231";
sh("forward", port, `localabstract:webview_devtools_remote_${pid}`);
let browser;
try {
  for (let i = 0; i < 10; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9231", {
        timeout: 1500,
      });
      break;
    } catch (e) {
      if (i === 9) throw e;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  const page = browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((page) => page.url().startsWith("https://localhost"));
  if (!page) throw new Error("Application WebView unavailable");
  const data = await page.evaluate(async () => {
    const hash = async (value) =>
      Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            typeof value === "string" ? new TextEncoder().encode(value) : value,
          ),
        ),
      )
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    const canonical = async (value) => {
      if (value instanceof Blob)
        return {
          $blob: await hash(await value.arrayBuffer()),
          size: value.size,
          type: value.type,
        };
      if (Array.isArray(value)) return Promise.all(value.map(canonical));
      if (value && typeof value === "object") {
        const result = {};
        for (const key of Object.keys(value).sort())
          result[key] = await canonical(value[key]);
        return result;
      }
      return value;
    };
    const draftFingerprint = async (stored) => {
      if (!stored || !Array.isArray(stored.messages)) return undefined;
      const { format, facts, records, ...draft } = stored;
      if (format === 2) {
        const unpack = (messages) => messages.map((message) => {
          const snapshot = message.memorySnapshot;
          if (!snapshot) return message;
          return {
            ...message,
            memorySnapshot: {
              ...snapshot,
              facts: snapshot.facts.map((index) => facts[index]),
              records: snapshot.records?.map((index) => records[index]),
            },
          };
        });
        draft.messages = unpack(draft.messages);
        draft.branches = draft.branches?.map((branch) => ({ ...branch, messages: unpack(branch.messages) }));
      }
      const pending = draft.mode === "ai" && draft.messages.at(-1)?.role === "user" ? draft.messages.pop() : undefined;
      draft.input ??= pending?.content;
      draft.id ??= "00000000-0000-4000-8000-000000000001";
      draft.branchId ??= draft.id;
      return await hash(JSON.stringify(await canonical(draft)));
    };
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("rehearsal-local");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    const stores = {};
    let draftFingerprints = [];
    try {
      for (const name of Array.from(db.objectStoreNames)) {
        const rows = await new Promise((resolve, reject) => {
          const get = db.transaction(name).objectStore(name).getAll();
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        });
        stores[name] = {
          count: rows.length,
          sha256: await hash(JSON.stringify(await canonical(rows))),
        };
        if (name === "drafts") {
          draftFingerprints = (await Promise.all(rows.map((row) => draftFingerprint(row.data)))).filter(Boolean);
        }
      }
    } finally {
      db.close();
    }
    const settings = localStorage.getItem("rehearsal-settings") ?? "";
    const legacyDraft = localStorage.getItem("rehearsal-draft") ?? "";
    let legacyDraftFingerprint;
    try { legacyDraftFingerprint = await draftFingerprint(JSON.parse(legacyDraft || "null")); }
    catch { /* Retain the raw hash when a legacy record does not decode. */ }
    const legacy = JSON.parse(settings || "{}");
    delete legacy.trainingMode;
    delete legacy.scenarioMemoryEnabled;
    return {
      databaseVersion: db.version,
      stores,
      settingsHash: await hash(settings),
      draftHash: await hash(legacyDraft),
      draftFingerprints,
      legacyDraftFingerprint,
      legacySettingsHash: await hash(JSON.stringify(legacy)),
      // 4.0: поля, которые новая версия дописывает при первом запуске. Без них строка
      // настроек должна побайтно совпасть с прежней — значит, значения владельца не тронуты.
      additiveStrippedHash: await (async () => {
        const v = JSON.parse(settings || "{}");
        for (const k of ["retentionDays", "personalized"]) delete v[k];
        return hash(JSON.stringify(v));
      })(),
      keyConfigured: (
        await window.Capacitor.Plugins.RehearsalNative.keyStatus()
      ).configured,
    };
  });
  const result = {
    date: new Date().toISOString(),
    version: sh("shell", "dumpsys", "package", "com.artik.rehearsal").match(
      /versionName=(\S+)/,
    )?.[1],
    ...data,
  };
  if (label === "after") {
    const before = JSON.parse(
      await readFile(join(snapshotDir, "device-before.json"), "utf8"),
    );
    result.preserved = Object.entries(before.stores).every(
      ([name, value]) =>
        JSON.stringify(value) === JSON.stringify(data.stores[name]),
    );
    result.settingsPreserved =
      before.settingsHash === data.settingsHash ||
      before.settingsHash === data.legacySettingsHash ||
      before.settingsHash === data.additiveStrippedHash;
    result.settingsMigrationAdditive =
      before.settingsHash !== data.settingsHash && result.settingsPreserved;
    result.keyStatePreserved = before.keyConfigured === data.keyConfigured;
    result.draftPreserved = before.draftHash === undefined || before.draftHash === data.draftHash ||
      (!!before.legacyDraftFingerprint && data.draftFingerprints.includes(before.legacyDraftFingerprint));
  }
  await mkdir(snapshotDir, { recursive: true });
  await writeFile(
    join(snapshotDir, `device-${label}.json`),
    JSON.stringify(result, null, 2),
  );
  console.log(
    JSON.stringify({
      label,
      version: result.version,
      databaseVersion: result.databaseVersion,
      counts: Object.fromEntries(
        Object.entries(result.stores).map(([name, value]) => [
          name,
          value.count,
        ]),
      ),
      preserved: result.preserved,
      settingsPreserved: result.settingsPreserved,
      draftPreserved: result.draftPreserved,
      keyConfigured: result.keyConfigured,
    }),
  );
  if (
    label === "after" &&
    (!result.preserved ||
      !result.settingsPreserved ||
      !result.keyStatePreserved || !result.draftPreserved)
  )
    throw new Error(
      "Device preservation check failed; investigate without clearing data.",
    );
} finally {
  await browser?.close();
  sh("forward", "--remove", port);
}
