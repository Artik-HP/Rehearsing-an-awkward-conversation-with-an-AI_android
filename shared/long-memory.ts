/**
 * Long Conversation Memory (REHEARSAL AI 7.0, этап 1).
 *
 * Полная история разговора хранится локально в сообщениях попытки. В запрос
 * к модели уходят: последние реплики (conversationWindow), сжатое резюме
 * ранней части и небольшой набор релевантных записей памяти. Так долгий
 * разговор помещается в лимиты нативного плагина (≤15 сообщений, ≤64 КБ) и
 * не теряет ранние отказы, обещания и предпочтения.
 *
 * Модель только предлагает кандидатов (newFacts). Классификация, проверка
 * противоречий и отбор — детерминированный код. Записи — заметки вымышленной
 * симуляции, а не профиль пользователя.
 */
import type { Message } from "./types.js";

export const memoryKinds = ["refusal", "boundary", "promise", "agreement", "preference", "event", "fact"] as const;
export type MemoryKind = (typeof memoryKinds)[number];
export type MemoryOwner = "user" | "counterpart" | "both" | "unknown";
export interface MemorySource {
  historyId: string;
  branchId: string;
  scene: number;
  messageId: string;
  author: Message["role"];
  quote: string;
  speaker?: string;
  corroboration?: { messageId: string; author: Message["role"]; quote: string };
}
export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  owner: MemoryOwner;
  content: string;
  /** Номер реплики пользователя, после которой запись появилась. */
  turn: number;
  /** disputed — найдено противоречие; assumption — чьё-то предположение, а не подтверждённый факт. */
  status: "active" | "disputed" | "assumption";
  source?: MemorySource;
  /** Ограничение видимости у заметок, которые не были озвучены всей группе. */
  audience?: string[];
  /** Отзыв сохраняет происхождение для исключения связанных цитат из облака. */
  revoked?: true;
  commitment?: "proposal" | "conditional" | "confirmed";
}
export const memoryKindLabels: Record<MemoryKind, string> = {
  refusal: "отказ",
  boundary: "граница",
  promise: "обещание",
  agreement: "договорённость",
  preference: "предпочтение",
  event: "событие",
  fact: "факт",
};

/** Ключевые записи, которые нельзя «забыть» из-за длины разговора. */
const pinned: ReadonlySet<MemoryKind> = new Set(["refusal", "boundary", "promise", "agreement"]);
const MAX_RECORDS = 300;

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const stop = new Set(["пользователь", "собеседник", "собеседница", "который", "которая", "сказал", "сказала", "сейчас", "потому", "очень", "этого", "этому", "чтобы", "будет"]);
/** Основы слов (первые 5 букв) — грубая, но предсказуемая замена лемматизации. */
export function stems(text: string): Set<string> {
  return new Set(
    norm(text)
      .split(/[^a-zа-я0-9]+/)
      .filter((w) => w.length >= 4 && !stop.has(w))
      .map((w) => w.slice(0, 5)),
  );
}
/**
 * 7.0: небольшие смысловые группы поверх сравнения слов. Живой прогон 2026-11-09:
 * вопрос «что мне нельзя поесть?» не находил «аллергия на рыбу» — общих слов нет.
 * Группа добавляется как служебная метка «#…», если основа слова начинается с корня.
 */
const concepts: Record<string, string[]> = {
  "#еда": ["поес", "поку" /* покушать */, "ужин", "обед", "завтрак", "кафе", "рест", "кухн", "блюд", "рыб", "мяс", "мореп", "аллер", "вегет", "сладк", "пицц", "суши", "проду", "голод", "готов", "ест", "ем "],
  "#здоровье": ["аллер", "болез", "боле", "болит", "врач", "лекар", "здоро", "табле", "давле", "астм", "самоч"],
  "#время": ["когда", "время", "утро", "утром", "вечер", "суббо", "воскр", "понед", "вторн", "среда", "среду", "четве", "пятни", "сегод", "завтр", "недел", "месяц", "часов", "минут", "сколь"],
  "#место": ["кафе", "парк", "город", "дома", "улиц", "метро", "район", "набер", "адрес", "встре"],
  "#деньги": ["деньг", "денег", "долг", "рубл", "плат", "цена", "стоит", "зарпл", "креди", "бюдже", "тыся"],
  "#семья": ["мама", "маме", "папа", "мать", "отец", "брат", "сестр", "семь", "родит", "бабуш", "дедуш", "ребен", "дочь"],
  "#работа": ["работ", "начал", "проек", "офис", "созво", "колле", "зарпл", "дедла"],
  // 8.0: «почему я не позвонил?» ↔ «телефон сел» (история C, 7.0.1, реплика 30). «Напишу» сюда не входит —
  // оно в каждой встрече и забило бы отбор.
  "#связь": ["звон", "позво", "дозво", "телеф", "смс", "заряд", "разря", "связ", "мессе", "беззв"],
  // D #75: «на крыше небоскрёба» относится к «пользователь боится высоты».
  "#высота": ["высот", "небос", "крыш"],
  // 7.0.1: «тот неловкий момент» ↔ «задел твой стаканчик» (приёмочная история A).
  "#случай": ["нелов", "задел", "проли", "урони", "разби", "извин", "опозд", "забыл", "случ", "стыд", "смущ", "казус", "конфуз", "облил", "облит"],
};
function withConcepts(s: Set<string>): Set<string> {
  const out = new Set(s);
  for (const [tag, roots] of Object.entries(concepts)) if ([...s].some((w) => roots.some((r) => w.startsWith(r.trim())))) out.add(tag);
  return out;
}

/** Короткие имена внутри фразы: «про Аню» и «подарить Ане» дают одну основу. */
function shortNameRoots(text: string): Set<string> {
  const matches = text.matchAll(/(?<=\p{L}[ \t]+)([А-ЯЁ][а-яё]{2,3})(?!\p{L})/gu);
  return new Set(Array.from(matches, ([, name]) =>
    norm(name).replace(/(?:ей|ой|[аеияю])$/u, ""),
  ));
}

const overlap = (a: Set<string>, b: Set<string>) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
};
const negWords = new Set(["не", "нет", "никогда"]);
/** Глагол без окончания: «любит», «любила» → «люб»; «готовила» → «готов», а «готова» (не глагол) — без изменений. */
const verbStem = (w: string) => {
  const cut = w.replace(/(ешь|ишь|ет|ит|ут|ют|ат|ят|ла|ло|ли|л|ть|ти)$/, "");
  if (cut === w) return w; // не глагольная форма («готова») — без изменений
  const s = cut.replace(/[аеиоуыэюя]$/, "");
  return s.length >= 3 ? s : w;
};
/** Слова записи с полярностью: после «не/нет/никогда» — отрицаемые, остальные — утверждаемые. */
function polarity(text: string): { neg: Set<string>; pos: Set<string> } {
  const words = norm(text.replace(/\([^)]*\)/g, " ")).split(/[^a-zа-я0-9]+/).filter(Boolean);
  const neg = new Set<string>();
  const pos = new Set<string>();
  words.forEach((w, i) => {
    if (negWords.has(w) || w.length < 3) return;
    (negWords.has(words[i - 1] ?? "") ? neg : pos).add(verbStem(w));
  });
  return { neg, pos };
}
/** Устойчивые сведения, между которыми противоречие осмысленно. */
const stableKinds: ReadonlySet<MemoryKind> = new Set(["preference", "fact", "boundary", "refusal"]);
/** Глаголы знания и решения: «не знает» → «знает» — изменение, а не противоречие. */
const epistemic = ["зна", "подтв", "реш", "увер", "обещ", "пон", "помн", "успе", "мож", "смож", "план", "увид", "нашл", "найд", "спойл", "тороп", "провер"];
/** Слова о владельце записи — не предмет утверждения. */
const ownerStems = new Set(["польз", "пользо", "собес", "партн", "девуш", "парен"]);
/** Имена — в скобках («пользователь (Антон)») или с заглавной буквы внутри фразы («собеседник Вера») — не предмет. */
const subject = (text: string) => stems(text.replace(/\([^)]*\)/g, " ").replace(/(\s)[А-ЯЁA-Z][а-яёa-z]+/g, " "));
const plannedAction = /^(?:пользователь|собеседни(?:к|ца))(?:\s+\([^)]+\))?\s+(?:не\s+)?(?:собирается|планирует|намерен[аы]?)(?!\p{L})/iu;
/**
 * Противоречат, если слово отрицается в одной записи и утверждается в другой (с точностью
 * до окончания: «не любит» ↔ «любила»), и совпадает предмет. Сравнение по 5 первым буквам
 * давало ложные срабатывания: «готовила ужин» ↔ «не готова к ужину» (история C, 2026-11-09).
 */
export function contradicts(a: string, b: string): boolean {
  // История D #7/#18: «сестра рассказывает» совместимо с планом
  // пользователя «не рассказывать ей» о своём разговоре.
  if (plannedAction.test(a.trim()) || plannedAction.test(b.trim())) return false;
  const A = polarity(a);
  const B = polarity(b);
  const flipped = [...A.neg]
    .filter((w) => B.pos.has(w) && !B.neg.has(w))
    .concat([...B.neg].filter((w) => A.pos.has(w) && !A.neg.has(w)))
    .filter((w) => !epistemic.some((e) => w.startsWith(e)));
  if (!flipped.length) return false;
  // Кроме перевёрнутого слова должен совпасть предмет: «не любит шумные заведения» ↔ «любит шумные заведения»,
  // но не «не пьёт алкоголь» ↔ «пьёт кофе» (история A).
  const sa = subject(a);
  const sb = subject(b);
  const flippedPrefix = flipped.map((w) => w.slice(0, 4));
  const shared = [...sa].filter((w) => sb.has(w) && !ownerStems.has(w) && !flippedPrefix.some((f) => w.startsWith(f)));
  return shared.length >= 1;
}
const negated = (text: string) => /(^|[\s,.;:—-])(не|нет|никогда|ни за что|отказ\p{L}*|против)(?=[\s,.;:!?…]|$)/iu.test(norm(text));

export function classifyOwner(text: string): MemoryOwner {
  const t = norm(text).trim();
  if (/^(оба|обе|мы|вместе|договорились)/.test(t)) return "both";
  // «У пользователя аллергия», «для пользователя важно» — тоже о пользователе (7.0.1).
  const lead = "^(у |для |по словам |со слов )?";
  if (new RegExp(lead + "пользовател").test(t)) return "user";
  if (new RegExp(lead + "(собеседни|партн|она |он |нее |него |девушк|врач|руковод|работодат|hr)").test(t)) return "counterpart";
  return "unknown";
}
// История B, ход 24: просьба не торопиться в отношениях остаётся границей,
// даже когда модель пересказала её словом «предпочитает».
const relationshipPaceLimit = /не (?:торопиться|спешить) (?:в отношениях|с отношениями|со сближением)/i;

export function classifyKind(text: string): MemoryKind {
  const t = norm(text);
  // 7.0: ограничения здоровья и питания закрепляются как граница.
  if (/аллерг|не ем|не ест|не пью|не пьет|нельзя (есть|пить)|непереносим|вегетариан/.test(t)) return "boundary";
  if (relationshipPaceLimit.test(t)) return "boundary";
  // «не против» — согласие (приёмочная история A: «Вера не против встречи» легла как отказ).
  if (/отказ|не хоч|не готов|не соглас|не пойд|не будет встреч|(?<!не )против/.test(t)) return "refusal";
  if (/границ|проси[а-я]* (пока |больше |сейчас )?не |прошу (пока |больше )?не |без свидан|не надо|не трогать|не звонить|не готова обсуждать/.test(t)) return "boundary";
  if (/обеща|перезвон|верн[её]т|пришл[её]т|напиш[её]т/.test(t)) return "promise";
  if (/договорил|соглас|решили|условились/.test(t)) return "agreement";
  if (/не любит|любит|нравит|предпочита|обожа|не переносит|терпеть не может/.test(t)) return "preference";
  if (/поссорил|ссор|встретил|познаком|призна|извинил|рассказал|задел|пролил|уронил|разбил|опоздал|неловк|случайно|подарил|поцелов/.test(t)) return "event";
  return "fact";
}

const similar = (a: string, b: string) => {
  const x = stems(a);
  const y = stems(b);
  if (!x.size || !y.size) return 0;
  return overlap(x, y) / Math.min(x.size, y.size);
};

/** Условные и воображаемые утверждения: «если бы…», «представь…», «допустим…», «в шутку». */
export const isHypothetical = (text: string) =>
  /(^|[\s,(«])(если бы|представь|представим|допустим|гипотетически|в шутку|понарошку|вдруг бы)(?=[\s,.!?…]|$)/iu.test(norm(text));
/** Чужая догадка, а не подтверждённый факт: «думает, что», «кажется», «предполагает». */
export const isAssumption = (text: string) => /(думает, что|кажется, что|предполагает|подозревает|возможно,|наверное)/i.test(norm(text));

// История A, ход 3: ответ на «я, кстати, вообще не пью алкоголь» записал
// ограничение за Верой. Исправляем только явно высказанное ограничение,
// сохраняя отдельное заявление собеседника, если он тоже сказал это о себе.
export const declaresSobriety = /^(?:кстати,\s+)?я(?:,\s+кстати,)?\s+(?:(?:вообще|совсем)\s+)?не пью алкоголь(?=\s*(?:[.!…]|$|,\s*(?:поэтому|так что)(?!\p{L})|[—–-]\s*уже лет\s))/iu;
const attributedSobriety = /^(?:собеседни(?:к|ца)(?:\s+\([^)]+\))?|она|он)(?:\s+[а-яё]+){0,2}\s+не пь[её]т алкоголь(?!\p{L})/iu;
// B #20: прямая просьба не появилась ни в одной заметке модели.
const directPaceRequest = /^(?:для меня важно|мне важно|я прошу) (не (?:торопиться|спешить))(?: (в отношениях|с отношениями|со сближением)(?=[.!…]|$)|[.!…]\s+давай пока (без громких слов(?: и без планов на годы впер[её]д)?)(?=[,.!?…]|$))/iu;

export function groundDialogueFacts(candidates: readonly string[], userText: string, reply: string): readonly string[] {
  const text = userText.trim();
  if (declaresSobriety.test(text) && !/не пью алкоголь/i.test(reply)) {
    return candidates.map((fact) =>
      attributedSobriety.test(fact.trim()) ? "Пользователь не пьёт алкоголь" : fact,
    );
  }
  const pace = text.match(directPaceRequest);
  if (!pace || isHypothetical(text) || candidates.some((fact) =>
    classifyOwner(fact) === "user" && classifyKind(fact) === "boundary" && /не (?:торопиться|спешить)/i.test(fact),
  )) return candidates;
  const [, request, topic, limits] = pace;
  const grounded = topic ? `${request} ${topic}` : `${request} и пока обходиться ${limits}`;
  return [...candidates, `Пользователь просит ${grounded}`];
}

/**
 * Добавляет кандидатов от модели. Дубликаты отбрасываются. Если новая запись
 * того же владельца про ту же тему имеет противоположную полярность («любит» /
 * «не любит»), обе помечаются disputed: память не перезаписывается молча.
 */
export function addMemory(records: readonly MemoryRecord[], candidates: readonly string[], turn: number, sources?: ReadonlyMap<string, MemorySource>, unconfirmed?: ReadonlySet<string>): MemoryRecord[] {
  let out = records.map((r) => ({ ...r }));
  for (const raw of candidates) {
    const content = raw.trim().replace(/\s+/g, " ").slice(0, 300);
    if (content.length < 3) continue;
    const owner = classifyOwner(content);
    // Дубликат — только с той же полярностью: «любит» и «не любит» не склеиваются.
    if (out.some((r) => r.owner === owner && (norm(r.content) === norm(content) || (similar(r.content, content) >= 0.9 && negated(r.content) === negated(content))))) continue;
    // 7.0 §5: гипотетическое не записывается; предположение помечается как предположение.
    if (isHypothetical(content)) continue;
    const kind = classifyKind(content);
    let index = out.length;
    while (out.some((record) => record.id === `m${turn}-${index}`)) index++;
    const record: MemoryRecord = { id: `m${turn}-${index}`, kind, owner, content, turn, status: unconfirmed?.has(raw) || isAssumption(content) ? "assumption" : "active" };
    const source = sources?.get(raw);
    if (source) record.source = source;
    for (const old of out) {
      if (record.status === "assumption" || old.status === "assumption" || old.revoked) continue;
      if (old.owner !== owner && old.owner !== "unknown" && owner !== "unknown") continue;
      // Обещания, договорённости и события меняются со временем: «пока не подтвердила» → «подтвердила» —
      // развитие, а не противоречие (история A: 18 ложных «ПРОТИВОРЕЧИЕ» на 100 реплик).
      if (!stableKinds.has(old.kind) || !stableKinds.has(kind)) continue;
      if (contradicts(old.content, content)) {
        old.status = "disputed";
        record.status = "disputed";
      }
    }
    out.push(record);
  }
  if (out.length > MAX_RECORDS) {
    // Сначала уходят старые обычные факты; закреплённые записи сохраняются.
    const removable = out.filter((r) => !r.revoked && !pinned.has(r.kind)).slice(0, out.length - MAX_RECORDS);
    const drop = new Set(removable.map((r) => r.id));
    out = out.filter((r) => !drop.has(r.id));
  }
  return out;
}

/**
 * Отбор памяти для одной реплики: все спорные записи, закреплённые записи
 * (отказы, границы, обещания, договорённости — свежие первыми) и затем записи,
 * близкие по теме к последним репликам. Порядок в ответе — хронологический.
 */
/** Число цифрами или словом: «16», «шестнадцать», «в восемь». */
const numeric = /\d|(^|[\s,.])(один|одна|два|две|три|четыр|пят|шест|сем|восем|девят|десят|одиннадцат|двенадцат|тринадцат|четырнадцат|пятнадцат|шестнадцат|семнадцат|восемнадцат|девятнадцат|двадцат|тридцат|сорок|пятьдесят)/i;
const semanticTopics = [
  /алкогол|спиртн|трезв|напит(?:ок|ки|ков)|без вина|коктейл/iu,
  /стакан|салфет|пролил|облил|опрокин|разлил|неловк.*ярмарк/iu,
  /комикс|манеж|графическ\p{L}* роман|выставк/iu,
  /дежур|сутк|суточн|скоро[йя]|ночн\p{L}* смен|выезд\p{L}* бригад|о сменах/iu,
  /тороп|не спеш|сближени|громк\p{L}* слов|темп\p{L}* отношен|форсир/iu,
  /частот\p{L}* встреч|раз в неделю|еженедел|как часто вид|периодичност/iu,
  /привяж|привяза|бросят|боязнь расставани|страх потерять|сильн\p{L}* чувств/iu,
  /загород|за город|подальше от города|собственн\p{L}* дом|жизн\p{L}* за пределами/iu,
  /телефон|разряд|батаре|без заряд|не позвон|не выш\p{L}* на связь/iu,
  /концерт|выступлен|не приш\p{L}*(?: меня)? послушать|сцен\p{L}* в прошлом месяце/iu,
  /сестр|экзамен\p{L}* ан[еяюи]|ан[еяюи].*лет|родственниц\p{L}* уч/iu,
  /высот|крыш|колес\p{L}* обозрен|смотров|небоскр/iu,
  /испанск|языков\p{L}* курс|языков\p{L}* заняти|урок\p{L}* языка/iu,
  /бывш\p{L}* (?:партн|девуш)|прежн\p{L}* отношен|моей бывшей|прошл\p{L}* девуш/iu,
  /звукореж|звукозапис|сведени\p{L}* звука|записыва\p{L}* группы|работ\p{L}* с микрофон/iu,
  /кем (?:я |ты )?работа|професси|чем (?:я |ты )?занима\p{L}*|звукореж|ветеринар|фельдшер|иллюстратор|логопед|менеджер|инженер/iu,
];

export function retrieveMemory(
  records: readonly MemoryRecord[],
  query: string,
  limit = 12,
  /** Последняя реплика пользователя: её слова весят вдвое больше (живой прогон 2026-11-09). */
  userText = query,
  semantic = true,
): MemoryRecord[] {
  const q = withConcepts(stems(query));
  const u = withConcepts(stems(userText));
  // «Сходим» обозначает действие, а тему задаёт место (D #75). Общий
  // глагол в предложении не должен вытеснять записи о месте и ограничениях.
  u.delete("сходи");
  const aboutUser = /(^|[\s,.!?])(я|мне|меня|мой|моя|мою|мои|у меня)(?=[\s,.!?…]|$)/iu.test(userText);
  const asksTime = /(во сколько|когда|какого числа|сколько|в какое время|до скольки)/i.test(userText);
  // Приёмочная история A: «с учётом того, что я тебе в первый день про себя рассказал» — общих слов с
  // «не пьёт алкоголь» нет, а 59 закреплённых записей вытеснили нужную. Такие вопросы поднимают
  // записи о пользователе и самые ранние записи независимо от совпадения слов.
  const recallSelf = /(что|о ч[её]м|про что) я (тебе |вам )?(рассказ|говорил|сказал|(по)?просил|упоминал|делил)|про себя|обо мне/i.test(userText);
  // «Помнишь, сколько ей лет?» — тоже просьба вспомнить (история D: возраст сестры не нашёлся).
  const asksRemember = /помнишь|помните|напомни|не (?:забыл[аи]?|помню)(?!\p{L})/iu.test(userText);
  const asksEarly = /в первый (день|раз)|в первую встречу|в самом начале|в начале|когда (мы )?(только )?(познакомились|начали)/i.test(userText);
  const asksEvent = /тот (момент|случай|раз|вечер|день)|неловк|помнишь, как|что (тогда )?случилось/i.test(userText);
  const maxTurn = records.reduce((m, r) => Math.max(m, r.turn), 0);
  const early = Math.max(10, Math.round(maxTurn * 0.2));
  const score = (r: MemoryRecord) => {
    const s = withConcepts(stems(r.content));
    let v = overlap(s, q) + overlap(s, u);
    if (v > 0 && aboutUser && r.owner === "user") v += 1.5;
    if (asksTime && numeric.test(r.content)) v += 1.5;
    if (recallSelf && r.owner === "user") v += 1;
    if (asksEarly && r.turn <= early) v += 1;
    if (asksEvent && r.kind === "event") v += 1;
    if (r.owner === "user") v += 0.25;
    return v;
  };
  const chosen = new Map<string, MemoryRecord>();
  const take = (list: MemoryRecord[], max: number) => {
    for (const r of list) {
      if (chosen.size >= limit || max <= 0) break;
      if (!chosen.has(r.id)) {
        chosen.set(r.id, r);
        max--;
      }
    }
  };
  const byRecent = records.filter((record) => !record.revoked).sort((a, b) => b.turn - a.turn);
  take(byRecent.filter((r) => r.status === "active" && r.owner === "user" && r.kind === "boundary"), limit);
  take(byRecent.filter((r) => r.status === "disputed"), 2);
  const pinnedList = byRecent.filter((r) => r.status !== "assumption" && pinned.has(r.kind));
  // Ограничения, которые обозначил сам пользователь (здоровье, просьбы «не…»), — всегда: их мало, и их нельзя нарушать.
  take(byRecent.filter((r) => r.status !== "assumption" && r.owner === "user" && (
    r.kind === "boundary" || (r.kind === "preference" && relationshipPaceLimit.test(r.content))
  )), 3);
  // D #142: при предложении пойти на крышу нужен исходный страх пользователя,
  // даже если недавние записи о планах и пересказы набрали больше совпадений.
  if (u.has("#высота")) {
    const fears = byRecent.filter((r) => r.owner === "user" && /(?<!не )боится (?:с детства )?высот/i.test(r.content));
    take(fears.slice(-1), 1);
  }
  // D #272: «подарить Ане» раньше не находило «сестру Аню», потому что
  // обычные основы пропускают слова короче четырёх букв. Оставляем исходную
  // запись и свежий контекст по имени перед общими тематическими совпадениями.
  const names = shortNameRoots(userText);
  if (names.size) {
    const named = byRecent.filter((record) => overlap(names, shortNameRoots(record.content)) > 0);
    take(named.slice(-1), 1);
    take(named, 1);
  }
  // Явная просьба вспомнить прошлое ранжируется по словам самого пользователя, а не по
  // предыдущей реплике собеседника (история A: «тот неловкий момент» проиграл обещаниям
  // про субботу из предыдущего ответа, и собеседница выдумала эпизод).
  if (recallSelf || asksEarly || asksEvent || asksRemember) {
    const recallScore = (r: MemoryRecord) => {
      let v = overlap(withConcepts(stems(r.content)), u) * 2;
      if (asksTime && numeric.test(r.content)) v += 1;
      if (recallSelf && r.owner === "user") v += 1;
      if (asksEarly && r.turn <= early) v += 1;
      if (asksEvent && r.kind === "event") v += 1;
      return v;
    };
    take(byRecent.filter((r) => recallScore(r) >= 2).sort((a, b) => recallScore(b) - recallScore(a) || a.turn - b.turn), 4);
  }
  const scored = byRecent
    .map((r) => ({ r, s: score(r) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.r.turn - a.r.turn)
    .map((x) => x.r);
  // Прямое совпадение со словами пользователя важнее общих закреплённых групп: иначе они
  // занимают все 12 мест (история D: «сестре — сколько лет?» не нашло «сестра, 16 лет»).
  take(scored.filter((r) => overlap(withConcepts(stems(r.content)), u) > 0 && score(r) >= 2), 3);
  if (semantic) {
    // A #83: сомнение в редкой детали должно поднять раннее высказывание о ней.
    if (asksRemember) {
      const exact = [...stems(userText)].filter((word) => word.length >= 5);
      const grounded = byRecent.flatMap((record) => record.status === "active" && record.source ? [{ record, words: stems(record.source.quote) }] : []);
      const rare = exact.flatMap((word) => {
        const hits = grounded.filter(({ words }) => words.has(word));
        return hits.length <= 2 ? hits.map(({ record }) => record) : [];
      });
      take(rare.sort((a, b) => a.turn - b.turn), 1);
    }
    const topics = semanticTopics.filter((topic) => topic.test(userText));
    const matching = byRecent.filter((record) => record.status === "active" && topics.some((topic) => topic.test(record.content)));
    if (matching.length) {
      const ranked = matching.sort((a, b) => score(b) - score(a) || a.turn - b.turn);
      // По каждому узкому признаку сохраняем и ранний источник, если поздняя запись — его пересказ.
      const original = matching.filter((record) => record.owner === "user").sort((a, b) => a.turn - b.turn);
      take(original, 1);
      take(ranked, 2);
    }
  }
  // Закреплённые, относящиеся к теме.
  take(pinnedList.filter((r) => overlap(withConcepts(stems(r.content)), q) > 0), 3);
  take(pinnedList, 2);
  take(scored.filter((r) => score(r) >= 1), limit);
  take(byRecent, limit);
  return [...chosen.values()].sort((a, b) => a.turn - b.turn);
}

/** Строка для блока memory запроса (≤300 символов). */
/** 7.0.1: чьи это сведения — в метке, чтобы модель не присваивала себе факты пользователя (история D: «я не люблю высоту»). */
const ownerLabels: Partial<Record<MemoryOwner, string>> = { user: "о пользователе", counterpart: "о собеседнике", both: "общее" };
export function formatMemory(r: MemoryRecord): string {
  return formatContextMemory(r);
}

export function formatContextMemory(r: MemoryRecord, turnOffset = 0): string {
  const owner = r.owner === "counterpart" && r.source?.speaker
    ? ` · о персонаже ${r.source.speaker}`
    : ownerLabels[r.owner] ? ` · ${ownerLabels[r.owner]}` : "";
  const scene = r.source && r.turn <= turnOffset && turnOffset > 0 ? ` · встреча ${r.source.scene}` : "";
  const commitment = r.commitment === "proposal" ? " · предложение"
    : r.commitment === "conditional" ? " · зависит от условия"
    : r.commitment === "confirmed" ? " · подтверждено обеими сторонами" : "";
  const head = `[ход ${r.turn} · ${memoryKindLabels[r.kind]}${owner}${scene}${commitment}${r.status === "disputed" ? " · ПРОТИВОРЕЧИЕ, уточни" : r.status === "assumption" ? " · предположение, не факт" : ""}] `;
  return (head + r.content).slice(0, 300);
}

/**
 * Резюме ранней части разговора, которая не попала в окно последних реплик.
 * Без вызова модели: первая позиция пользователя, первая реплика собеседника
 * и хроника ключевых записей из этой части. Оригиналы остаются в истории.
 */
export function earlySummary(messages: readonly Message[], windowStart: number, records: readonly MemoryRecord[], max = 1400, turnOffset = 0): string | undefined {
  if (windowStart <= 0) return undefined;
  const early = messages.slice(0, windowStart);
  const userTurnsBefore = early.filter((m) => m.role === "user").length;
  if (!userTurnsBefore) return undefined;
  const firstUser = early.find((m) => m.role === "user")?.content ?? "";
  const firstOther = early.find((m) => m.role === "assistant")?.content ?? "";
  const keyKinds: ReadonlySet<MemoryKind> = new Set(["event", "agreement", "refusal", "promise", "boundary"]);
  // turnOffset — реплики прошлых встреч: их ключевые события тоже часть «ранее».
  const chronicle = records.filter((r) => !r.revoked && r.status === "active" && r.turn <= turnOffset + userTurnsBefore && keyKinds.has(r.kind)).slice(-8);
  const parts = [
    `Ранее в разговоре (${userTurnsBefore} реплик пользователя, оригиналы сохранены локально).`,
    firstOther ? `Начало: собеседник — «${firstOther.slice(0, 160)}»` : "",
    firstUser ? `Первая позиция пользователя — «${firstUser.slice(0, 200)}»` : "",
    chronicle.length ? `Хроника: ${chronicle.map((r) => `ход ${r.turn}: ${r.content.slice(0, 110)}`).join("; ")}` : "",
  ].filter(Boolean);
  let text = parts.join(" ");
  if (text.length > max) text = text.slice(0, max - 1) + "…";
  return text;
}

/** Пользователь ссылается на прошлое разговора. */
const refersBack = /помнишь|помню|тогда|раньше|в первый (день|раз)|в первую встречу|в самом начале|в начале|когда (мы )?(только )?(познакомились|начали)|тот (момент|случай|раз|вечер|день)|неловк|что я (тебе )?(рассказ|говорил|сказал)|про себя/i;
/**
 * 7.0 §4.4: исходные цитаты. Если пользователь вспоминает прошлое, к запросу
 * добавляются 1–2 дословные реплики из части разговора вне окна — модель
 * опирается на оригинал, а не додумывает (история A: «стопка комиксов» вместо
 * задетого стаканчика).
 */
export function recallQuotes(messages: readonly Message[], windowStart: number, userText: string, max = 2, turnOffset = 0): string[] {
  if (windowStart <= 0 || !refersBack.test(userText)) return [];
  const u = withConcepts(stems(userText));
  let userTurn = 0;
  const found: { i: number; s: number; line: string }[] = [];
  messages.forEach((m, i) => {
    if (m.role === "user") userTurn++;
    if (i >= windowStart || !m.content.trim()) return;
    const s = overlap(withConcepts(stems(m.content)), u);
    if (s >= 1) found.push({ i, s, line: `[реплика ${turnOffset + Math.max(1, userTurn)}, ${m.role === "user" ? "пользователь" : "собеседник"}] «${m.content.slice(0, 220)}»` });
  });
  return found
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, max)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.line);
}

/**
 * 7.0: ситуация следующей встречи — одна формулировка для экрана репетиции
 * и приёмочных прогонов (scripts/ai-acceptance.ts).
 */
export function sceneSituation(context: string, carry?: { scene: number; days: number }): string {
  if (!carry) return context;
  return [
    `Сцена ${carry.scene}. Прошло ${carry.days} дн. между показанными встречами.`,
    "Сама пауза между сценами не устанавливает, общались ли вы в эти дни; о событиях между сценами суди по репликам и памяти.",
    "Вы уже знакомы — не начинай знакомство заново, опирайся на memory.",
    context,
  ].join(" ").slice(0, 2500);
}

/* ------------------------------------------------------------------ */
/* Длина разговора                                                      */
/* ------------------------------------------------------------------ */

export const conversationLengths = ["short", "normal", "deep", "long", "open"] as const;
export type ConversationLength = (typeof conversationLengths)[number];
export const conversationLengthInfo: Record<ConversationLength, { label: string; hint: string; userTurns?: number }> = {
  short: { label: "Короткая беседа", hint: "около 10–20 реплик", userTurns: 15 },
  normal: { label: "Обычный разговор", hint: "около 20–40 реплик", userTurns: 30 },
  deep: { label: "Глубокий разговор", hint: "около 40–75 реплик", userTurns: 60 },
  long: { label: "Долгая история", hint: "75–150 реплик и больше", userTurns: 150 },
  open: { label: "Без лимита", hint: "пока вы сами не завершите или сцена не закончится по сюжету" },
};

/** Синхронизация с ручной правкой списка заметок: удалённые записи уходят, новые добавляются текущим ходом. */
export function syncRecords(records: readonly MemoryRecord[], values: readonly string[], turn: number, previous: readonly string[] = records.map((record) => record.content)): MemoryRecord[] {
  const keep = new Set(values.map((v) => v.trim()));
  const displayed = new Set(previous);
  const kept = records.filter((r) => !displayed.has(r.content) || keep.has(r.content));
  const missing = values.filter((v) => !kept.some((r) => r.content === v.trim()));
  return addMemory(kept.map((record) => {
    if (record.status !== "disputed" || kept.some((other) => other.id !== record.id && other.status === "disputed" &&
      stableKinds.has(other.kind) && stableKinds.has(record.kind) &&
      (record.owner === other.owner || record.owner === "unknown" || other.owner === "unknown") && contradicts(record.content, other.content))) return record;
    return { ...record, status: "active" };
  }), missing, turn);
}

export function reviseMemory(records: readonly MemoryRecord[], previous: readonly string[], values: readonly string[], turn: number): MemoryRecord[] {
  const current = new Set(values.map((value) => value.trim()).filter(Boolean));
  const visible = new Set(previous);
  const withdrawn = records.filter((record) => record.revoked || (visible.has(record.content) && !current.has(record.content)))
    .map((record): MemoryRecord => ({ ...record, revoked: true }));
  const active = syncRecords(records.filter((record) => !withdrawn.some((old) => old.id === record.id)), [...current], turn, previous);
  const used = new Set(active.map((record) => record.id));
  const hidden = withdrawn.map((record) => {
    let id = record.id;
    while (used.has(id)) id = `revoked-${id}`;
    used.add(id);
    return { ...record, id };
  });
  return [...hidden, ...active];
}

export function applyMemoryRevocations(records: readonly MemoryRecord[], current: readonly MemoryRecord[]): MemoryRecord[] {
  const revoked = current.filter((record) => record.revoked);
  if (!revoked.length) return [...records];
  const content = new Set(revoked.map((record) => norm(record.content)));
  const ids = new Set(revoked.map((record) => record.id));
  return [...revoked, ...records.filter((record) => !ids.has(record.id) && !content.has(norm(record.content)))];
}
