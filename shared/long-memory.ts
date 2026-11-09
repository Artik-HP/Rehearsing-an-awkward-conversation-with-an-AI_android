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
export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  owner: MemoryOwner;
  content: string;
  /** Номер реплики пользователя, после которой запись появилась. */
  turn: number;
  /** disputed — найдено противоречие; assumption — чьё-то предположение, а не подтверждённый факт. */
  status: "active" | "disputed" | "assumption";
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
};
function withConcepts(s: Set<string>): Set<string> {
  const out = new Set(s);
  for (const [tag, roots] of Object.entries(concepts)) if ([...s].some((w) => roots.some((r) => w.startsWith(r.trim())))) out.add(tag);
  return out;
}
const overlap = (a: Set<string>, b: Set<string>) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
};
/** Основы слов, стоящих сразу после «не»/«никогда»/«нет»: «не любит» → «любит». */
function negatedStems(text: string): Set<string> {
  const words = norm(text).split(/[^a-zа-я0-9]+/).filter(Boolean);
  const out = new Set<string>();
  words.forEach((w, i) => {
    if ((w === "не" || w === "никогда" || w === "нет") && words[i + 1] && words[i + 1].length >= 3) out.add(words[i + 1].slice(0, 5));
  });
  return out;
}
/** Противоречат, если одно и то же утверждается в одной записи и отрицается в другой. */
export function contradicts(a: string, b: string): boolean {
  const na = negatedStems(a);
  const nb = negatedStems(b);
  const sa = stems(a);
  const sb = stems(b);
  const pa = new Set([...sa].filter((w) => !na.has(w)));
  const pb = new Set([...sb].filter((w) => !nb.has(w)));
  const flipped = [...na].some((w) => pb.has(w) && !nb.has(w)) || [...nb].some((w) => pa.has(w) && !na.has(w));
  return flipped && overlap(sa, sb) >= 2;
}
const negated = (text: string) => /(^|[\s,.;:—-])(не|нет|никогда|ни за что|отказ\p{L}*|против)(?=[\s,.;:!?…]|$)/iu.test(norm(text));

export function classifyOwner(text: string): MemoryOwner {
  const t = norm(text).trim();
  if (/^(оба|обе|мы|вместе|договорились)/.test(t)) return "both";
  if (/^пользовател/.test(t)) return "user";
  if (/^(собеседни|партн|она |он |девушк|врач|руковод|работодат|hr)/.test(t)) return "counterpart";
  return "unknown";
}
export function classifyKind(text: string): MemoryKind {
  const t = norm(text);
  // 7.0: ограничения здоровья и питания закрепляются как граница.
  if (/аллерг|не ем|не ест|не пью|не пьет|нельзя (есть|пить)|непереносим|вегетариан/.test(t)) return "boundary";
  if (/отказ|не хоч|не готов|не соглас|не пойд|не будет встреч|против/.test(t)) return "refusal";
  if (/границ|проси[а-я]* (пока |больше |сейчас )?не |прошу (пока |больше )?не |без свидан|не надо|не трогать|не звонить|не готова обсуждать/.test(t)) return "boundary";
  if (/обеща|перезвон|верн[её]т|пришл[её]т|напиш[её]т/.test(t)) return "promise";
  if (/договорил|соглас|решили|условились/.test(t)) return "agreement";
  if (/не любит|любит|нравит|предпочита|обожа|не переносит|терпеть не может/.test(t)) return "preference";
  if (/поссорил|ссор|встретил|познаком|призна|извинил|рассказал/.test(t)) return "event";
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

/**
 * Добавляет кандидатов от модели. Дубликаты отбрасываются. Если новая запись
 * того же владельца про ту же тему имеет противоположную полярность («любит» /
 * «не любит»), обе помечаются disputed: память не перезаписывается молча.
 */
export function addMemory(records: readonly MemoryRecord[], candidates: readonly string[], turn: number): MemoryRecord[] {
  let out = records.map((r) => ({ ...r }));
  for (const raw of candidates) {
    const content = raw.trim().replace(/\s+/g, " ").slice(0, 300);
    if (content.length < 3) continue;
    // Дубликат — только с той же полярностью: «любит» и «не любит» не склеиваются.
    if (out.some((r) => norm(r.content) === norm(content) || (similar(r.content, content) >= 0.9 && negated(r.content) === negated(content)))) continue;
    // 7.0 §5: гипотетическое не записывается; предположение помечается как предположение.
    if (isHypothetical(content)) continue;
    const owner = classifyOwner(content);
    const kind = classifyKind(content);
    const record: MemoryRecord = { id: `m${turn}-${out.length}`, kind, owner, content, turn, status: isAssumption(content) ? "assumption" : "active" };
    for (const old of out) {
      if (old.owner !== owner && old.owner !== "unknown" && owner !== "unknown") continue;
      if (contradicts(old.content, content)) {
        old.status = "disputed";
        record.status = "disputed";
      }
    }
    out.push(record);
  }
  if (out.length > MAX_RECORDS) {
    // Сначала уходят старые обычные факты; закреплённые записи сохраняются.
    const removable = out.filter((r) => !pinned.has(r.kind)).slice(0, out.length - MAX_RECORDS);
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
export function retrieveMemory(
  records: readonly MemoryRecord[],
  query: string,
  limit = 12,
  /** Последняя реплика пользователя: её слова весят вдвое больше (живой прогон 2026-11-09). */
  userText = query,
): MemoryRecord[] {
  const q = withConcepts(stems(query));
  const u = withConcepts(stems(userText));
  const aboutUser = /(^|[\s,.!?])(я|мне|меня|мой|моя|мою|мои|у меня)(?=[\s,.!?…]|$)/iu.test(userText);
  const asksTime = /(во сколько|когда|какого числа|сколько|в какое время|до скольки)/i.test(userText);
  const score = (r: MemoryRecord) => {
    const s = withConcepts(stems(r.content));
    let v = overlap(s, q) + overlap(s, u);
    if (v > 0 && aboutUser && r.owner === "user") v += 1.5;
    if (asksTime && /\d/.test(r.content)) v += 1.5;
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
  const byRecent = [...records].sort((a, b) => b.turn - a.turn);
  take(byRecent.filter((r) => r.status === "disputed"), 2);
  // Закреплённые, относящиеся к теме, — в первую очередь.
  const pinnedList = byRecent.filter((r) => pinned.has(r.kind));
  take(pinnedList.filter((r) => overlap(withConcepts(stems(r.content)), q) > 0), 4);
  take(pinnedList, 4);
  const scored = byRecent
    .map((r) => ({ r, s: score(r) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.r.turn - a.r.turn)
    .map((x) => x.r);
  take(scored.filter((r) => score(r) >= 1), limit);
  take(byRecent, limit);
  return [...chosen.values()].sort((a, b) => a.turn - b.turn);
}

/** Строка для блока memory запроса (≤300 символов). */
export function formatMemory(r: MemoryRecord): string {
  const head = `[ход ${r.turn} · ${memoryKindLabels[r.kind]}${r.status === "disputed" ? " · ПРОТИВОРЕЧИЕ, уточни" : r.status === "assumption" ? " · предположение, не факт" : ""}] `;
  return (head + r.content).slice(0, 300);
}

/**
 * Резюме ранней части разговора, которая не попала в окно последних реплик.
 * Без вызова модели: первая позиция пользователя, первая реплика собеседника
 * и хроника ключевых записей из этой части. Оригиналы остаются в истории.
 */
export function earlySummary(messages: readonly Message[], windowStart: number, records: readonly MemoryRecord[], max = 1400): string | undefined {
  if (windowStart <= 0) return undefined;
  const early = messages.slice(0, windowStart);
  const userTurnsBefore = early.filter((m) => m.role === "user").length;
  if (!userTurnsBefore) return undefined;
  const firstUser = early.find((m) => m.role === "user")?.content ?? "";
  const firstOther = early.find((m) => m.role === "assistant")?.content ?? "";
  const keyKinds: ReadonlySet<MemoryKind> = new Set(["event", "agreement", "refusal", "promise", "boundary"]);
  const chronicle = records.filter((r) => r.turn <= userTurnsBefore && keyKinds.has(r.kind)).slice(-8);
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
export function syncRecords(records: readonly MemoryRecord[], values: readonly string[], turn: number): MemoryRecord[] {
  const keep = new Set(values.map((v) => v.trim()));
  const kept = records.filter((r) => keep.has(r.content));
  const missing = values.filter((v) => !kept.some((r) => r.content === v.trim()));
  return addMemory(kept, missing, turn);
}
