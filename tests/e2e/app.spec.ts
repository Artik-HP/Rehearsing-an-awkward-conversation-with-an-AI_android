import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("refusal: three branches, finish, persist, repeat and favorite", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.getByLabel("Реакция собеседника").selectOption("guilt");
  await page
    .getByRole("button", { name: "Извини, но я не смогу тебе помочь с этим." })
    .click();
  await expect(
    page.getByText("Серьёзно? Я же тебе столько раз помогал.", {
      exact: false,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Я ценю твою помощь. Но сейчас я не смогу согласиться.",
    })
    .click();
  // Дальше движок выбирает реакцию по состоянию собеседника — завершаем вручную.
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор" })
    .click();
  await expect(page.getByText("Ещё один разговор стал понятнее")).toBeVisible();
  await expect(page.getByText("Наблюдаемые факты")).toBeVisible();
  await expect(
    page.getByText("Результат сохранён на устройстве."),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Сохранить фразу 2", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Повторить эпизод 4", exact: true })
    .click();
  await expect(page.getByLabel("Своя реплика")).toHaveValue(
    "Я ценю твою помощь. Но сейчас я не смогу согласиться.",
  );
  await page.reload();
  await page.goto("/#history");
  await expect(
    page.getByRole("heading", {
      name: "Отказать в бесплатной работе",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await page.getByLabel("Реакция собеседника").selectOption("calm");
  await page.getByLabel("Своя реплика").fill("Спасибо, но я не смогу.");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await expect(
    page.getByText("Хорошо, понимаю. Ничего страшного.", { exact: true }),
  ).toBeVisible();
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.getByLabel("Реакция собеседника").selectOption("pressure");
  await page
    .getByRole("button", { name: "Извини, но я не смогу тебе помочь с этим." })
    .click();
  await expect(
    page.getByText(
      "Ну придумай что-нибудь. Мне больше некого попросить. Ты же можешь.",
      { exact: true },
    ),
  ).toBeVisible();
});
test("record, play, compare and delete audio locally", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["microphone"]);
  const outbound: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") outbound.push(r.url());
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  for (let i = 0; i < 2; i++) {
    await page
      .getByRole("button", { name: "Начать запись", exact: true })
      .click();
    await expect(page.getByText("Идёт запись · до 3 минут")).toBeVisible();
    await page.waitForTimeout(1300);
    await page
      .getByRole("button", { name: "Остановить запись", exact: true })
      .click();
    await expect(page.locator("audio")).toHaveCount(i + 1);
  }
  const played = await page
    .locator("audio")
    .first()
    .evaluate(async (audio) => {
      await audio.play();
      return !audio.paused;
    });
  expect(played).toBe(true);
  await page
    .getByRole("button", { name: "Удалить запись 1", exact: true })
    .click();
  await expect(page.locator("audio")).toHaveCount(1);
  await page.goto("/#recordings");
  await expect(page.locator("audio")).toHaveCount(1);
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Удалить все записи", exact: true })
    .click();
  await expect(page.locator("audio")).toHaveCount(0);
  expect(outbound).toHaveLength(0);
});
test("private session does not persist text or audio and denial is explained", async ({
  page,
}) => {
  await page.goto("/#settings");
  await page.getByLabel("Приватный режим", { exact: false }).check();
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await page
    .getByRole("button", { name: "Начать запись", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Доступ к микрофону запрещён",
  );
  await page.getByLabel("Реакция собеседника").selectOption("calm");
  await page
    .getByRole("button", { name: "Извини, но я не смогу тебе помочь с этим." })
    .click();
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор" })
    .click();
  await expect(
    page.getByText("Приватный режим: текст не сохранён."),
  ).toBeVisible();
  await page.goto("/#history");
  await expect(page.getByText("Здесь начнётся ваша история")).toBeVisible();
});
test("builder, custom tree, theme, deletion and responsive layout", async ({
  page,
}) => {
  await page.goto("/#builder");
  await page.getByLabel("Текст блока 1").fill("Хочу обсудить наши планы.");
  await page.getByRole("button", { name: "Добавить свой блок" }).click();
  await page.getByLabel("Текст блока 5").fill("Давай выберем время.");
  await page.getByRole("button", { name: "Блок 5 выше" }).click();
  await page.getByRole("button", { name: "В мои фразы", exact: true }).click();
  await expect(
    page.getByText("Фраза сохранена.", { exact: true }),
  ).toBeVisible();
  await page.goto("/#favorites");
  await expect(
    page.getByText("Хочу обсудить наши планы.", { exact: false }),
  ).toBeVisible();
  await page.goto("/#catalog");
  await page
    .getByRole("button", { name: "Свой сценарий", exact: true })
    .click();
  await page
    .getByLabel("Название", { exact: true })
    .fill("Моя проверочная ситуация");
  await page.getByLabel("Что происходит?").fill("Нужно изменить дату встречи.");
  await page.getByLabel("Ваша цель").fill("Согласовать новую дату");
  await page
    .getByRole("button", { name: "Сохранить сценарий", exact: true })
    .click();
  await page.getByLabel("Поиск сценариев").fill("Моя проверочная");
  await expect(
    page.getByRole("heading", { name: "Моя проверочная ситуация" }),
  ).toBeVisible();
  await page.goto("/#settings");
  await page.getByRole("button", { name: "Тёмное", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  page.once("dialog", (d) => d.accept());
  await page
    .getByRole("button", { name: "Удалить все локальные данные", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("удалены");
  await page.goto("/#favorites");
  await expect(page.getByText("Слова найдутся", { exact: true })).toBeVisible();
});
test("cloud consent, provider failure, escaped HTML and offline fallback", async ({
  page,
}) => {
  let sent = 0;
  await page.route("**/api/ai", async (route) => {
    sent++;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "OpenRouter временно недоступен." }),
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.getByLabel("Формат", { exact: true }).selectOption("ai");
  await page.getByLabel("Своя реплика").fill("Я не смогу.");
  await expect(
    page.getByRole("button", { name: "Отправить реплику" }),
  ).toBeDisabled();
  expect(sent).toBe(0);
  await page.getByLabel("Согласен отправлять текст этой репетиции").check();
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "OpenRouter временно недоступен.",
  );
  expect(sent).toBe(1);
  await page
    .getByRole("button", { name: "Продолжить автономно с первой реплики" })
    .click();
  await page.getByLabel("Своя реплика").fill("<img src=x onerror=alert(1)>");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await expect(page.locator(".message.user")).toContainText(
    "<img src=x onerror=alert(1)>",
  );
  expect(await page.locator(".message.user img").count()).toBe(0);
});
test("installed service worker reopens the application with network disabled", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /Неудобный разговор/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.getByLabel("Реакция собеседника").selectOption("calm");
  await page
    .getByRole("button", { name: "Извини, но я не смогу тебе помочь с этим." })
    .click();
  await expect(
    page.getByText("Хорошо, понимаю. Ничего страшного.", { exact: true }),
  ).toBeVisible();
  await context.setOffline(false);
});
test("keyboard dialog and accessibility scan on core screens", async ({
  page,
}) => {
  for (const route of [
    "/#home",
    "/#catalog",
    "/#builder",
    "/#settings",
    "/#modes",
    "/#progress",
    "/#drills",
  ]) {
    await page.goto(route);
    await page.locator("h1").waitFor();
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      result.violations
        .filter((v) => v.impact === "critical" || v.impact === "serious")
        .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto("/#catalog");
  await page
    .getByRole("button", { name: "Свой сценарий", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("doctor mode: question list, memo and medical notice", async ({
  page,
}) => {
  await page.goto("/#modes");
  await page.getByRole("tab", { name: "Врач" }).click();
  await page.getByLabel("Причина обращения").selectOption("Побочные эффекты");
  await page
    .getByLabel("Новый вопрос врачу")
    .fill("Какие побочные эффекты встречаются чаще всего?");
  await page.getByRole("button", { name: "Добавить вопрос" }).click();
  await page.getByRole("button", { name: "Начать репетицию приёма" }).click();
  await expect(
    page.getByText("не медицинская консультация", { exact: false }).first(),
  ).toBeVisible();
  await page
    .getByLabel("Своя реплика")
    .fill("Подскажите, какие побочные эффекты встречаются чаще всего?");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор" })
    .click();
  await expect(page.locator(".memo pre")).toContainText("✓ Какие побочные");
  await expect(page.locator(".memo pre")).toContainText(
    "не является медицинской рекомендацией",
  );
});
test("boss mode builds a negotiation plan; partner mode starts with chosen reaction", async ({
  page,
}) => {
  await page.goto("/#modes");
  await page.getByRole("tab", { name: "Начальник" }).click();
  await page.getByLabel("Желаемый результат").fill("+15% к окладу");
  await page.getByLabel("Минимально приемлемый результат").fill("+8%");
  await page.getByRole("button", { name: "Начать переговоры" }).click();
  await page
    .getByLabel("Своя реплика")
    .fill("Я прошу пересмотреть зарплату: за квартал я закрыл два проекта.");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор" })
    .click();
  await expect(page.locator(".memo pre")).toContainText("+15% к окладу");
  await page.goto("/#modes");
  await page.getByLabel("Тип разговора").selectOption("Ревность");
  await page.getByLabel("Реакция партнёра").selectOption("Отвечает резко");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.locator(".reply-choices .choice-row > button").first().click();
  await expect(page.locator(".message.assistant").nth(1)).toBeVisible();
  await expect(page.locator(".state-panel")).toBeVisible();
});
test("hint-free mode, editing a suggestion and returning to a moment keeps both outcomes", async ({
  page,
}) => {
  await page.goto("/#catalog");
  await page.getByLabel("Поиск сценариев").fill("повышение зарплаты");
  await page
    .getByRole("heading", { name: "Попросить повышение зарплаты" })
    .click();
  await page
    .getByRole("button", { name: /Изменить фразу: Хочу обсудить пересмотр/ })
    .click();
  await expect(page.getByLabel("Своя реплика")).toHaveValue(
    /Хочу обсудить пересмотр зарплаты/,
  );
  await page.getByLabel("Готовые фразы-подсказки").uncheck();
  await expect(page.locator(".reply-choices")).toHaveCount(0);
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await page
    .getByRole("button", { name: "Повторить эпизод 2", exact: true })
    .click();
  await page
    .getByLabel("Своя реплика")
    .fill("Это просто несправедливо, вы всегда меня игнорируете!");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор" })
    .click();
  await expect(
    page.getByText("Один разговор — несколько исходов"),
  ).toBeVisible();
  await expect(page.locator(".outcome-grid article")).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Карта ветвлений" })).toBeVisible();
  await expect(page.getByText(/Развилка на реплике 1/)).toBeVisible();
  await page.goto("/#progress");
  await expect(page.getByText(/Завершённые разговоры: 1/)).toBeVisible();
});
test("AI dialogue: structured reply updates memory and shows a twist", async ({
  page,
}) => {
  let body: any;
  await page.route("**/api/ai", async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        text: "Хорошо, но тогда ты возьмёшь на себя ужины.",
        data: {
          reply: "Хорошо, но тогда ты возьмёшь на себя ужины.",
          stateDelta: { trust: 10, irritation: -5 },
          twist: { type: "counter-condition", reason: "встречное условие" },
          newFacts: ["Договорились ужинать без телефонов"],
        },
        model: "test/model",
        estimatedCost: 0.0001,
        chargedCost: 0.0001,
        promptTokens: 100,
        completionTokens: 20,
      }),
    });
  });
  await page.goto("/#catalog");
  await page.getByLabel("Поиск сценариев").fill("не хватает внимания");
  await page
    .getByRole("heading", { name: "Сказать, что не хватает внимания" })
    .click();
  await page.getByLabel("Формат", { exact: true }).selectOption("ai");
  await page.getByLabel("Согласен отправлять текст этой репетиции").check();
  await page.getByLabel("Своя реплика").fill("Давай ужинать без телефонов.");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await expect(page.locator(".twist-badge")).toContainText("встречное условие");
  await expect(
    page.getByText("Договорились ужинать без телефонов"),
  ).toBeVisible();
  expect(body.mode).toBe("dialogue");
  expect(body.context.persona).toBe("kind-disagreeing");
  expect(body.messages.at(-1).role).toBe("user");
});
test("crisis wording shows a safe exit with real-help information", async ({
  page,
}) => {
  await page.goto("/#catalog");
  await page.getByLabel("Поиск сценариев").fill("ухудшении");
  await page
    .getByRole("heading", { name: "Сообщить психиатру об ухудшении состояния" })
    .click();
  await page
    .getByLabel("Своя реплика")
    .fill("Иногда мне кажется, что я не хочу жить.");
  await page.getByRole("button", { name: "Отправить реплику" }).click();
  await expect(page.locator(".safety-notice")).toContainText(
    "местным экстренным службам",
  );
  await expect(page.locator(".message.user")).toHaveCount(0);
  await page.getByRole("button", { name: "Остановить симуляцию" }).click();
  await expect(page.getByText("Ещё один разговор стал понятнее")).toBeVisible();
});
test("refusal mode builds a conversation around the user's own request", async ({
  page,
}) => {
  await page.goto("/#modes");
  await page.getByRole("tab", { name: "Сказать нет" }).click();
  await page.getByLabel("Кто просит").selectOption("Коллега");
  await page
    .getByLabel("Что вас просят сделать")
    .fill("подменить на дежурстве в воскресенье");
  await page.getByRole("button", { name: "Начать тренировку отказа" }).click();
  await expect(page.locator(".message.assistant").first()).toContainText(
    "подменить на дежурстве в воскресенье",
  );
  await page
    .getByRole("button", { name: /^Нет, я не смогу подменить/ })
    .click();
  await expect(page.locator(".message.assistant")).toHaveCount(2);
});
test("stress test runs five pressure lines and reports kept position", async ({
  page,
}) => {
  await page.goto("/#drills");
  await page.getByRole("tab", { name: "Стресс-тест" }).click();
  for (let i = 0; i < 5; i++) {
    await page
      .getByLabel("Ответ в стресс-тесте")
      .fill(i === 4 ? "Ладно, как скажешь." : "Нет, мой ответ не изменится.");
    await page.getByRole("button", { name: "Ответить в стресс-тесте" }).click();
  }
  await expect(
    page.getByText("Позиция сохранена в 4 из 5 ответов."),
  ).toBeVisible();
});
test("micro drill gives instant feedback without network", async ({ page }) => {
  const requests: string[] = [];
  page.on(
    "request",
    (r) => r.url().includes("/api/") && requests.push(r.url()),
  );
  await page.goto("/#drills");
  await page
    .getByLabel("Ответ на реплику")
    .fill("Я понимаю, что тебе обидно. Мой ответ остаётся прежним.");
  await page.getByRole("button", { name: "Ответить", exact: true }).click();
  await expect(page.getByText("Что видно в ответе")).toBeVisible();
  await expect(page.locator(".drill-feedback li.good").first()).toBeVisible();
  expect(requests).toHaveLength(0);
});
test("AI reply suggestions work in offline mode only after consent", async ({
  page,
}) => {
  let body: any;
  await page.route("**/api/ai", async (route) => {
    body = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        text: "• Нет.",
        data: {
          options: [
            {
              text: "Спасибо, что спросил, но сегодня я не смогу.",
              style: "мягко",
              why: "сохраняет тепло",
            },
            {
              text: "Нет. Мой ответ не изменится.",
              style: "граница",
              why: "коротко и ясно",
            },
          ],
        },
        model: "test/model",
        estimatedCost: 0.0001,
        chargedCost: 0.0001,
        promptTokens: 10,
        completionTokens: 10,
      }),
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  const ask = page.getByRole("button", { name: "Варианты ответа от ИИ" });
  await expect(ask).toBeDisabled();
  await page
    .getByLabel(
      "Разрешаю отправлять текст этой репетиции в OpenRouter для подсказок",
    )
    .check();
  await ask.click();
  await expect(page.getByText("Нет. Мой ответ не изменится.")).toBeVisible();
  expect(body.mode).toBe("suggest");
  expect(body.messages.at(-1).content).toContain("Предложи варианты");
  await page
    .locator(".ai-suggestions .choice-row > button:first-child")
    .nth(1)
    .click();
  await expect(page.locator(".message.user")).toContainText(
    "Нет. Мой ответ не изменится.",
  );
});
