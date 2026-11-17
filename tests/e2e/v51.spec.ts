import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

test("5.1: свой разговор за минуту — пять полей и сразу диалог", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Создать свой разговор" }).first().click();
  await page.getByRole("button", { name: "Хочу пригласить на свидание" }).click();
  await expect(page.getByLabel("Какая ситуация?")).toHaveValue(/Хочу пригласить её на кофе/);
  await page.getByLabel("Какой собеседник?").selectOption("Застенчивый");
  await page.getByRole("checkbox", { name: /Сохранить в «Мои разговоры»/ }).check();
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toBeVisible();
  await expect(page.getByText(/Девушка, которая мне нравится/).first()).toBeVisible();
  await page.goto("/#create");
  await expect(page.getByRole("heading", { name: "Мои разговоры" })).toBeVisible();
  await expect(page.getByText("Девушка, которая мне нравится: Предложить встретиться").first()).toBeVisible();
  await page.getByRole("button", { name: /^Удалить: Девушка/ }).click();
  await page.getByRole("button", { name: "Да, удалить навсегда" }).click();
  await expect(page.getByText(/Пока пусто/)).toBeVisible();
});

test("5.1: интимная цель без совершеннолетия не запускается", async ({ page }) => {
  await page.goto("/#create");
  await page.getByLabel("Чего я хочу добиться?").selectOption("Обсудить интимный вопрос");
  await page.getByLabel("Какая ситуация?").fill("Хочу обсудить с партнёршей наши желания и границы.");
  await page.locator("summary", { hasText: "Дополнительные настройки" }).click();
  await page.getByLabel("Возраст собеседника").fill("16");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("18+");
});

test("5.1: подсказка ⓘ открывается касанием, не ставит галочку и ведёт в справку", async ({ page }) => {
  await page.goto("/#create");
  const tip = page.getByRole("button", { name: "Подсказка: Сложность разговора" });
  await tip.click();
  await expect(tip).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("dialog", { name: "Сложность разговора" })).toContainText("возражает");
  await page.keyboard.press("Escape");
  await expect(tip).toHaveAttribute("aria-expanded", "false");
  const save = page.getByRole("checkbox", { name: /Сохранить в «Мои разговоры»/ });
  await page.getByRole("button", { name: "Подсказка: Сохранить в «Мои разговоры»" }).click();
  await expect(save).not.toBeChecked();
  await page.getByRole("button", { name: "Подробнее в справке" }).click();
  await expect(page.getByRole("heading", { name: "Справка и руководство" })).toBeVisible();
  const article = page.locator("#guide-create");
  await article.getByRole("button", { name: "Объясни проще" }).click();
  await expect(article.locator(".simple")).toContainText("Нажмите «Создать свой разговор»");
});

test("5.1: обучение при первом запуске — пять шагов, показывается один раз", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4173/");
  await expect(page.getByText("Шаг 1 из 5")).toBeVisible();
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Начать", exact: true }).click();
  await page.reload();
  await expect(page.getByText(/Шаг \d из 5/)).toHaveCount(0);
  await context.close();
});

test("6.0: собеседование без диплома — форма и роль интервьюера в запросе", async ({ page }) => {
  const payloads: any[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { text: "Почему мы должны рассматривать вас без профильного образования?", data: { reply: "Почему мы должны рассматривать вас без профильного образования?", newFacts: [] }, model: "test/model", chargedCost: 0 } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Собеседование без диплома" }).click();
  await page.getByLabel("Что я умею?").fill("Node.js, PostgreSQL, Telegram-боты, деплой на VPS");
  await page.getByRole("button", { name: "Начать собеседование" }).click();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await page.getByLabel("Своя реплика", { exact: true }).fill("Здравствуйте! Готов показать свои проекты.");
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await expect(page.getByText(/без профильного образования/).first()).toBeVisible();
  expect(payloads[0].context.setup.mode).toBe("interview");
  expect(payloads[0].situation).toMatch(/HR-рекрутер/);
});

test("версия программы видна рядом с разработчиком, в настройках и справке", async ({ page }) => {
  const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
  await page.goto("/#settings");
  await expect(page.getByTestId("app-version")).toHaveText(version);
  await expect(page.getByText(/Репетиция · \d+\.\d+\.\d+/)).toHaveCount(0);
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  const about = await new AxeBuilder({ page }).include('[aria-label="О программе"]').withRules(["color-contrast"]).analyze();
  expect(about.violations).toEqual([]);
  await page.goto("/#help");
  await expect(page.getByText(new RegExp(`Версия ${version.replace(/\./g, "\.")} · сборка`))).toBeVisible();
  await page.goto("/");
  const credit = page.locator(".developer-credit");
  await expect(credit).toBeVisible();
  await expect(credit).toHaveText(`разработчик Artik_HP · Версия ${version}`);
  await page.goto("/#catalog");
  await expect(credit).toHaveText(`разработчик Artik_HP · Версия ${version}`);
});
