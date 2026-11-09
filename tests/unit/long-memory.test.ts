import { describe, expect, it } from "vitest";
import {
  addMemory,
  classifyKind,
  classifyOwner,
  contradicts,
  earlySummary,
  formatMemory,
  retrieveMemory,
  syncRecords,
} from "../../shared/long-memory";
import type { MemoryRecord } from "../../shared/long-memory";
import { conversationWindow, restoreMemory } from "../../shared/conversation-memory";
import { lengthRule, systemPrompt } from "../../shared/gateway";
import { aiRequestSchema } from "../../shared/types";
import type { Message } from "../../shared/types";

/**
 * Длинный разговор моделируется тем же конвейером, что и экран репетиции:
 * addMemory после ответа, retrieveMemory + earlySummary + conversationWindow
 * перед запросом. Реплики модели заданы сценарием теста: проверяется не
 * «ум» модели, а то, что нужные факты физически попадают в её запрос.
 */
type Script = Record<number, string[]>;
function simulate(turns: number, script: Script, userLine: (turn: number) => string) {
  let messages: Message[] = [{ role: "assistant", content: "Привет! Ты Аня? Мы вроде на курсах по фотографии виделись." }];
  let records: MemoryRecord[] = [];
  const prompts: Record<number, string> = {};
  for (let turn = 1; turn <= turns; turn++) {
    const text = userLine(turn);
    const next: Message[] = [...messages, { role: "user", content: text }];
    const request = aiRequestSchema.parse({
      mode: "dialogue",
      consent: true,
      sessionId: "6f1c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a",
      difficulty: "medium",
      style: "neutral",
      situation: "Знакомство на курсах фотографии; длительная переписка и встречи.",
      goal: "Познакомиться ближе и, если будет взаимность, пригласить на встречу.",
      messages: conversationWindow(next),
      context: {
        memory: retrieveMemory(records, `${text} ${messages.at(-1)?.content ?? ""}`, 12, text).map(formatMemory),
        ...(next.length > 12 ? { summary: earlySummary(next, next.length - 12, records) } : {}),
        turn,
        length: "open",
      },
    });
    prompts[turn] = systemPrompt(request);
    expect(request.messages.length).toBeLessThanOrEqual(14);
    expect(JSON.stringify(request).length).toBeLessThan(60_000);
    records = addMemory(records, script[turn] ?? [], turn);
    messages = [
      ...next,
      {
        role: "assistant",
        content: `Ответ ${turn}: обычная реплика собеседницы без новых фактов.`,
        memorySnapshot: { facts: records.map((r) => r.content), twistCount: 0, records },
      },
    ];
  }
  return { messages, records, prompts };
}
const filler = (turn: number) => `Реплика ${turn}: рассказываю про выходные и работу.`;

describe("долгая память: классификация и противоречия", () => {
  it("определяет владельца и тип записи", () => {
    expect(classifyOwner("Собеседница не любит шумные заведения")).toBe("counterpart");
    expect(classifyOwner("Пользователь работает бариста")).toBe("user");
    expect(classifyKind("Собеседница отказалась от свидания в субботу")).toBe("refusal");
    expect(classifyKind("Собеседница пообещала перезвонить в четверг")).toBe("promise");
    expect(classifyKind("Договорились встретиться в среду у метро")).toBe("agreement");
    expect(classifyKind("Собеседница не любит шумные заведения")).toBe("preference");
  });
  it("не дублирует запись и помечает противоречие вместо перезаписи", () => {
    let r = addMemory([], ["Собеседница не любит шумные заведения"], 15);
    r = addMemory(r, ["Собеседница не любит шумные заведения"], 16);
    expect(r).toHaveLength(1);
    r = addMemory(r, ["Собеседница любит шумные заведения и ночные клубы"], 180);
    expect(r).toHaveLength(2);
    expect(r.every((x) => x.status === "disputed")).toBe(true);
    expect(formatMemory(r[1])).toMatch(/ПРОТИВОРЕЧИЕ/);
  });
  it("факты разных владельцев не считаются противоречием", () => {
    const r = addMemory([], ["Пользователь любит острую еду", "Собеседница не любит острую еду"], 3);
    expect(r.every((x) => x.status === "active")).toBe(true);
  });
  it("ручная правка удаляет и добавляет записи", () => {
    const r = addMemory([], ["Собеседница не любит кинза", "Пользователь работает бариста"], 2);
    const s = syncRecords(r, ["Пользователь работает бариста", "Собеседница учится на дизайнера"], 9);
    expect(s.map((x) => x.content)).toEqual(["Пользователь работает бариста", "Собеседница учится на дизайнера"]);
    expect(s[1].turn).toBe(9);
  });
});

describe("долгая память: прогоны 50 / 100 / 200 / 300 реплик", () => {
  it("50 реплик: ранний факт попадает в запрос, когда о нём спрашивают", () => {
    const { prompts } = simulate(50, { 7: ["Собеседница не ест морепродукты"] }, (t) =>
      t === 50 ? "Может, сходим в рыбный ресторан, там отличные морепродукты?" : filler(t),
    );
    expect(prompts[50]).toMatch(/ход 7 · .*морепродукты/);
  });
  it("100 реплик: отказ от свидания на 25-й помнится на 90-й", () => {
    const { prompts } = simulate(100, { 25: ["Собеседница отказалась от свидания в эту субботу"] }, (t) =>
      t === 90 ? "Ну что, в субботу всё в силе? Я столик забронировал." : filler(t),
    );
    expect(prompts[90]).toMatch(/ход 25 · отказ/);
    // Закреплённая запись есть даже в репликах без связи с темой.
    expect(prompts[60]).toMatch(/отказалась от свидания/);
  });
  it("200 реплик: ссора на 40-й есть в хронике и в памяти на 180-й", () => {
    const { prompts } = simulate(200, { 40: ["Поссорились из-за того, что пользователь опоздал на час"] }, (t) =>
      t === 180 ? "Помнишь, как мы поссорились, когда я опоздал?" : filler(t),
    );
    expect(prompts[180]).toMatch(/поссорились из-за того, что пользователь опоздал/i);
    expect(prompts[180]).toMatch(/summary/);
    expect(prompts[180]).toMatch(/ход 40/);
  });
  it("300 реплик: предпочтение с 7-й реплики извлекается на 280-й среди сотен записей", () => {
    const script: Script = { 7: ["Собеседница не любит шумные заведения"] };
    // Разные по содержанию записи: шаблонные строки, отличающиеся только числом, модуль справедливо склеивает.
    const places = ["Казани", "Самаре", "Твери", "Пскове", "Калуге", "Рязани", "Вологде", "Тамбове", "Липецке", "Курске", "Орле", "Брянске", "Смоленске"];
    const things = ["велосипед", "фотоаппарат", "палатку", "гитару", "книжную полку", "кофемашину", "самокат", "ноутбук", "рюкзак", "телескоп"];
    for (let t = 20; t < 280; t += 2) script[t] = [`Пользователь купил ${things[(t / 2) % 10]} в ${places[(t / 2) % 13]}`];
    const { prompts, records } = simulate(300, script, (t) =>
      t === 280 ? "Давай сходим в шумный бар с живой музыкой, там весело!" : filler(t),
    );
    expect(records.length).toBeGreaterThan(100);
    expect(prompts[280]).toMatch(/ход 7 · предпочтение.*шумные заведения/);
  });
  it("обещание перезвонить не теряется и учитывается позже", () => {
    const { prompts } = simulate(120, { 30: ["Собеседница пообещала перезвонить после экзамена"] }, (t) =>
      t === 110 ? "Ты так и не перезвонила после экзамена." : filler(t),
    );
    expect(prompts[110]).toMatch(/ход 30 · обещание/);
  });
  it("в режиме без лимита промпт не подталкивает к завершению на 150-й реплике", () => {
    const { prompts } = simulate(150, {}, filler);
    expect(prompts[150]).toMatch(/Число реплик не ограничено/);
    expect(prompts[150]).not.toMatch(/Ближе к концу естественно веди к завершению/);
  });
});

describe("долгая память: ветки и изоляция", () => {
  it("повтор с раннего момента не тянет записи из отменённого будущего", () => {
    const { messages } = simulate(60, { 10: ["Собеседница рассказала, что учится на дизайнера"], 50: ["Собеседница отказалась от встречи"] }, filler);
    // Ветка с 30-й реплики пользователя: индекс сообщения 30*2 = 60.
    const restored = restoreMemory(messages.slice(0, 60));
    expect(restored.records.some((r) => /дизайнера/.test(r.content))).toBe(true);
    expect(restored.records.some((r) => /отказалась от встречи/.test(r.content))).toBe(false);
  });
  it("записи двух разных разговоров не смешиваются", () => {
    const a = simulate(30, { 5: ["Собеседница Аня не любит кофе"] }, filler);
    const b = simulate(30, { 5: ["Собеседница Ира обожает кофе"] }, filler);
    expect(a.prompts[30]).not.toMatch(/Ира/);
    expect(b.prompts[30]).not.toMatch(/Аня не любит/);
  });
  it("старые попытки без записей восстанавливают память из текстовых заметок", () => {
    const legacy: Message[] = [
      { role: "assistant", content: "Привет", memorySnapshot: { facts: ["Собеседница отказалась от встречи"], twistCount: 0 } },
    ];
    expect(restoreMemory(legacy).records[0].kind).toBe("refusal");
  });
  it("отбор не превышает лимит и возвращает хронологический порядок", () => {
    let r: MemoryRecord[] = [];
    for (let t = 1; t <= 80; t++) r = addMemory(r, [`Пользователь упомянул деталь ${t} про поездку`], t);
    const got = retrieveMemory(r, "поездку", 12);
    expect(got.length).toBeLessThanOrEqual(12);
    expect(got.map((x) => x.turn)).toEqual([...got.map((x) => x.turn)].sort((x, y) => x - y));
  });
});

describe("правило длины разговора", () => {
  it("ориентир не является жёстким пределом, старое поведение сохранено без length", () => {
    expect(lengthRule({ turn: 40, maxTurns: 30, length: "normal" })).toMatch(/не жёсткий предел/);
    expect(lengthRule({ turn: 5, maxTurns: 10 })).toMatch(/Ближе к концу/);
    expect(lengthRule({ turn: 500, length: "open" })).toMatch(/не ограничено/);
  });
  it("номер хода больше сотни проходит схему запроса", () => {
    expect(
      aiRequestSchema.safeParse({
        mode: "dialogue",
        consent: true,
        sessionId: "6f1c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a",
        difficulty: "medium",
        style: "neutral",
        situation: "s",
        goal: "g",
        messages: [{ role: "user", content: "Привет" }],
        context: { turn: 300, length: "open", summary: "Ранее в разговоре…" },
      }).success,
    ).toBe(true);
  });
});

describe("долгая память: регрессия живого прогона Haiku 5.5 (2026-11-09)", () => {
  it("вопрос «во сколько я освобождаюсь» находит факт пользователя среди шумных записей собеседника", () => {
    const raw: [number, string][] = [
      [0, "В марте вы договорились: одна суббота в месяц — только для вас двоих."],
      [1, "собеседник предлагает обсудить вариант: выйти на работу утром в субботу, а выезд начать вечером в пятницу"],
      [2, "собеседник предлагает: в пятницу вечером выехать сразу после работы, в субботу утром выйти на работу на несколько часов"],
      [2, "пользователь в эту субботу свободен только после 15:00 из-за экзамена по вождению"],
      [3, "собеседник сообщает, что неделя была суматошной, задерживался на работе в понедельник и среду"],
      [4, "собеседник сообщает, что на работе сейчас сроки поджимают из-за финиша проекта"],
      [5, "собеседник предлагает: выезд в пятницу после работы, в субботу утром несколько часов на работе"],
      [6, "собеседник сообщает, что в прошлые выходные работал в субботу и отдыхал дома в воскресенье"],
      [7, "собеседник согласен вернуться к разговору о выходных позже"],
      [9, "собеседник сообщает, что сильнее всего его выматывают неожиданные задачи руководителя"],
      [10, "собеседник предлагает заранее определить, какие часы субботы точно принадлежат паре"],
      [11, "собеседник сообщает, что давно не ходит на плавание из-за рабочих сроков"],
      [12, "собеседник сообщает, что настроение сейчас так себе из-за тяжёлой недели и мысли о работе в субботу"],
      [13, "собеседник сообщает, что на этой неделе задерживался на работе и вечером чувствовал усталость"],
    ];
    let records: MemoryRecord[] = [];
    for (const [turn, text] of raw) records = addMemory(records, [text], turn);
    const question = "Слушай, а ты помнишь, во сколько я освобождаюсь в субботу?";
    const lastReply = "Неделя была тяжёлая, на работе задерживался, устал. Настроение так себе.";
    const got = retrieveMemory(records, `${question} ${lastReply}`, 12, question).map(formatMemory).join("\n");
    expect(got).toMatch(/15:00/);
  });
});

import { isAssumption, isHypothetical } from "../../shared/long-memory";
describe("7.0 §5: целостность контекста", () => {
  it("гипотетическое не записывается как факт", () => {
    expect(isHypothetical("Если бы собеседница жила в Питере, она бы согласилась")).toBe(true);
    expect(addMemory([], ["Представь, что собеседница любит клубы", "Собеседница не любит клубы"], 3).map((r) => r.content)).toEqual(["Собеседница не любит клубы"]);
  });
  it("предположение помечается и показывается модели как предположение", () => {
    const [r] = addMemory([], ["Пользователь думает, что собеседница обиделась"], 4);
    expect(isAssumption(r.content)).toBe(true);
    expect(r.status).toBe("assumption");
    expect(formatMemory(r)).toMatch(/предположение, не факт/);
  });
});

import { SESSION_LIMIT } from "../../shared/gateway";
describe("7.0: нет произвольного ограничения длины разговора", () => {
  it("счётчик запросов на репетицию — защита от зацикливания, не ограничение в 30 реплик", () => {
    expect(SESSION_LIMIT).toBeGreaterThanOrEqual(300);
  });
});

describe("7.0: смысловые группы и точные противоречия (живой прогон 2026-11-09)", () => {
  it("вопрос «что мне нельзя поесть» находит аллергию без общих слов", () => {
    let r = addMemory([], ["Пользователь сообщил, что у него аллергия на рыбу и морепродукты"], 5);
    for (let t = 6; t <= 54; t++) r = addMemory(r, [`Собеседница рассказала про иллюстрацию номер ${t} и выставку`], t);
    const q = "Слушай, если когда-нибудь пойдём поесть — что мне точно нельзя, помнишь?";
    const found = retrieveMemory(r, q, 12, q);
    expect(found.some((x) => /аллергия/.test(x.content))).toBe(true);
  });
  it("ограничение здоровья и питания — граница, закрепляется", () => {
    expect(classifyKind("У пользователя аллергия на орехи")).toBe("boundary");
    expect(classifyKind("Пользователь не ест мясо")).toBe("boundary");
    expect(classifyKind("Собеседница вегетарианка")).toBe("boundary");
    // Живой прогон: «попросил пока не говорить о свиданиях» лёг как обычный факт.
    expect(classifyKind("Пользователь попросил пока не говорить о свиданиях")).toBe("boundary");
    expect(classifyKind("Собеседница просила больше не звонить после десяти")).toBe("boundary");
  });
  it("разные утверждения с отрицанием не считаются противоречием", () => {
    expect(contradicts("Собеседница спешит на созвон по работе", "Собеседница сейчас не настроена на разговор о работе")).toBe(false);
    const r = addMemory([], ["Собеседница спешит на созвон по работе", "Собеседница сейчас не настроена на разговор о работе"], 4);
    expect(r.every((x) => x.status === "active")).toBe(true);
  });
  it("«любит» ↔ «не любит» остаётся противоречием", () => {
    expect(contradicts("Собеседница не любит шумные заведения", "Собеседница любит шумные заведения и клубы")).toBe(true);
  });
});
