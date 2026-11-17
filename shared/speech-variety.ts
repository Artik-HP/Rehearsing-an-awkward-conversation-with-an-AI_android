import { stems } from "./long-memory.js";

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
  latinSlips: number[];
  repeatedPlans: number[];
}
const boiler = /я понимаю твои чувства|благодарю за открытость|спасибо, что поделил(ся|ась)|я слышу тебя и ценю|это нормально чувствовать/i;
export const confirmationOpening = /^(да|конечно|соглас(?:ен|на|ны)|хорошо|ладно|окей|ок)(?!\p{L})/iu;
/**
 * 8.0: собеседница говорит о себе в мужском роде («я знал», «я буду очень благодарен»,
 * «пока я сам начну гадать» — приёмочные истории 7.0.1). Между «я» и формой
 * допускаются три слова без смены говорящего. Возвращает номера реплик с 1.
 */
const maleForms = "был|знал|сказал|понял|думал|хотел|сделал|пришёл|пришел|рад|готов|уверен|согласен|устал|заметил|видел|забыл|благодарен|должен|виноват|доволен|свободен|занят|удивлён|удивлен|обязан|счастлив|спокоен|прав|терпелив(?:ый)?|выискивал|полез";
const maleSelf = new RegExp(`(^|[\\s,.!?…—«(])я(?: (?!(?:ты|вы|он|она|они|мы|я)(?![а-яё]))[а-яё]+(?:-[а-яё]+)?){0,3} (${maleForms})(?=[\\s,.!?…»)]|$)`, "iu");
const maleSelfReference = /(?<!\p{L})я\s+(?:(?:уже|тоже|тогда|вс[её]-таки|буду)\s+)?сам(?!\p{L})/iu;
const maleAcknowledgement = /(?:^|[.!?…]\s+)(?:(?:да|ага|ладно|ок(?:ей)?),?\s+)?(?:понял|услышал|согласен)(?=[,.:…]|$)/iu;
const impliedMaleSelf = /(?:^|[,.!?…:—]\s*)сам\s+(?:[а-яё]+\s+){0,3}(?:делаю|знаю|пишу|свожу|решаю|могу|боюсь)(?!\p{L})/iu;
const impliedMaleReply = /(?:^|[.!?…]\s+)про\s+(?:(?!(?:ты|вы|он|она)(?![а-яё]))[а-яё]+\s+){1,3}(?:понял|услышал)(?=[,.:…]|$)|(?:^|[.!?…]\s+|\sно\s+)(?:рад|уверен|доволен|благодарен)\s*,\s*что(?!\p{L})/iu;

export function femaleSelfSlips(replies: readonly string[]): number[] {
  return replies
    .map((reply, i) => {
      const ownWords = reply.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, "…");
      return maleSelf.test(ownWords) || maleSelfReference.test(ownWords) || maleAcknowledgement.test(ownWords) || impliedMaleSelf.test(ownWords) || impliedMaleReply.test(ownWords) ? i + 1 : 0;
    })
    .filter(Boolean);
}

const latinException = new Set(["ok", "hi", "sms", "email", "wi-fi", "openrouter", "haiku", "telegram", "whatsapp", "youtube", "instagram", "zoom", "iphone", "android"]);
const planning = /напиш|позвон|встрет|увидим|подтверж|договор|в силе|сойд[её]мся/i;
const filler = new Set(["потом", "точно", "давай", "хорош", "значи", "понял", "может", "спаси"]);

function latinSlip(text: string): boolean {
  if (!/[а-яё]/iu.test(text)) return false;
  const words = text.replace(/(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w.-]+\.\w+/giu, "");
  return [...words.matchAll(/(?<![\p{L}\p{N}])[a-z]{2,}(?:-[a-z]{2,})?(?![\p{L}\p{N}])/gu)].some(([word]) => !latinException.has(word));
}

function repeatedPlanTurns(replies: readonly string[]): number[] {
  const plans = replies.map((reply) => reply.split(/[.!?…]/u).filter((part) => planning.test(part)).map((part) => ({
    words: [...stems(part)].filter((word) => !filler.has(word)),
    numbers: part.match(/\d+/g)?.join(" ") ?? "",
  })));
  const hits: number[] = [];
  for (let index = 2; index < plans.length; index++) {
    if (plans[index].some((plan) => {
      const matches = (earlier: typeof plan) => earlier.numbers === plan.numbers &&
        plan.words.filter((word) => earlier.words.includes(word)).length >= Math.max(2, Math.ceil(Math.max(plan.words.length, earlier.words.length) * 0.7));
      return plans[index - 1].some(matches) && plans[index - 2].some(matches);
    })) hits.push(index + 1);
  }
  return hits;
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
    latinSlips: replies.flatMap((reply, index) => latinSlip(reply) ? [index + 1] : []),
    repeatedPlans: repeatedPlanTurns(replies),
  };
}
