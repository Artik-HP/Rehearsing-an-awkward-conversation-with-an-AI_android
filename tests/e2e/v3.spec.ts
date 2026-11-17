import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { currentDraft } from "./local-drafts";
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
  await page.goto("/");
  await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await send(page, "Другой вариант второй реплики.");
  await expect(page.getByText("Ответ 3", { exact: true })).toBeVisible();
  expect(payloads[2].context.memory.join(" | ")).toContain("Первая договорённость");
  expect(payloads[2].context.memory.join(" | ")).not.toContain(
    "Факт из отменённого продолжения",
  );
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await expect(page.getByText("Вариант 1", { exact: true })).toBeVisible();
});
test("a cancelled AI turn can be recovered and only the completed exchange enters history", async ({ page }) => {
  const payloads: any[] = [];
  let release: () => void = () => {};
  const firstResponse = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    if (payloads.length === 1) {
      await firstResponse;
      await route.fulfill({ json: { text: "Отменённый ответ" } }).catch(() => {});
      return;
    }
    await route.fulfill({ json: { text: "Полученный ответ", data: { reply: "Полученный ответ" }, chargedCost: 0 } });
  });
  await startAI(page);
  await page.getByLabel("Своя реплика", { exact: true }).fill("Я хочу обсудить наш график.");
  await page.goto("/");
  await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveValue("Я хочу обсудить наш график.");
  expect(payloads).toHaveLength(0);
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await expect.poll(() => payloads.length).toBe(1);
  await page.getByRole("button", { name: "Отменить запрос" }).click();
  release();
  await expect(page.getByRole("alert")).toContainText("отменён");
  await expect(page.locator(".message.user")).toHaveCount(0);
  await page.goto("/");
  await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveValue("Я хочу обсудить наш график.");
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await expect(page.getByText("Полученный ответ", { exact: true })).toBeVisible();
  await expect(page.getByText("Отменённый ответ", { exact: true })).toHaveCount(0);
  expect(payloads).toHaveLength(2);
  expect(payloads[1].messages.filter(({ role }: { role: string }) => role === "user")).toEqual([
    { role: "user", content: "Я хочу обсудить наш график." },
  ]);
});
test("resuming a later meeting preserves carried state and the numbering of new memories", async ({ page }) => {
  const payloads: any[] = [];
  await page.route("**/api/ai", async (route) => {
    payloads.push(route.request().postDataJSON());
    const turn = payloads.length;
    await route.fulfill({ json: {
      text: `Ответ ${turn}`,
      data: { reply: `Ответ ${turn}`, stateDelta: turn === 1 ? { trust: 24, irritation: 24 } : {}, newFacts: turn === 1 ? ["Пользователь боится высоты"] : ["Пользователь принёс альбом"] },
      chargedCost: 0,
    } });
  });
  await startAI(page);
  await send(page, "Я боюсь высоты.");
  await expect(page.getByText("Ответ 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Завершить и посмотреть разбор", exact: true }).click();
  await page.getByRole("button", { name: "Продолжить историю: следующая встреча" }).click();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await send(page, "Я принёс альбом.");
  await expect(page.getByText("Ответ 2", { exact: true })).toBeVisible();
  const startedAt = "2026-11-08T12:00:00.000Z";
  await expect.poll(async () => (await currentDraft(page))?.messages.length).toBeGreaterThan(1);
  await currentDraft(page, { startedAt });
  const previousDate = await page.evaluate((value) => new Date(value).toLocaleDateString("ru-RU"), startedAt);
  await page.goto("/");
  await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await send(page, "Посмотрим альбом вместе?");
  await expect(page.getByText("Ответ 3", { exact: true })).toBeVisible();
  expect(payloads[1].context.state.trust).toBeGreaterThan(payloads[0].context.state.trust);
  expect(payloads[1].context.state.trust).toBeLessThan(payloads[0].context.state.trust + 24);
  expect(payloads[2].situation).toContain("Сцена 2");
  expect(payloads[2].context.state).toEqual(payloads[1].context.state);
  expect(payloads[2].context.memory.join(" ")).toMatch(/ход 2[^\]]+\] Пользователь принёс альбом/);
  await page.getByRole("button", { name: "Завершить и посмотреть разбор", exact: true }).click();
  await expect(page.getByText(`Встреча 2 · ${previousDate}`, { exact: true })).toBeVisible();
});
async function mockLocalVoice(page: Page, handsFree = false) {
  await page.addInitScript(({ handsFree }) => {
    if (handsFree && location.protocol.startsWith("http")) {
      localStorage.setItem("rehearsal-settings", JSON.stringify({ handsFree: true, autoSend: true }));
    }
    let pending: { onresult?: (event: unknown) => void; onend?: () => void } | undefined;
    class FakeSpeech {
      static async available() { return "available"; }
      start() { pending = this as typeof pending; }
      stop() { /* Let the test deliver an already queued callback. */ }
    }
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: FakeSpeech });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: class {} });
    Object.defineProperty(speechSynthesis, "getVoices", { value: () => [{ lang: "ru-RU", localService: true }] });
    Object.defineProperty(speechSynthesis, "speak", { value: (utterance: SpeechSynthesisUtterance) => {
      window.setTimeout(() => utterance.onend?.({} as SpeechSynthesisEvent), 0);
    } });
    Object.assign(window, {
      speechWaiting: () => !!pending,
      deliverSpeech: (text: string) => {
        const session = pending;
        pending = undefined;
        session?.onresult?.({ results: [[{ transcript: text }]] });
        session?.onend?.();
      },
    });
  }, { handsFree });
}
test("local voice preview requires a send action and pausing ignores a late result", async ({ page }) => {
  await mockLocalVoice(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByRole("button", { name: "Ответить голосом", exact: true }).click();
  await page.evaluate(() => (window as any).deliverSpeech("Я хочу заранее уточнить график."));
  await expect(page.getByLabel("Своя реплика")).toHaveValue("Я хочу заранее уточнить график.");
  await expect(page.locator(".message.user")).toHaveCount(0);
  await page.getByRole("button", { name: "Ответить голосом", exact: true }).click();
  await page.getByRole("button", { name: "Пауза голосового диалога" }).click();
  await page.evaluate(() => (window as any).deliverSpeech("Этот ответ пришёл после паузы."));
  await expect(page.getByLabel("Своя реплика")).toHaveValue("Я хочу заранее уточнить график.");
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await expect(page.locator(".message.user")).toHaveText(/Я хочу заранее уточнить график/);
});
test("hands-free mode sends only after a separate explicit voice confirmation", async ({ page }) => {
  await mockLocalVoice(page, true);
  await page.goto("/");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  const mic = page.getByRole("button", { name: "Ответить голосом", exact: true });
  const hear = async (text: string) => {
    await expect.poll(() => page.evaluate(() => (window as any).speechWaiting())).toBe(true);
    await page.evaluate((value) => (window as any).deliverSpeech(value), text);
  };
  await mic.click();
  await hear("Сверим расписание заранее.");
  await expect(page.getByLabel("Своя реплика")).toHaveValue("Сверим расписание заранее.");
  await hear("да");
  await expect(mic).toBeVisible();
  await expect(page.locator(".message.user")).toHaveCount(0);
  await page.getByLabel("Своя реплика").fill("");
  await mic.click();
  await hear("Договоримся заранее.");
  await expect(page.locator(".message.user")).toHaveCount(0);
  await hear("Отправить реплику.");
  await expect(page.locator(".message.user")).toHaveText(/Договоримся заранее/);
});
test("a near-limit warning can switch to offline without losing dialogue", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/key-usage", (route) => route.fulfill({ json: { todayUsd: 1.99, remainingUsd: 0.01, limitUsd: 2, resetsDaily: true } }));
  await page.route("**/api/ai", (route) => {
    calls++;
    return route.fulfill({ json: { text: "Мне нужно сверить время.", data: { reply: "Мне нужно сверить время." }, chargedCost: 0.001 } });
  });
  await startAI(page);
  await send(page, "Обсудим время ещё раз.");
  await expect(page.getByText("Мне нужно сверить время.", { exact: true })).toBeVisible();
  await expect(page.getByText("Лимит ключа почти исчерпан.")).toBeVisible();
  await page.getByRole("button", { name: "Продолжить автономно", exact: true }).click();
  await expect(page.getByText("Мне нужно сверить время.", { exact: true })).toBeVisible();
  await send(page, "Тогда отложим разговор.");
  expect(calls).toBe(1);
  await expect(page.locator(".message.user")).toHaveCount(2);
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
    version: 4,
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
    const reply = n === 3 ? "В субботу на свидание не пойду." : `Ответ ${n}`;
    await route.fulfill({
      json: {
        text: reply,
        data: {
          reply,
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
    await expect(page.getByText(i === 3 ? "В субботу на свидание не пойду." : `Ответ ${i}`, { exact: true })).toBeVisible();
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
    const text = `Ответ ${payloads.length}`;
    await route.fulfill({ json: { text, data: { reply: text, newFacts: [] }, model: "test/model", chargedCost: 0 } });
  });
  await startAI(page);
  await page.getByLabel("Длина разговора", { exact: true }).selectOption("long");
  await page.getByLabel("Характер собеседника", { exact: true }).selectOption("cautious-partner");
  await page.getByRole("checkbox", { name: /Поменяться ролями/ }).check();
  await expect(page.getByText("Извини, но я не смогу тебе помочь с этим.", { exact: true })).toBeVisible();
  await send(page, "Серьёзно? Я же тебе столько раз помогал.");
  await expect(page.getByText("Ответ 1", { exact: true })).toBeVisible();
  expect(payloads[0].context.role).toMatch(/позиция пользователя/);
  expect(payloads[0].situation).toMatch(/ПОМЕНЯТЬСЯ РОЛЯМИ/);
  expect(payloads[0].context.hiddenInterests).toEqual([]);
  await page.goto("/");
  await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await send(page, "Я действительно рассчитывал на помощь.");
  await expect(page.getByText("Ответ 2", { exact: true })).toBeVisible();
  expect(payloads[1].context).toMatchObject({ role: payloads[0].context.role, length: "long", persona: "cautious-partner" });
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await page.getByRole("button", { name: "Продолжить историю: следующая встреча" }).click();
  await expect(page.getByText("Извини, но я не смогу тебе помочь с этим.", { exact: true })).toBeVisible();
  await page.getByLabel("Согласен отправлять текст этой репетиции", { exact: true }).check();
  await send(page, "Можем сейчас договорить об этом?");
  await expect(page.getByText("Ответ 3", { exact: true })).toBeVisible();
  expect(payloads[2].context).toMatchObject({ role: payloads[0].context.role, length: "long", persona: "cautious-partner" });
  expect(payloads[2].situation).toMatch(/Сцена 2.*ПОМЕНЯТЬСЯ РОЛЯМИ/);
});

test("switching to offline from the consent panel keeps the finished turns and unsent input", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/ai", async (route) => {
    calls++;
    await route.fulfill({ json: { text: "Услышала вашу просьбу.", data: { reply: "Услышала вашу просьбу." }, chargedCost: 0 } });
  });
  await startAI(page);
  await send(page, "Сегодня я не смогу помочь.");
  await expect(page.getByText("Услышала вашу просьбу.", { exact: true })).toBeVisible();
  const input = page.getByLabel("Своя реплика", { exact: true });
  await input.fill("Могу помочь завтра утром.");
  await page.getByRole("button", { name: "Продолжить в автономном режиме" }).click();
  await expect(page.getByText("Услышала вашу просьбу.", { exact: true })).toBeVisible();
  await expect(input).toHaveValue("Могу помочь завтра утром.");
  await page.getByRole("button", { name: "Отправить реплику", exact: true }).click();
  await expect(page.getByText("Могу помочь завтра утром.", { exact: true })).toBeVisible();
  expect(calls).toBe(1);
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
  expect(await currentDraft(page)).toBeUndefined();
});

test("полная очистка удаляет черновик и карточку продолжения после перезапуска", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await page.getByLabel("Своя реплика", { exact: true }).fill("Обсудим время на завтра?");
  await page.goto("/#home");
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toBeVisible();
  await page.goto("/#settings");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Удалить все локальные данные", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("удалены");
  await page.goBack();
  await expect(page).toHaveURL(/#home$/);
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("region", { name: "Незавершённая репетиция" })).toHaveCount(0);
  expect(await currentDraft(page)).toBeUndefined();
});

for (const safety of [false, true]) {
  test(`возвращает завершённую облачную сцену после перезапуска (safety=${safety})`, async ({ page }) => {
    let calls = 0;
    await page.route("**/api/ai", async (route) => {
      calls++;
      await route.fulfill({ json: {
        text: "Остановимся на этом.",
        data: { reply: "Остановимся на этом.", end: !safety, safety },
        chargedCost: 0,
      } });
    });
    await startAI(page);
    await send(page, "Предлагаю пока закончить обсуждение.");
    await expect(page.getByText("Остановимся на этом.", { exact: true })).toBeVisible();
    await page.goto("/#home");
    await page.reload();
    await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
    await expect(page.getByText("Остановимся на этом.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveCount(0);
    if (safety) {
      await expect(page.getByRole("alert")).toContainText("Обычная симуляция приостановлена");
      await page.getByRole("button", { name: "Остановить симуляцию", exact: true }).click();
    } else {
      await page.getByRole("button", { name: "Завершить и посмотреть разбор", exact: true }).click();
    }
    await expect(page.getByText("Результат сохранён на устройстве.")).toBeVisible();
    expect(calls).toBe(1);
  });
}

test("сбой записи результата оставляет разбор и черновик для повторного сохранения", async ({ page, context }) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "attempts" && sessionStorage.getItem("fail-attempt-save")) {
        throw new DOMException("Synthetic quota failure", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("fail-attempt-save", "true"));
  await page.getByRole("button", { name: "Начать репетицию", exact: true }).click();
  await send(page, "Сегодня смогу только до пяти.");
  await page.getByRole("button", { name: "Завершить и посмотреть разбор", exact: true }).click();
  await expect(page.getByText(/Результат не сохранён/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Повторить сохранение" })).toBeVisible();
  const originalId = (await currentDraft(page))?.id;
  expect(originalId).toBeTruthy();
  await page.goto("/#home");
  await page.reload();
  await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page.getByText("Сегодня смогу только до пяти.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Своя реплика", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Завершить и посмотреть разбор", exact: true }).click();
  await expect(page.getByText(/Результат не сохранён/)).toBeVisible();
  await page.evaluate(() => sessionStorage.removeItem("fail-attempt-save"));
  await context.setOffline(true);
  await page.getByRole("button", { name: "Повторить сохранение" }).click();
  await expect(page.getByText("Результат сохранён на устройстве.")).toBeVisible();
  const ids = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("rehearsal-local");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<IDBValidKey[]>((resolve, reject) => {
        const request = database.transaction("attempts").objectStore("attempts").getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  });
  expect(ids).toEqual([originalId]);
  expect(await currentDraft(page)).toBeUndefined();
});

test("согласие на сохранение чувствительного черновика восстанавливается и отзывается", async ({ page }) => {
  await page.goto("/#catalog");
  await page.getByLabel("Поиск сценариев").fill("диагноз");
  await page.locator(".scenario-card").first().click();
  const consent = page.getByLabel("Разрешаю сохранять медицинские или интимные подробности", { exact: false });
  await consent.check();
  await page.getByLabel("Своя реплика", { exact: true }).fill("Хочу подготовить вопросы к приёму.");
  const resume = async () => {
    await page.goto("/#home");
    await page.reload();
    await page.getByRole("region", { name: "Незавершённая репетиция" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  };
  await resume();
  await expect(consent).toBeChecked();
  await expect.poll(async () => (await currentDraft(page))?.sensitiveSaveConsent).toBe(true);
  await currentDraft(page, { stripConsent: true });
  await resume();
  await expect(consent).not.toBeChecked();
  expect(await currentDraft(page)).toBeDefined();
  await consent.check();
  await consent.uncheck();
  await expect.poll(() => currentDraft(page)).toBeUndefined();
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
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  const tools = await new AxeBuilder({ page }).include(".long-tools").withRules(["color-contrast"]).analyze();
  expect(tools.violations).toEqual([]);
  await page.getByRole("button", { name: "Завершить и посмотреть разбор" }).click();
  await page.getByText(/Встреча 1 ·/).click();
  const review = await new AxeBuilder({ page }).include(".analysis").withRules(["color-contrast"]).analyze();
  expect(review.violations).toEqual([]);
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
