/**
 * 7.0 §18: проверка разнообразия речи персонажа на длинном разговоре.
 * Эвристики по тексту: помогают найти шаблонность, но не доказывают
 * естественность речи.
 */
export interface VarietyReport {
  replies: number;
  /** Доля реплик, начинающихся с самого частого двухсловного начала. */
  topStartShare: number;
  topStart: string;
  /** Доля реплик, заканчивающихся вопросом. */
  questionShare: number;
  /** Реплик длиннее 70 слов. */
  monologues: number;
  /** Шаблонные «психологические» фразы. */
  boilerplate: number;
  /** Повторяющиеся предложения (точные). */
  repeatedSentences: number;
}
const boiler = /я понимаю твои чувства|благодарю за открытость|спасибо, что поделил(ся|ась)|я слышу тебя и ценю|это нормально чувствовать/i;
/**
 * 8.0: собеседница говорит о себе в мужском роде («я знал», «я буду очень благодарен»,
 * «пока я сам начну гадать» — приёмочные истории 7.0.1). Между «я» и формой
 * допускаются три слова без смены говорящего. Возвращает номера реплик с 1.
 */
const maleForms = "был|знал|сказал|понял|думал|хотел|сделал|пришёл|пришел|рад|готов|уверен|согласен|устал|заметил|видел|забыл|благодарен|должен|виноват|доволен|свободен|занят|удивлён|удивлен|обязан|счастлив|спокоен|прав|сам|терпелив(?:ый)?|выискивал|полез";
const maleSelf = new RegExp(`(^|[\\s,.!?…—«(])я(?: (?!(?:ты|вы|он|она|они|мы|я)(?![а-яё]))[а-яё]+(?:-[а-яё]+)?){0,3} (${maleForms})(?=[\\s,.!?…»)]|$)`, "iu");
const maleAcknowledgement = /(?:^|[.!?…]\s+)(?:(?:да|ага|ладно|ок(?:ей)?),?\s+)?(?:понял|услышал|согласен)(?=[,.:…]|$)/iu;

export function femaleSelfSlips(replies: readonly string[]): number[] {
  return replies
    .map((reply, i) => {
      const ownWords = reply.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, "…");
      return maleSelf.test(ownWords) || maleAcknowledgement.test(ownWords) ? i + 1 : 0;
    })
    .filter(Boolean);
}
export function speechVariety(replies: readonly string[]): VarietyReport {
  const starts = new Map<string, number>();
  const sentences = new Map<string, number>();
  let questions = 0;
  let monologues = 0;
  let boilerplate = 0;
  for (const r of replies) {
    const words = r.toLowerCase().replace(/ё/g, "е").match(/[a-zа-я]+/g) ?? [];
    const start = words.slice(0, 2).join(" ");
    if (start) starts.set(start, (starts.get(start) ?? 0) + 1);
    if (/\?\s*$/.test(r.trim())) questions++;
    if (words.length > 70) monologues++;
    if (boiler.test(r)) boilerplate++;
    for (const s of r.split(/(?<=[.!?…])\s+/).map((x) => x.trim().toLowerCase()).filter((x) => x.length > 15))
      sentences.set(s, (sentences.get(s) ?? 0) + 1);
  }
  const [topStart, topCount] = [...starts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  const n = Math.max(1, replies.length);
  return {
    replies: replies.length,
    topStart,
    topStartShare: topCount / n,
    questionShare: questions / n,
    monologues,
    boilerplate,
    repeatedSentences: [...sentences.values()].filter((v) => v > 1).length,
  };
}
