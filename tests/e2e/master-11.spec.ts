import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { makeCustomScenario } from "../../src/domain/engine";
import { packDraft } from "../../src/lib/draft";
import { currentDraft } from "./local-drafts";

const say = async (page: Page, text: string) => {
  await page.getByLabel("Своя реплика", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
};
const finish = async (page: Page) => {
  await page.getByRole("button", { name: "Завершить и посмотреть разбор", exact: true }).click();
  await expect(page.getByText("Результат сохранён на устройстве.")).toBeVisible();
};

test("11.0: подготовка, цитата, повтор, сравнение и памятка при отключённой сети", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Подготовить разговор", exact: true }).click();
  await expect(page.getByLabel("Ситуация из каталога").locator("option")).toHaveCount(11);
  await page.getByLabel("Какого результата вы хотите?").fill("Согласовать приоритет двух задач");
  await page.getByRole("button", { name: "Начать со своей фразы" }).click();
  const condition = "Смогу взять задачу, если перенесём срок отчёта.";
  await say(page, condition);
  await expect(page.getByText(/Я услышал условие/)).toBeVisible();
  await finish(page);
  await page.getByRole("button", { name: /Вы обозначили условие · открыть реплику/ }).click();
  await expect(page.locator(".message.user")).toBeFocused();
  await page.getByRole("button", { name: "Попробовать другую формулировку" }).click();
  await say(page, "Что нужно сделать в первую очередь?");
  await expect(page.getByText(/Новую задачу ждут сегодня/)).toBeVisible();
  await finish(page);
  await expect(page.getByText(/На развилке изменился приём/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Вариант 1", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Взять свою реплику в памятку" }).click();
  await expect(page.getByLabel("Первая фраза")).toHaveValue("Что нужно сделать в первую очередь?");
  await page.getByLabel("Следующий шаг").fill("Подтвердить приоритет на общем созвоне.");
  await page.getByRole("button", { name: "Сохранить памятку" }).click();
  await expect(page.getByText(/Памятка в разделе/)).toBeVisible();
  await page.getByRole("button", { name: "Открыть вариант 1" }).click();
  await expect(page.locator(".message.user")).toContainText(condition);
  await finish(page);
  await page.getByRole("button", { name: "Потренировать условное предложение в другой ситуации" }).click();
  await expect(page.getByRole("heading", { name: "Партнёр снова отменяет выходные ради работы", exact: true })).toBeVisible();
  await say(page, "Могу поменять планы, если мы выберем другое время.");
  await finish(page);
  await expect(page.getByText("Условие было обозначено в предыдущей тренировке: да. В этой: да.")).toBeVisible();
  await page.goto("/#progress");
  await page.locator("summary").filter({ hasText: "Обсудить перегрузку задачами" }).click();
  await expect(page.getByText(/Подтвердить приоритет на общем созвоне/)).toBeVisible();
});

test("11.0: 300 ходов после перезапуска, поиск и повтор раннего эпизода", async ({ page }) => {
  const scenario = makeCustomScenario("Длинная история", "Два коллеги готовятся к встрече.", "Выбрать порядок вопросов", "Коллега");
  const history = Array.from({ length: 300 }, (_, index) => ([
    { role: "user" as const, id: `early-user-${index}`, content: index === 0 ? "Порядок определим после проверки протокола." : `Продолжаю обсуждение, ход ${index + 1}.` },
    { role: "assistant" as const, id: `early-reply-${index}`, content: `Ответ собеседника, ход ${index + 1}.` },
  ])).flat();
  await page.goto("/manifest.webmanifest");
  await page.evaluate((packed) => localStorage.setItem("rehearsal-draft", JSON.stringify(packed)), packDraft({
    id: "9de39263-c7b4-456d-9252-c69ce3bcff95",
    scenario, messages: [{ role: "assistant", content: "Готов обсудить повестку." }, ...history], mode: "offline", difficulty: "medium",
    date: "2026-11-16T12:00:00Z", input: "Проверим последний вопрос.",
  }));
  await page.goto("/");
  const draft = page.getByRole("region", { name: "Незавершённая репетиция" });
  await expect(draft).toContainText("реплик: 300");
  await page.reload();
  await draft.getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveValue("Проверим последний вопрос.");
  await expect(page.locator(".message")).toHaveCount(80);
  await page.getByLabel("Поиск по разговору").fill("после проверки протокола");
  await page.getByRole("button", { name: "Порядок определим после проверки протокола.", exact: true }).click();
  await expect(page.locator("#msg-1")).toBeFocused();
  await page.getByRole("button", { name: "Повторить эпизод 2", exact: true }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveValue("Порядок определим после проверки протокола.");
  await expect(page.getByText("Ответ собеседника, ход 300.", { exact: true })).toHaveCount(0);
});

test("11.0: разные черновики, удаление одного и восстановление двух форматов", async ({ page }) => {
  const original = makeCustomScenario("Старый разговор", "Два коллеги обсуждают время встречи.", "Согласовать время", "Коллега");
  const draft = {
    scenario: original, messages: [{ role: "assistant" as const, content: "Есть минутка обсудить время?" }],
    difficulty: "medium" as const, mode: "offline" as const, date: "2026-11-10T12:00:00Z",
    input: "Могу поговорить после обеда.",
  };
  await page.goto("/manifest.webmanifest");
  await page.evaluate((draft) => localStorage.setItem("rehearsal-draft", JSON.stringify(draft)), draft);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toContainText(original.title);
  expect(await page.evaluate(() => localStorage.getItem("rehearsal-draft"))).toBeNull();
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByLabel("Своя реплика", { exact: true }).fill("Новый самостоятельный черновик.");
  await expect.poll(async () => (await currentDraft(page))?.input).toBe("Новый самостоятельный черновик.");
  await page.goto("/#home");
  await page.getByText("Другие черновики (1)", { exact: true }).click();
  await page.getByRole("button", { name: "Продолжить «Старый разговор»", exact: true }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveValue(draft.input);
  await page.goto("/#home");
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toContainText("Отказать в бесплатной работе");
  await page.getByRole("button", { name: "Удалить черновик", exact: true }).click();
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toContainText(original.title);
  await page.evaluate((packed) => localStorage.setItem("rehearsal-draft", JSON.stringify(packed)), packDraft({
    ...draft, id: "720e4bf1-7286-41ab-8cf4-1ed26d041fce", date: "2026-11-11T12:00:00Z", scenario: { ...original, title: "Сжатый черновик" },
  }));
  await page.reload();
  const latest = page.getByRole("region", { name: "Незавершённая репетиция" });
  await expect(latest).toContainText("Сжатый черновик");
  await latest.getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveValue(draft.input);
  expect(await page.evaluate(() => localStorage.getItem("rehearsal-draft"))).toBeNull();
});

test("11.0: сбой переноса сохраняет исходник, повтор переносит ровно один черновик", async ({ page }) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === "drafts" && sessionStorage.getItem("blocked-migration")) throw new DOMException("Synthetic storage failure", "QuotaExceededError");
      return add.apply(this, args);
    };
  });
  await page.goto("/manifest.webmanifest");
  const scenario = makeCustomScenario("Восстановление черновика", "Два коллеги обсуждают время встречи.", "Согласовать время", "Коллега");
  await page.evaluate((scenario) => {
    sessionStorage.setItem("blocked-migration", "true");
    localStorage.setItem("rehearsal-draft", JSON.stringify({
      scenario, messages: [], input: "Есть вопрос про время.", difficulty: "medium", date: new Date().toISOString(), mode: "offline",
    }));
  }, scenario);
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Не удалось загрузить черновики");
  expect(await page.evaluate(() => localStorage.getItem("rehearsal-draft"))).not.toBeNull();
  await page.evaluate(() => sessionStorage.removeItem("blocked-migration"));
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toContainText(scenario.title);
  await page.reload();
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toContainText(scenario.title);
  await expect(page.getByText(/Другие черновики/)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("rehearsal-draft"))).toBeNull();
});

test("11.0: отзыв памяти сохраняет исходную цитату локально и исключает её из облака после перезапуска", async ({ page }) => {
  const payloads: unknown[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { text: "Понял, давай обсудим дальше.", data: { reply: "Понял, давай обсудим дальше." }, chargedCost: 0 } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByLabel("Формат", { exact: true }).selectOption("ai");
  const consent = page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true });
  await consent.check();
  await say(page, "Я боюсь высоты.");
  const editor = page.getByLabel(/Исправить пункт памяти/).filter({ hasText: "Пользователь боится высоты" });
  await expect(editor).toHaveCount(1);
  await page.locator(".memory-panel summary").filter({ hasText: "Источник" }).click();
  await page.getByRole("button", { name: "Открыть реплику", exact: true }).click();
  await expect(page.locator(".message.user")).toBeFocused();
  const item = page.locator(".memory-panel li").filter({ has: editor });
  await item.getByRole("button", { name: /Удалить факт/ }).click();
  await expect(editor).toHaveCount(0);
  await page.goto("/#home");
  await page.reload();
  await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page.locator(".message.user")).toContainText("Я боюсь высоты.");
  await consent.check();
  await say(page, "Можно вернуться к тому разговору?");
  await expect.poll(() => payloads.length).toBe(2);
  expect(JSON.stringify(payloads[1])).not.toMatch(/боюсь высоты|боится высоты/u);
});
