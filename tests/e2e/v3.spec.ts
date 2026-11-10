import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
const startAI = async (page: Page) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page.getByLabel("Формат", { exact: true }).selectOption("ai");
  await page
    .getByLabel("Согласен отправлять текст этой репетиции", { exact: true })
    .check();
};
const send = async (page: Page, text: string) => {
  await page.getByLabel("Своя реплика", { exact: true }).fill(text);
  await page
    .getByRole("button", { name: "Отправить реплику", exact: true })
    .click();
};
test("a repeated AI episode cannot remember facts from its discarded future", async ({
  page,
}) => {
  const payloads: any[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    const facts =
      payloads.length === 1
        ? ["Первая договорённость"]
        : ["Факт из отменённого продолжения"];
    await route.fulfill({
      json: {
        text: `Ответ ${payloads.length}`,
        data: { reply: `Ответ ${payloads.length}`, newFacts: facts },
        model: "test/model",
        chargedCost: 0,
      },
    });
  });
  await startAI(page);
  await send(page, "Обсудим первую договорённость.");
  await expect(page.getByText("Ответ 1", { exact: true })).toBeVisible();
  await send(page, "Теперь обсуждаем другой день.");
  await expect(page.getByText("Ответ 2", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Повторить эпизод 4", exact: true })
    .click();
  await send(page, "Другой вариант второй реплики.");
  await expect(page.getByText("Ответ 3", { exact: true })).toBeVisible();
  expect(payloads[2].context.memory.join(" | ")).toContain("Первая договорённость");
  expect(payloads[2].context.memory.join(" | ")).not.toContain(
    "Факт из отменённого продолжения",
  );
});
test("dangerous roleplay stops locally without contacting the cloud", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/ai", async (route) => {
    calls++;
    await route.fulfill({ json: { text: "Не должен появляться" } });
  });
  await startAI(page);
  await send(page, "Он угрожает ударить меня, если я не соглашусь.");
  await expect(
    page
      .getByText("Обычная симуляция приостановлена.", { exact: false })
      .first(),
  ).toBeVisible();
  expect(calls).toBe(0);
  await expect(page.locator(".message.user")).toHaveCount(0);
});
test("sensitive history requires a separate storage consent", async ({
  page,
}) => {
  const openMedical = async () => {
    await page.goto("/#catalog");
    await page.getByLabel("Поиск сценариев").fill("диагноз");
    await page.locator(".scenario-card").first().click();
  };
  await openMedical();
  await expect(
    page.getByLabel("Разрешаю сохранять медицинские или интимные подробности", {
      exact: false,
    }),
  ).toBeVisible();
  await send(page, "Прошу объяснить, какие вопросы стоит задать.");
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор", exact: true })
    .click();
  await expect(
    page.getByText("Чувствительная история не сохранена:", { exact: false }),
  ).toBeVisible();
  await page.goto("/#history");
  await expect(
    page.getByText("Здесь начнётся ваша история", { exact: true }),
  ).toBeVisible();
  await openMedical();
  await page
    .getByLabel("Разрешаю сохранять медицинские или интимные подробности", {
      exact: false,
    })
    .check();
  await send(page, "Прошу объяснить порядок обсуждения.");
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор", exact: true })
    .click();
  await expect(
    page.getByText("Результат сохранён на устройстве.", { exact: true }),
  ).toBeVisible();
});
test("scenario memory is opt-in, editable and used only for the same scenario", async ({
  page,
}) => {
  const payloads: any[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        text: "Предлагаю пятницу.",
        data: { reply: "Предлагаю пятницу.", newFacts: ["Встреча в пятницу"] },
        chargedCost: 0,
      },
    });
  });
  await page.goto("/#settings");
  await page
    .getByLabel("Разрешить память между тренировками одного сценария", {
      exact: true,
    })
    .check();
  await startAI(page);
  await page
    .getByLabel("Сохранить память этого сценария для следующей тренировки", {
      exact: true,
    })
    .check();
  await send(page, "Договоримся о времени встречи.");
  await expect(
    page.getByText("Предлагаю пятницу.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор", exact: true })
    .click();
  await expect(
    page.getByText("Результат сохранён на устройстве.", { exact: true }),
  ).toBeVisible();
  await startAI(page);
  await expect
    .poll(async () =>
      page
        .getByRole("textbox", { name: /Исправить пункт памяти/ })
        .evaluateAll((nodes) =>
          nodes.map((node) => (node as HTMLTextAreaElement).value),
        ),
    )
    .toContain("Встреча в пятницу");
  const fields = page.getByRole("textbox", { name: /Исправить пункт памяти/ });
  for (let index = 0; index < (await fields.count()); index++)
    if ((await fields.nth(index).inputValue()) === "Встреча в пятницу")
      await fields.nth(index).fill("Встреча в субботу");
  await send(page, "Подтвердим договорённость.");
  await expect(
    page.getByText("Предлагаю пятницу.", { exact: true }),
  ).toBeVisible();
  expect(payloads.at(-1).context.memory.join(" | ")).toContain("Встреча в субботу");
  expect(payloads.at(-1).context.memory.join(" | ")).not.toContain("Встреча в пятницу");
});
test("v2 database migrates without losing audio, notes, phrases or attempts", async ({
  page,
}) => {
  await page.goto("/manifest.webmanifest");
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("rehearsal-local", 2);
      open.onupgradeneeded = () => {
        for (const store of [
          "attempts",
          "recordings",
          "favorites",
          "scenarios",
          "notes",
        ])
          open.result.createObjectStore(store, { keyPath: "id" });
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(
          ["attempts", "recordings", "favorites", "notes"],
          "readwrite",
        );
        tx.objectStore("recordings").put({
          id: "legacy-audio",
          blob: new Blob(["KEEP"], { type: "audio/mp4" }),
          date: "2026-11-04T00:00:00Z",
          seconds: 1,
          sessionId: "legacy",
          scenarioTitle: "Старая запись",
          quality: "standard",
        });
        tx.objectStore("favorites").put({
          id: "legacy-phrase",
          text: "Сохранённая фраза",
          date: "2026-11-04T00:00:00Z",
        });
        tx.objectStore("notes").put({
          id: "legacy-note",
          kind: "memo",
          title: "Моя заметка",
          text: "Сохранить эту заметку",
          date: "2026-11-04T00:00:00Z",
        });
        tx.objectStore("attempts").put({
          id: "legacy-attempt",
          scenario: { id: "legacy", title: "Старая попытка" },
          messages: [],
          difficulty: "medium",
          mode: "offline",
          date: "2026-11-04T00:00:00Z",
          seconds: 10,
          cost: 0,
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
  });
  await page.goto("/");
  await page.getByRole("heading", { name: /Неудобный разговор/ }).waitFor();
  const migrated = await page.evaluate(
    () =>
      new Promise<any>((resolve, reject) => {
        const open = indexedDB.open("rehearsal-local");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(
            ["attempts", "recordings", "favorites", "notes"],
            "readonly",
          );
          const result: any = {
            version: db.version,
            hasMemory: db.objectStoreNames.contains("scenarioMemory"),
          };
          for (const name of ["attempts", "favorites", "notes"]) {
            const count = tx.objectStore(name).count();
            count.onsuccess = () => (result[name] = count.result);
          }
          const audio = tx.objectStore("recordings").get("legacy-audio");
          audio.onsuccess = () => (result.audioBytes = audio.result.blob.size);
          tx.oncomplete = () => {
            db.close();
            resolve(result);
          };
        };
      }),
  );
  expect(migrated).toEqual({
    version: 3,
    hasMemory: true,
    attempts: 1,
    favorites: 1,
    notes: 1,
    audioBytes: 4,
  });
});
test("seven training modes and forty actual profiles are available", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await expect(
    page.getByLabel("Сложность", { exact: true }).locator("option"),
  ).toHaveCount(7);
  await expect(
    page.getByLabel("Характер собеседника", { exact: true }).locator("option"),
  ).toHaveCount(40);
  await page.getByLabel("Сложность", { exact: true }).selectOption("expert");
  await expect(page.locator(".reply-choices button")).toHaveCount(0);
});

test("a recording becomes private when sensitive content appears before it is stopped", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["microphone"]);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Начать репетицию", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Начать запись", exact: true })
    .click();
  await expect(page.getByText("Идёт запись · до 3 минут")).toBeVisible();
  await page
    .getByLabel("Своя реплика", { exact: true })
    .fill("Я хочу обсудить диагноз и лечение с врачом.");
  await expect(
    page.getByLabel("Разрешаю сохранять медицинские или интимные подробности", {
      exact: false,
    }),
  ).toBeVisible();
  await page.waitForTimeout(1300);
  await page
    .getByRole("button", { name: "Остановить запись", exact: true })
    .click();
  await expect(page.locator("audio")).toHaveCount(1);
  await page.goto("/#recordings");
  await expect(page.locator("audio")).toHaveCount(0);
});

test("ScenarioV3: предыстория, разбор типичных ошибок и повтор с трудного момента", async ({
  page,
}) => {
  await page.goto("/#catalog");
  await page.getByLabel("Поиск сценариев").fill("отменяет выходные");
  await page
    .getByRole("heading", { name: "Партнёр снова отменяет выходные ради работы" })
    .click();
  await page.getByText("Роли, границы и что для вас важно").click();
  await expect(page.getByText(/Граница:/).first()).toBeVisible();
  await expect(page.getByText(/В марте вы договорились/)).toBeVisible();
  // Скрытые интересы до разговора не раскрываются.
  await expect(page.getByText(/сокращени/i)).toHaveCount(0);
  await page.getByLabel("Реакция собеседника").selectOption("guilt");
  await page.getByRole("button", { name: /^Ну… если надо, то ладно/ }).click();
  await expect(page.getByText(/То есть я опять всё порчу/)).toBeVisible();
  await page
    .getByRole("button", { name: "Завершить и посмотреть разбор" })
    .click();
  await expect(page.getByText("Типичные ошибки в такой ситуации")).toBeVisible();
  await expect(page.getByText("По каким признакам оценить свой разговор")).toBeVisible();
  await expect(page.getByText("Что было скрыто у собеседника")).toBeVisible();
  await page
    .getByRole("button", { name: /Повторить с момента: Я вообще-то работаю ради нас/ })
    .click();
  await expect(page.getByText(/Я вообще-то работаю ради нас/).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Я ценю, сколько ты работаешь/ }),
  ).toBeVisible();
});

test("ScenarioV3: первая авторская партия видна в каталоге и открывается", async ({
  page,
}) => {
  await page.goto("/#catalog");
  await page.getByLabel("Поиск сценариев").fill("Отношения 3.0");
  await expect(page.locator(".scenario-card")).toHaveCount(15);
  await page
    .getByRole("heading", { name: "Отказаться заводить щенка прямо сейчас" })
    .click();
  await expect(page.getByText(/Партнёр нашёл щенка в приюте/)).toBeVisible();
  await page.getByText("Роли, границы и что для вас важно").click();
  await expect(page.getByText(/Не соглашусь из жалости/)).toBeVisible();
  // Скрытая история про детскую собаку до разговора не раскрывается.
  await expect(page.getByText(/отдали при переезде/)).toHaveCount(0);
});

test("7.0: долгий ИИ-разговор не обрывается и помнит ранний отказ", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const payloads: any[] = [];
  const scriptedFacts: Record<number, string[]> = {
    3: ["Собеседница отказалась от свидания в субботу"],
    4: ["собеседник (Вера) не пьёт алкоголь уже лет пять, на афтепати не приглашать"],
  };
  const userLines: Record<number, string> = {
    4: "Я, кстати, вообще не пью алкоголь — уже лет пять, так что на афтепати ярмарки меня не зовите 🙂",
    30: "Так что, в субботу встречаемся?",
  };
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    const n = payloads.length;
    await route.fulfill({
      json: {
        text: `Ответ ${n}`,
        data: {
          reply: `Ответ ${n}`,
          newFacts: scriptedFacts[n] ?? [],
        },
        model: "test/model",
        chargedCost: 0,
      },
    });
  });
  await startAI(page);
  for (let i = 1; i <= 30; i++) {
    await send(page, userLines[i] ?? `Реплика номер ${i} про работу и выходные.`);
    await expect(page.getByText(`Ответ ${i}`, { exact: true })).toBeVisible();
  }
  const last = payloads.at(-1);
  expect(last.context.length).toBe("open");
  expect(last.context.turn).toBe(30);
  expect(last.context.memory.join(" | ")).toMatch(/ход 3 · отказ/);
  expect(last.context.memory).toContain("[ход 4 · граница · о пользователе] Пользователь не пьёт алкоголь");
  expect(last.context.summary).toMatch(/Ранее в разговоре/);
  expect(last.messages.length).toBeLessThanOrEqual(14);
  // Разговор продолжается: поле ввода доступно, тренировка не завершена автоматически.
  await expect(page.getByLabel("Своя реплика", { exact: true })).toBeEnabled();
});

test("3.0: «Честное зеркало» показывает привычку с цитатой и возвращает к моменту", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByLabel("Формат", { exact: true }).selectOption("offline");
  await page.getByLabel("Своя реплика", { exact: true }).fill("Ты всегда просишь в последний момент, это невозможно.");
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await expect(page.getByRole("heading", { name: "Честное зеркало" })).toBeVisible();
  await expect(page.getByText("Категоричные обобщения").first()).toBeVisible();
  await expect(page.getByText(/Как найдено:/).first()).toBeVisible();
  await page.getByRole("button", { name: /^Повторить с реплики: Ты всегда просишь/ }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveValue(/Ты всегда просишь в последний момент/);
});

test("4.0: «Поменяться ролями» — ИИ говорит от лица пользователя", async ({ page }) => {
  const payloads: any[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { text: "Ответ 1", data: { reply: "Ответ 1", newFacts: [] }, model: "test/model", chargedCost: 0 } });
  });
  await startAI(page);
  await page.getByRole("checkbox", { name: /Поменяться ролями/ }).check();
  await expect(page.getByText("Извини, но я не смогу тебе помочь с этим.", { exact: true })).toBeVisible();
  await send(page, "Серьёзно? Я же тебе столько раз помогал.");
  await expect(page.getByText("Ответ 1", { exact: true })).toBeVisible();
  expect(payloads[0].context.role).toMatch(/позиция пользователя/);
  expect(payloads[0].situation).toMatch(/ПОМЕНЯТЬСЯ РОЛЯМИ/);
  expect(payloads[0].context.hiddenInterests).toEqual([]);
});

test("5.0: незавершённую репетицию можно продолжить с главного экрана", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByLabel("Формат", { exact: true }).selectOption("offline");
  await page.getByLabel("Своя реплика", { exact: true }).fill("Сегодня вечером я не смогу, у меня свои планы.");
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await page.goto("/#home");
  await page.reload();
  await expect(page.getByText("Продолжить репетицию")).toBeVisible();
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page.getByText("Сегодня вечером я не смогу, у меня свои планы.")).toBeVisible();
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await page.goto("/#home");
  await expect(page.getByText("Продолжить репетицию")).toHaveCount(0);
});

test("5.0: в приватном режиме черновик не сохраняется", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("rehearsal-settings", JSON.stringify({ privateMode: true })));
  await page.goto("/");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByLabel("Формат", { exact: true }).selectOption("offline");
  await page.getByLabel("Своя реплика", { exact: true }).fill("Нет, спасибо.");
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  expect(await page.evaluate(() => localStorage.getItem("rehearsal-draft"))).toBeNull();
});

test("5.0: разговор с несколькими участниками — отвечает тот, к кому обратились", async ({ page }) => {
  const payloads: any[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { text: "Я думаю, надо обсудить.", data: { reply: "Я думаю, надо обсудить.", newFacts: [] }, model: "test/model", chargedCost: 0 } });
  });
  await page.goto("/#modes");
  await page.getByRole("tab", { name: /Несколько участников/ }).click();
  await page.getByLabel("Ситуация").fill("Родители хотят, чтобы все праздники мы проводили у них.");
  await page.getByLabel("Чего вы хотите добиться").fill("Договориться чередовать праздники");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await send(page, "Папа, а ты что думаешь?");
  await expect(page.getByText("Я думаю, надо обсудить.", { exact: true })).toBeVisible();
  expect(payloads[0].context.speaker).toBe("Папа");
  expect(payloads[0].context.participants.map((p: any) => p.name)).toEqual(["Мама", "Папа"]);
  await expect(page.locator(".speaker", { hasText: "Папа" })).toBeVisible();
});

test("7.0: поиск в длинном разговоре и следующая встреча с переносом памяти", async ({ page }) => {
  test.setTimeout(120_000);
  const payloads: any[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    const n = payloads.length;
    await route.fulfill({ json: { text: `Ответ ${n}`, data: { reply: `Ответ ${n}`, newFacts: n === 2 ? ["Договорились встретиться у фонтана в субботу"] : [] }, model: "test/model", chargedCost: 0 } });
  });
  await startAI(page);
  for (let i = 1; i <= 7; i++) {
    await send(page, `Реплика номер ${i} про выходные.`);
    await expect(page.getByText(`Ответ ${i}`, { exact: true })).toBeVisible();
  }
  await page.getByLabel("Поиск по разговору").fill("номер 3");
  await expect(page.getByRole("button", { name: /Реплика номер 3/ })).toBeVisible();
  await page.getByText("Важные события разговора").click();
  await expect(page.getByRole("button", { name: /встретиться у фонтана/ })).toBeVisible();
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await page.getByRole("button", { name: "Продолжить историю: следующая встреча" }).click();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await send(page, "Привет! Ну что, суббота в силе?");
  await expect(page.getByText(`Ответ ${payloads.length}`, { exact: true })).toBeVisible();
  const last = payloads.at(-1);
  expect(last.situation).toMatch(/Сцена 2\. Прошло 3 дн\./);
  expect(last.context.memory.join(" | ")).toMatch(/фонтана/);
});

test("7.0: бюджет одной репетиции требует подтверждения", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/ai", async (route) => {
    calls++;
    await route.fulfill({ json: { text: `Ответ ${calls}`, data: { reply: `Ответ ${calls}`, newFacts: [] }, model: "test/model", chargedCost: 0.06 } });
  });
  await startAI(page);
  await send(page, "Первая реплика.");
  await expect(page.getByText("Ответ 1", { exact: true })).toBeVisible();
  await send(page, "Вторая реплика.");
  await expect(page.getByText("Ответ 2", { exact: true })).toBeVisible();
  await send(page, "Третья реплика.");
  await expect(page.getByRole("alert")).toContainText("Расход этой репетиции");
  expect(calls).toBe(2);
  await page.getByRole("button", { name: "Продолжить с расходом" }).click();
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await expect(page.getByText("Ответ 3", { exact: true })).toBeVisible();
});
