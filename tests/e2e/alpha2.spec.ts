import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from '@axe-core/playwright';
async function prepare(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Быстрая подготовка", exact: true })
    .click();
  await page.getByLabel("С кем разговор", { exact: true }).fill("Партнёр");
  await page
    .getByLabel("Ситуация для подготовки", { exact: true })
    .fill("Мы дважды перенесли встречу на этой неделе.");
  await page
    .getByLabel("Наблюдаемый факт", { exact: true })
    .fill("встречу дважды перенесли");
  await page
    .getByLabel("Цель подготовки", { exact: true })
    .fill("выбрать один свободный вечер");
  await page
    .getByLabel("Моя граница", { exact: true })
    .fill("Не обещать все вечера");
}
test("preparation timer pauses, retains the plan and opens a matching rehearsal", async ({
  page,
}) => {
  await page.clock.install();
  await prepare(page);
  await page.getByLabel("Время подготовки", { exact: true }).selectOption("2");
  await page
    .getByRole("button", { name: "Запустить таймер", exact: true })
    .click();
  await page.clock.runFor(2000);
  await expect(page.getByLabel("Осталось времени", { exact: true })).toHaveText(
    "1:58",
  );
  await page
    .getByRole("button", { name: "Пауза таймера", exact: true })
    .click();
  await page.clock.runFor(3000);
  await expect(page.getByLabel("Осталось времени", { exact: true })).toHaveText(
    "1:58",
  );
  await page.getByLabel("Время подготовки", { exact: true }).selectOption("10");
  await expect(page.getByLabel("Цель подготовки", { exact: true })).toHaveValue(
    "выбрать один свободный вечер",
  );
  await page
    .getByRole("button", { name: "Порепетировать по плану", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Разговор: Партнёр", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".context-card")).toContainText(
    "Не обещать все вечера",
  );
});
test("saving a sensitive preparation needs its own consent and does not duplicate the note", async ({
  page,
}) => {
  await prepare(page);
  await page.getByLabel("С кем разговор", { exact: true }).fill("Врач");
  await page
    .getByLabel("Ситуация для подготовки", { exact: true })
    .fill("Хочу обсудить диагноз с врачом и задать вопросы.");
  await expect(
    page.getByRole("button", { name: "Сохранить план", exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel(
      "Разрешаю сохранить чувствительные подробности этого плана на устройстве",
      { exact: true },
    )
    .check();
  await page
    .getByRole("button", { name: "Сохранить план", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("План сохранён");
  await page
    .getByRole("button", { name: "Сохранить план", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Закрыть подготовку", exact: true })
    .click();
  await page.goto("/#progress");
  await expect(
    page.locator("summary", { hasText: "Подготовка: Врач" }),
  ).toHaveCount(1);
});
test("perspective keeps evidence visible and saves a user disagreement separately", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/ai", async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body.mode);
    await route.fulfill({
      json:
        body.mode === "dialogue"
          ? {
              text: "Мне нужна пауза.",
              data: { reply: "Мне нужна пауза.", newFacts: [] },
              chargedCost: 0,
            }
          : {
              text: "Возможно, нужна передышка.",
              data: {
                summary: "Несколько возможных объяснений.",
                hypotheses: [
                  {
                    interpretation: "Возможно, ему нужна передышка.",
                    quote: "Мне нужна пауза.",
                    speaker: "assistant",
                    question: "Когда будет удобно продолжить?",
                  },
                  {interpretation:'Возможно, важно выбрать удобное время.',quote:'Я не готов помогать сегодня.',speaker:'user',question:'Какое время подходит?'},
                ],
                limits: "По тексту нельзя знать мысли человека.",
              },
              chargedCost: 0,
            },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.getByLabel("Формат", { exact: true }).selectOption("ai");
  await page
    .getByLabel("Согласен отправлять текст этой репетиции", { exact: true })
    .check();
  await page
    .getByLabel("Своя реплика", { exact: true })
    .fill("Я не готов помогать сегодня.");
  await page
    .getByRole("button", { name: "Отправить реплику", exact: true })
    .click();
  await expect(
    page.getByText("Мне нужна пауза.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Взгляд собеседника", exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel(
      "Разрешаю передать текст этой попытки тренеру через OpenRouter",
      { exact: true },
    )
    .check();
  await page
    .getByRole("button", { name: "Взгляд собеседника", exact: true })
    .click();
  await expect(page.locator(".perspective-view")).toContainText(
    "Мне нужна пауза.",
  );
  await page
    .getByLabel("Мой комментарий к разбору", { exact: true })
    .fill("Модель не знает, что мы уже договорились продолжить завтра.");
  await page
    .getByRole("button", { name: "Сохранить мой комментарий", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("комментарий сохранён");
  await page.getByLabel('Вывод для комментария',{exact:true}).selectOption('1');
  await expect(page.getByLabel('Мой комментарий к разбору',{exact:true})).toHaveValue('');
  await page.getByLabel('Мой комментарий к разбору',{exact:true}).fill('Отказ связан с моей границей, а не только со временем.');
  await page.getByRole('button',{name:'Сохранить мой комментарий',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('комментарий сохранён');
  await page.getByLabel('Вывод для комментария',{exact:true}).selectOption('0');
  await expect(page.getByLabel('Мой комментарий к разбору',{exact:true})).toHaveValue('Модель не знает, что мы уже договорились продолжить завтра.');
  expect(requests).toEqual(["dialogue", "perspective"]);
  await page.goto("/#progress");
  await expect(page.locator('summary',{hasText:'Мой взгляд:'})).toHaveCount(2);
  await page.locator("summary", { hasText: "Мой взгляд:" }).filter({hasText:/Мой взгляд:/}).first().click();
  await page.locator("summary", { hasText: "Мой взгляд:" }).nth(1).click();
  await expect(
    page.locator("pre", { hasText: "продолжить завтра" }),
  ).toContainText("продолжить завтра");
});

test('preparation is accessible in both themes and a private draft cannot be saved',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('rehearsal-settings',JSON.stringify({privateMode:true})));
 await prepare(page);
 await expect(page.getByRole('button',{name:'Сохранить план',exact:true})).toBeDisabled();
 await expect(page.getByRole('button',{name:'Сохранить первую фразу',exact:true})).toBeDisabled();
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  // Фон кнопок меняется с переходом 0,18 с: проверяем контраст после окончания анимаций, а не посреди неё.
  await page.evaluate(()=>Promise.all(document.getAnimations().map(animation=>animation.finished)));
  const result=await new AxeBuilder({page}).include('.preparation-modal').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  expect(result.violations.filter(item=>item.impact==='serious'||item.impact==='critical').map(item=>({id:item.id,nodes:item.nodes.map(node=>node.target)}))).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
 }
});
test("financial category contains fifteen stories including the eight V3 originals", async ({
  page,
}) => {
  await page.goto("/#catalog");
  await page.getByLabel("Категория", { exact: true }).selectOption("Финансы и долги");
  await expect(page.locator(".scenario-card")).toHaveCount(15);
  await page.getByLabel("Поиск сценариев").fill("Финансы 3.0");
  await expect(page.locator(".scenario-card")).toHaveCount(8);
  await page
    .getByRole("heading", {
      name: "Разделить общие расходы при разных доходах",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Разделить общие расходы при разных доходах",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
});
