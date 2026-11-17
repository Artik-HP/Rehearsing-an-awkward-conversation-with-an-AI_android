import { describe, expect, it } from "vitest";
import { prepareDialogueTurn, rememberDialogueTurn } from "../../shared/dialogue-controller";
import { restoreMemory } from "../../shared/conversation-memory";
import { possibleFactConfusion } from "../../shared/fact-guard";
import { femaleSelfSlips } from "../../shared/speech-variety";
import { addMemory } from "../../shared/long-memory";
import type { MemoryRecord } from "../../shared/long-memory";
import type { AIRequest, Message } from "../../shared/types";

const template: Omit<AIRequest, "messages"> = {
  mode: "dialogue", consent: true, style: "neutral", difficulty: "medium",
  situation: "Игорь и Марина знакомятся.", goal: "Договориться о прогулке.",
  sessionId: "cc891378-4549-4d6d-b1af-b3bfd5211e4b", context: { role: "Марина, ветеринар" },
};

describe("контроллер диалога", () => {
  it("не возвращает отзыв через другую запись с общей исходной цитатой", () => {
    const source = { historyId: "history", branchId: "main", scene: 1, messageId: "before", author: "user" as const, quote: "У меня есть закрытая деталь про адрес. Мы обсуждали расписание." };
    const privateNote: MemoryRecord = { id: "old", owner: "user", status: "active", kind: "fact", turn: 1, content: "закрытая деталь про адрес", revoked: true, source };
    const publicNote: MemoryRecord = { id: "public", owner: "both", status: "active", kind: "event", turn: 1, content: "Обсудили расписание", source };
    const prepared = prepareDialogueTurn(template, [{ id: source.messageId, role: "user", content: source.quote }], {
      role: "user", content: "Помнишь, что было с расписанием?",
    }, [privateNote, publicNote], 12);
    expect(prepared.context?.memory?.join(" ")).toContain("Обсудили расписание");
    expect(JSON.stringify(prepared)).not.toContain("закрытая деталь");
  });
  it("связывает запись с автором и пропускает выдуманный день из C #65", () => {
    const user = { id: "user-65", role: "user", content: "Не хочу, чтобы ты снова ждала до одиннадцати и гадала, где я." } as const;
    const assistant = { id: "assistant-65", role: "assistant", content: "Да, я всё ещё злюсь из-за субботы." } as const;
    const { records } = rememberDialogueTurn([], 65, user, assistant, [
      "Пользователь сообщил, что ужин был в субботу",
      "Пользователь не хочет, чтобы Катя ждала до одиннадцати",
    ], { historyId: "history-c", branchId: "branch-c", scene: 6 });
    expect(records).toHaveLength(1);
    expect(records[0].source).toEqual({ historyId: "history-c", branchId: "branch-c", scene: 6, messageId: "user-65", author: "user", quote: user.content });
  });
  it("сверяет возраст цифрами с исходным числительным из D #4", () => {
    const user: Message = { id: "D4", role: "user", content: "У меня есть младшая сестра Аня, ей шестнадцать, я за неё переживаю." };
    const reply: Message = { role: "assistant", content: "Поняла." };
    const { records } = rememberDialogueTurn([], 4, user, reply, ["У пользователя сестра Аня, 16 лет", "У пользователя сестра Аня, 26 лет"], { historyId: "D", branchId: "D-first", scene: 1 });
    expect(records.map((record) => record.content)).toEqual(["У пользователя сестра Аня, 16 лет"]);
    expect(records[0].source?.messageId).toBe("D4");
  });

  it("отличает час окончания от длительности ожидания из C #15", () => {
    const user: Message = { id: "C15-user", role: "user", content: "Ты же ждала до одиннадцати вечера." };
    const position = { historyId: "C", branchId: "C-third", scene: 3 };
    const remember = (content: string) => rememberDialogueTurn([], 15, user, { id: "C15-reply", role: "assistant", content }, [
      "Собеседница ждала одиннадцать часов",
      "Собеседница ждала до одиннадцати вечера",
    ], position).records;
    expect(remember("В тот вечер я ждала до одиннадцати вечера.")).toHaveLength(1);
    expect(remember("В тот вечер я ждала до одиннадцати вечера.")[0].content).toBe("Собеседница ждала до одиннадцати вечера");
    expect(remember("Я 11 часов ждала.").some((record) => record.content === "Собеседница ждала одиннадцать часов")).toBe(true);
  });

  it("не превращает беспокойство о сестре в причину недосыпа из D #89", () => {
    const user: Message = { id: "D36", role: "user", content: "Да, в последние недели так себе, если честно. Аня кажется спокойнее меня, я сам ночами думаю про её экзамены." };
    const reply: Message = { id: "D36-reply", role: "assistant", content: "Ночами думать про экзамены сестры — это долго." };
    const { records } = rememberDialogueTurn([], 36, user, reply, ["Пользователь в последние недели плохо высыпается из-за мыслей об экзаменах сестры Ани"], { historyId: "D", branchId: "D-third", scene: 3 });
    expect(records[0]).toMatchObject({ status: "assumption" });
    expect(records[0].source).toBeUndefined();
  });

  it("сохраняет степень обещания из D #74", () => {
    const user: Message = { id: "D74", role: "user", content: "Ладно, не буду сидеть до последнего, обещаю попробовать." };
    const reply: Message = { id: "D74-reply", role: "assistant", content: "Хорошо, буду рада." };
    const position = { historyId: "D", branchId: "D-fourth", scene: 4 };
    const remember = (candidate: string) => rememberDialogueTurn([], 74, user, reply, [candidate], position).records[0];
    expect(remember("Пользователь обещает не засиживаться в монтажке до последнего")).toMatchObject({ status: "assumption" });
    expect(remember("Пользователь обещает попробовать не сидеть до последнего")).toMatchObject({ status: "active", source: { messageId: "D74" } });
  });

  it("сохраняет намерение попробовать, без обещания на исходном D #282", () => {
    const user: Message = { id: "D282", role: "user", content: "Пять минут тишины без наушников попробую сегодня, честно." };
    const reply: Message = { id: "D282-reply", role: "assistant", content: "Попробуй, Игорь." };
    const position = { historyId: "D", branchId: "D25", scene: 25 };
    const intended = "Пользователь хочет попробовать сегодня пять минут тишины без наушников";
    const exaggerated = "Пользователь пообещал попробовать сегодня пять минут тишины без наушников";
    const { records } = rememberDialogueTurn([], 282, user, reply, [exaggerated, intended], position);
    expect(records.map((record) => record.content)).toEqual([intended]);
    expect(records[0]).toMatchObject({ status: "active", source: { messageId: "D282", quote: user.content } });
  });

  it("передаёт исходное предложение о салфетках после перехода к новой встрече", () => {
    const user: Message = { id: "A8", role: "user", content: "Ой! Я, кажется, задел твой стаканчик… Прости, пожалуйста, давай я салфетки принесу." };
    const reply: Message = { id: "A8-reply", role: "assistant", content: "Салфетки не нужно, я сама уже тянусь к бумажным." };
    const { records } = rememberDialogueTurn([], 8, user, reply, [], { historyId: "A", branchId: "A-first", scene: 1 });
    expect(records[0]).toMatchObject({ kind: "event", status: "active", source: { messageId: "A8", quote: user.content } });
    const next = prepareDialogueTurn(template, [], { role: "user", content: "Помнишь, как я задел твой стаканчик на ярмарке?" }, records, 80);
    expect(next.context?.quotes).toContain(`[реплика 8, пользователь] «${user.content}»`);
    expect(next.context?.memory?.join(" ")).not.toMatch(/принёс салфетки/iu);
  });

  it("при сомнении в редкой детали сохраняет старый источник комикса из A #44", () => {
    const quote = "Унёс пару книжек по инженерным сметам, а ещё старый комикс про космонавтов.";
    const source = { messageId: "A44", author: "user" as const, quote, historyId: "A", branchId: "A-second", scene: 2 };
    let records = addMemory([], ["Пользователь принёс с ярмарки старый комикс про космонавтов"], 44);
    records[0] = { ...records[0], source };
    for (let turn = 60; turn < 83; turn++) {
      records = addMemory(records, [`Пользователь пообещал посмотреть в субботу вариант ${turn}, если что-то останется в памяти`], turn);
    }
    const current: Message = { role: "user", content: "Про космонавтов я сам такого не помню, но если в твоих словах что-то есть, посмотрю с интересом." };
    const next = prepareDialogueTurn(template, [{ role: "assistant", content: "Комикс про космонавтов захвати, я помню." }], current, records, 81);
    expect(next.context?.quotes).toContain(`[реплика 44, пользователь] «${quote}»`);
  });

  it("сохраняет точное время доступности со второго хода эталона при пустом newFacts", () => {
    const quote = "Кстати, в эту субботу я свободен(на) только после 15:00 — до этого у меня экзамен по вождению.";
    const position = { historyId: "weekend", branchId: "weekend", scene: 1 };
    const user: Message = { role: "user", id: "weekend-2", content: quote };
    const reply: Message = { role: "assistant", id: "weekend-2-reply", content: "Тогда обсуждаем вторую половину дня." };
    const { records } = rememberDialogueTurn([], 2, user, reply, [], position);
    expect(records[0]).toMatchObject({ status: "active", source: { messageId: "weekend-2", quote } });
    const recall = prepareDialogueTurn(template, [], { role: "user", content: "Помнишь, во сколько я освобождаюсь в субботу?" }, records, 13);
    expect(recall.context?.memory?.[0]).toContain("после 15:00");
    expect(recall.context?.quotes?.[0]).toContain(quote);
  });

  it("указывает исходную встречу, если пользователь действительно сказал «сегодня»", () => {
    const user: Message = { id: "prior", role: "user", content: "Сегодня работаю над сведением клиента, вечером буду у компьютера." };
    const reply: Message = { id: "prior-reply", role: "assistant", content: "Понятно." };
    const record = "Пользователь сегодня работает над сведением клиента";
    const { records } = rememberDialogueTurn([], 181, user, reply, [record], { historyId: "D", branchId: "D13", scene: 13 });
    const next = prepareDialogueTurn(template, [], { role: "user", content: "Когда я говорил, что буду у компьютера?" }, records, 190);
    expect(next.context?.memory).toContain(`[ход 181 · факт · о пользователе · встреча 13] ${record}`);
  });

  it("не подтверждает запись со словом «сегодня» по посторонней реплике D #181", () => {
    const user: Message = { id: "D181", role: "user", content: "Совет дельный, я так и делаю: закидываю трек в телефон и слушаю в наушниках на улице. Утром жду твоего сообщения, не переживай, что вечер может не сложиться. Хорошо, что ты написала прямо." };
    const reply: Message = { id: "D181-reply", role: "assistant", content: "Спасибо, что понимаешь. Утром напишу, как я себя чувствую, и тогда станет ясно, получится ли у реки. Удачи с басами, и не сиди за сведением до ночи, а то уши устанут сильнее, чем спина после смены." };
    const candidate = "пользователь сегодня работает над сведением клиента и вечером будет у компьютера";
    const { records } = rememberDialogueTurn([], 181, user, reply, [candidate], { historyId: "D", branchId: "D13", scene: 13 });
    expect(records).toEqual([]);
  });

  it("явно передаёт ограничение владельца при предложении высокой площадки", () => {
    const records = addMemory([], ["Пользователь боится высоты"], 1);
    const prepare = (content: string, memory = records) => prepareDialogueTurn(template, [], { role: "user", content }, memory).context;
    expect(prepare("Нашёл новую смотровую площадку на крыше. Сходим туда?")?.revisitUserBoundary).toBe("height");
    expect(prepare("Сходим к реке, без крыши?")?.revisitUserBoundary).toBeUndefined();
    expect(prepare("Может, сходим на смотровую площадку?", addMemory([], ["Собеседница боится высоты"], 1))?.revisitUserBoundary).toBeUndefined();
  });

  it("учитывает трезвость в предложении выпить и пропускает безалкогольные планы", () => {
    const records = addMemory([], ["Пользователь не пьёт алкоголь"], 1);
    const prepare = (content: string) => prepareDialogueTurn(template, [], { role: "user", content }, records).context;
    expect(prepare("Сходим в бар за коктейлем?")?.revisitUserBoundary).toBe("alcohol");
    expect(prepare("Давай попросим бариста сделать чай")?.revisitUserBoundary).toBeUndefined();
    expect(prepare("Сходим в бар за безалкогольным коктейлем?")?.revisitUserBoundary).toBeUndefined();
  });

  it("не смешивает одинаковые ограничения двух участников", () => {
    const records = addMemory([], ["Пользователь боится высоты", "Собеседница боится высоты"], 8);
    expect(records.map((record) => record.owner)).toEqual(["user", "counterpart"]);
    expect(possibleFactConfusion("Я не люблю высоту.", "Пойдём на крышу?", records)).toBe(false);
    expect(possibleFactConfusion("Я не люблю высоту.", "Пойдём на крышу?", records.slice(0, 1))).toBe(true);
    const height = addMemory([], ["Пользователь старается не подниматься на открытые крыши"], 1);
    expect(possibleFactConfusion("Я же говорила, что стараюсь не лезть на открытые крыши.", "Сходим на смотровую?", height)).toBe(true);
    expect(possibleFactConfusion("Я стараюсь не лезть на открытые крыши.", "Сходим на смотровую?", height)).toBe(true);
  });
  it("сохраняет прямую границу без newFacts и не выводит её из цитаты или условия", () => {
    const position = { historyId: "history", branchId: "branch", scene: 1 };
    const reply: Message = { id: "reply", role: "assistant", content: "Поняла." };
    const extract = (content: string) => rememberDialogueTurn([], 1, { id: "user", role: "user", content }, reply, [], position).records;
    expect(extract("Я боюсь высоты.")[0].source?.quote).toBe("Я боюсь высоты.");
    expect(extract("Я не пью алкоголь, поэтому мне подойдёт чай.")[0].source?.quote).toBe("Я не пью алкоголь, поэтому мне подойдёт чай.");
    expect(extract("Я не пью алкоголь, если я за рулём.")).toEqual([]);
    expect(extract("Марина сказала: «Я боюсь высоты»." )).toEqual([]);
  });

  it("закрепляет прямые границы длинного диалога, даже если модель вернула непроверенную подробность", () => {
    const position = { historyId: "long", branchId: "long", scene: 1 };
    const reply: Message = { role: "assistant", id: "reply", content: "Поняла." };
    const allergy = "Кстати, я совсем не ем рыбу и морепродукты — у меня аллергия.";
    const boundary = "Слушай, давай пока без свиданий, ладно? Мне сейчас не до этого, просто приятно поболтать.";
    const { records } = rememberDialogueTurn([], 5, { role: "user", id: "long-5", content: allergy }, reply,
      ["пользователь не ест рыбу и морепродукты из-за аллергии"], position);
    expect(records[0]).toMatchObject({ owner: "user", kind: "boundary", status: "active", source: { quote: allergy } });
    const restored = rememberDialogueTurn(records, 15, { role: "user", id: "long-15", content: boundary }, reply,
      ["пользователь попросил пока без свиданий и хочет просто общаться, потому что ему сейчас не до этого"], position).records;
    const next = prepareDialogueTurn(template, [], { role: "user", content: "Что мне точно нельзя, помнишь?" }, restored, 54);
    expect(next.context?.memory?.some((line) => line.includes("аллергия на рыбу и морепродукты") && !line.includes("предположение"))).toBe(true);
    expect(restored.some((record) => record.content === "Пользователь просит пока без свиданий" && record.source?.quote === boundary && record.status === "active")).toBe(true);
  });
  it("записывает договорённость с двумя источниками, встречное условие оставляет предположением", () => {
    const user: Message = { id: "proposal", role: "user", content: "Давай встретимся у фонтана в субботу." };
    const candidate = ["Договорились встретиться у фонтана в субботу"];
    const position = { historyId: "same", branchId: "same", scene: 1 };
    const remember = (content: string) => rememberDialogueTurn([], 7, user, { id: "reply", role: "assistant", content }, candidate, position).records[0];
    expect(remember("Договорились, встретимся у фонтана в субботу.")).toMatchObject({
      status: "active", source: { messageId: "proposal", corroboration: { messageId: "reply" } },
    });
    expect(remember("Договорились, но только если в субботу не будет дождя.")).toMatchObject({ status: "assumption" });
  });

  it("выделяет присвоение работы из D #295 и сохраняет собственный пример Марины", () => {
    const user = "Сейчас сводим один проект на заказ, там вокал дважды переписывали, клиент всё никак не определится.";
    expect(possibleFactConfusion("Клиент, который переписывает вокал по три раза, у меня тоже бывает.", user, [])).toBe(true);
    expect(possibleFactConfusion("У нас в клинике владельцы тоже иногда передумывают. Сегодня привезли кота с больной лапой.", user, [])).toBe(false);
  });

  it("обнаруживает подмену профессии и рода без явного «я» из D #257", () => {
    const user = "Сравню с эталонным треком, посмотрю, что получится.";
    const reply = "Эталонный трек — правильный ход, сам так всегда делаю.";
    expect(possibleFactConfusion(reply, user, [])).toBe(true);
    expect(femaleSelfSlips([reply, "Ты сам так всегда делаешь?", "Эталонный трек, говоришь? Я в клинике сверяю результаты с прошлым осмотром."])).toEqual([1]);
  });

  it("проходит 300 ходов, переносит точную цитату и не возвращает отменённое будущее", () => {
    let records = addMemory([], [], 0);
    let history: Message[] = [];
    for (let turn = 1; turn <= 300; turn++) {
      const scene = Math.ceil(turn / 30);
      const offset = (scene - 1) * 30;
      if (turn > 1 && turn === offset + 1) history = [];
      const user: Message = { id: `user-${turn}`, role: "user", content: turn === 1 ? "Я боюсь высоты." : turn === 300 ? "Пойдём на крышу?" : `Мы обсудили варианты прогулки на ходе ${turn}.` };
      const reply: Message = { id: `reply-${turn}`, role: "assistant", content: "Я бы предложила прогуляться у воды." };
      const prepared = prepareDialogueTurn(template, history, user, records, offset);
      expect(prepared.messages.length).toBeLessThanOrEqual(14);
      expect(prepared.messages.at(-1)).toEqual({ role: "user", content: user.content });
      if (turn === 300) {
        expect(prepared.context?.quotes).toContain("[реплика 1, пользователь] «Я боюсь высоты.»");
        expect(prepared.context?.memory?.join(" ")).not.toContain("кинотеатр");
      }
      const candidates = turn === 1 ? ["Пользователь боится высоты"] : turn === 299 ? ["Собеседница предложила кинотеатр"] : [];
      records = rememberDialogueTurn(records, turn, user, reply, candidates, { historyId: "main", branchId: "branch", scene }).records;
      if (turn !== 299) history.push(user, { ...reply, memorySnapshot: { facts: [], records, twistCount: 0 } });
      if (turn === 299) records = restoreMemory(JSON.parse(JSON.stringify(history))).records;
      const parallel = prepareDialogueTurn(template, [], user, [], 0);
      expect(parallel.context?.memory).toEqual([]);
    }
    expect(records.find((record) => record.turn === 1)?.source?.messageId).toBe("user-1");
  });
});
