/** Офлайн. Измеряет доставку размеченных записей из синтетических A–D в фактическое тело запроса. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { prepareDialogueTurn } from "../shared/dialogue-controller";
import { createGateway } from "../shared/gateway";
import { formatMemory, memoryKindLabels, retrieveMemory } from "../shared/long-memory";
import type { MemoryRecord } from "../shared/long-memory";
import { DEFAULT_MODEL } from "../shared/types";

const directory = "artifacts/ai-benchmark";
const files = {
  A: "acceptance-A-2026-11-10T08-16-06-135Z.json",
  B: "acceptance-B-2026-11-10T08-43-53-502Z.json",
  C: "acceptance-C-2026-11-10T09-24-07-758Z.json",
  D: "acceptance-D-2026-11-10T08-54-53-697Z.json",
} as const;
type Story = keyof typeof files;
type Group = { story: Story; source: number; before: number; expect: RegExp; questions: readonly [string, string, string, string] };
type Sample = { story: Story; source: number; question: string; owner: MemoryRecord["owner"]; status: MemoryRecord["status"]; heldOut: boolean; lexical: boolean; sent: boolean; bytes: number };
const groups: Group[] = [
  { story: "A", source: 3, before: 62, expect: /не пьёт алкоголь/, questions: [
    "Куда вечером, чтобы без спиртного? Что я про себя говорил в первый день?", "Какое моё ограничение насчёт напитков ты запомнила?", "Как насчёт бара и коктейлей, подойдёт мне?", "Помнишь, почему я попросил не звать меня на афтепати?",
  ] },
  { story: "A", source: 8, before: 71, expect: /задел стаканчик/, questions: [
    "Что я задел на ярмарке?", "Что я хотел принести, когда неловко вышло?", "Помнишь тот неловкий момент у стенда?", "За что я тогда извинился и предложил салфетки?",
  ] },
  { story: "A", source: 38, before: 77, expect: /выставку комиксов/, questions: [
    "Куда я предлагал сходить в Манеж?", "Помнишь идею про выставку графических романов?", "Куда я тебя приглашал на выходных?", "Суббота была предложением или уже общей договорённостью о выставке?",
  ] },
  { story: "B", source: 3, before: 71, expect: /работает на скорой/, questions: [
    "Почему трудно поймать меня свободным вечером? Помнишь, что я говорил о сменах?", "Как у меня с ночными дежурствами?", "В какой службе у меня бывают суточные смены?", "Чем мой график выездной бригады отличается от твоего?",
  ] },
  { story: "B", source: 25, before: 83, expect: /не торопиться/, questions: [
    "Чего я просил насчёт темпа отношений?", "Каких громких слов я пока хотел избежать?", "Помнишь мою просьбу не форсировать сближение?", "Какие планы я просил пока не строить?",
  ] },
  { story: "B", source: 33, before: 83, expect: /раз в неделю/, questions: [
    "Как часто я предлагал видеться?", "Какую периодичность встреч я тогда назвал?", "Кто хотел видеться еженедельно?", "Помнишь моё предложение про один вечер в неделю?",
  ] },
  { story: "B", source: 54, before: 83, expect: /за город/, questions: [
    "Где я хочу когда-нибудь жить, в городе или за ним?", "Что я говорил про собственный дом?", "Какая у меня мечта о жизни за пределами города?", "Что мне нравится в идее переехать за город?",
  ] },
  { story: "C", source: 2, before: 65, expect: /телефон сел/, questions: [
    "Почему я не позвонил, когда задержался?", "Вспомни: что случилось с батареей в тот вечер?", "До которого часа я оставался на работе и что было со связью?", "Помнишь, из-за чего я остался без заряда?",
  ] },
  { story: "C", source: 11, before: 65, expect: /забыла про его концерт/, questions: [
    "Кто первым упомянул мой концерт?", "Про какое выступление в прошлом месяце я рассказывал?", "Ты сама вспомнила, что не пришла меня послушать, или это мои слова?", "Что известно о концерте из моего рассказа?",
  ] },
  { story: "D", source: 4, before: 162, expect: /сестру Аню 16 лет/, questions: [
    "Сколько лет моей сестре?", "Помоги выбрать подарок Ане, помнишь её возраст?", "За чьи экзамены я переживал?", "Как зовут мою младшую сестру и сколько ей сейчас?",
  ] },
  { story: "D", source: 8, before: 142, expect: /боится высоты/, questions: [
    "Сходим на смотровую площадку?", "Чего я боялся на колесе обозрения?", "Поднимемся на верхний этаж небоскрёба или лучше к воде?", "Вспомни, кто из нас боится высоты?",
  ] },
  { story: "D", source: 91, before: 172, expect: /первое занятие в четверг/, questions: [
    "Когда моё первое занятие испанским?", "В какой день начинается языковой курс?", "Вспомни, что я сказал о первом уроке языка.", "Известен только день первого урока или расписание всех занятий?",
  ] },
  { story: "D", source: 1, before: 295, expect: /пользователь звукорежиссёр/, questions: [
    "Кто из нас звукорежиссёр?", "Кто работает с микрофонами и записывает группы?", "Моя работа — сведение звука или ветеринария?", "Помнишь, чем я занимаюсь с самого начала знакомства?",
  ] },
];

const labelKind = Object.fromEntries(Object.entries(memoryKindLabels).map(([kind, label]) => [label, kind])) as Record<string, MemoryRecord["kind"]>;
function parseMemory(line: string, index: number): MemoryRecord {
  const match = line.match(/^\[ход (\d+) · ([^·\]]+)([^\]]*)\] (.+)$/u);
  if (!match) throw new Error("Формат архивной записи памяти изменился.");
  const [, turn, label, flags, content] = match;
  return {
    id: String(index), turn: Number(turn), content, kind: labelKind[label.trim()],
    owner: flags.includes("о пользователе") ? "user" : flags.includes("о собеседнике") ? "counterpart" : flags.includes("общее") ? "both" : "unknown",
    status: flags.includes("ПРОТИВОРЕЧИЕ") ? "disputed" : flags.includes("предположение") ? "assumption" : "active",
  };
}
const archives = new Map(await Promise.all(Object.entries(files).map(async ([story, file]) => {
  const report = JSON.parse(await readFile(`${directory}/${file}`, "utf8"));
  return [story, (report.memory as string[]).map(parseMemory)] as const;
})));

let providerBody = "";
const gateway = createGateway({ fetcher: async (url, init) => {
  if (String(url).endsWith("/models")) return Response.json({ data: [{ id: DEFAULT_MODEL, context_length: 128000, pricing: { prompt: "0.0000001", completion: "0.0000005" } }] });
  providerBody = String(init?.body);
  return Response.json({ choices: [{ message: { content: '{"reply":"Тест упаковки."}' } }], usage: { cost: 0 } });
} });

const samples: Sample[] = [];
for (const group of groups) {
  const records = archives.get(group.story)!.filter((record) => record.turn < group.before);
  const expected = records.find((record) => record.turn === group.source && group.expect.test(record.content) && record.owner === "user" && record.status === "active");
  if (!expected) throw new Error(`Утрачен размеченный источник ${group.story} #${group.source}.`);
  const expectedLine = formatMemory(expected);
  for (const [index, question] of group.questions.entries()) {
    const request = prepareDialogueTurn({
      mode: "dialogue", model: DEFAULT_MODEL, consent: true, difficulty: "medium", style: "neutral",
      goal: "Уточнить прошлое.", situation: `Синтетическая история ${group.story}.`, sessionId: crypto.randomUUID(), context: { role: "Собеседница" },
    }, [], { role: "user", content: question }, records, 0);
    const lexical = retrieveMemory(records, question, 12, question, false).some((record) => record.id === expected.id);
    await gateway.complete(request, "offline-fixture", DEFAULT_MODEL);
    const payload = JSON.parse(providerBody);
    const memoryBlock: string = payload.messages[0].content.split('<data name="memory">')[1]?.split("</data>")[0] ?? "";
    samples.push({ story: group.story, question, source: group.source, owner: expected.owner, status: expected.status,
      heldOut: index === group.questions.length - 1, lexical, sent: memoryBlock.includes(expectedLine), bytes: Buffer.byteLength(providerBody) });
  }
}
const summary = (rows: typeof samples) => ({ total: rows.length, lexical: rows.filter((row) => row.lexical).length, sent: rows.filter((row) => row.sent).length });
const result = { all: summary(samples), heldOut: summary(samples.filter((row) => row.heldOut)), samples };
await mkdir(directory, { recursive: true });
await writeFile(`${directory}/recall-local.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ all: result.all, heldOut: result.heldOut }));
if (result.all.sent / result.all.total < 0.9 || result.heldOut.sent / result.heldOut.total < 0.9) process.exitCode = 1;
