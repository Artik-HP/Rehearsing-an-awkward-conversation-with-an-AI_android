import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_VERSION, versionLabel } from "../../src/lib/app-version";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

describe("версия программы", () => {
  it("интерфейс показывает версию из package.json", () => {
    expect(APP_VERSION).toBe(pkg.version);
    expect(versionLabel()).toBe(`Версия ${pkg.version}`);
  });
  it("Android берёт тот же номер из package.json, versionCode растёт", () => {
    const gradle = readFileSync("android/app/build.gradle", "utf8");
    expect(gradle).toMatch(/file\('\.\.\/\.\.\/package\.json'\)/);
    expect(gradle).toMatch(/versionName appVersion/);
    const [major, minor, patch] = pkg.version.split("-")[0].split(".").map(Number);
    expect(major * 10000 + minor * 100 + patch).toBeGreaterThan(6);
  });
});
