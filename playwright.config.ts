import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:4173",
    // 5.1: обучение при первом запуске помечено пройденным; само обучение проверяет отдельный тест.
    storageState: "tests/e2e/onboarded.json",
    channel: "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
      ],
    },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    {
      name: "samsung-mobile-layout",
      use: { ...devices["Galaxy S9+"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    // Сборка перед каждым запуском: иначе vite preview отдаёт старую dist и E2E проверяет
    // не тот код (7.0.1: тест версии поймал сборку 7.0.0). Уже запущенный сервер не переиспользуется.
    command: "npm run build && npm run preview",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
    timeout: 180000,
  },
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/e2e-summary.json" }],
  ],
});
