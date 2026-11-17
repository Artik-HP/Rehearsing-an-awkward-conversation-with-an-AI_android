import { DEFAULT_MODEL, type AIRequest } from "./types.js";

const residenceQuestion = /(?:давно|сколько\s+(?:лет|времени))[^.!?…]{0,60}(?:бываешь|жив[её]шь|переехал[аи]?)|(?:бываешь|жив[её]шь|переехал[аи]?)[^.!?…]{0,35}давно/iu;
const residenceSource = /(?<!\p{L})(?:переехал[аи]?|жив[её]т|живу|прожива[ею]\p{L}*|жил[аи]?|быва[ею]\p{L}*|хожу)(?!\p{L})[^.!?…]{0,80}(?:район|здесь|сюда|полтора|год|лет|месяц)|(?:год|лет|месяц)[^.!?…]{0,70}(?:переехал|жив[её]т|живу|хожу|бываю)/iu;
const span = "(?:\\d+(?:[.,]\\d+)?|один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|полтора|полторы|несколько|пару)";
const unit = "(?:год(?:а|ов)?|лет|месяц\\p{L}*|недел\\p{L}*)";
const duration = new RegExp(`(?<!\\p{L})(?:${span}\\s+${unit}|${unit}\\s+${span})(?!\\p{L})`, "iu");
const ownResidence = /(?<!\p{L})(?:живу|переехал[аи]?|проживаю|жил[аи])(?!\p{L})/iu;
const oldHabit = /(?:давно|недавно|долго)\s+(?:бываю|сюда хожу|хожу сюда)|(?:бываю|сюда хожу|хожу сюда)\s+(?:здесь\s+)?(?:недавно|давно|долго)/iu;
const residenceTopic = /район|переезд|здесь|сюда|бываю|живу|хожу/iu;
const shortAnswer = /^(?:(?:да|ну|уже|около|примерно|наверное|вроде|где-то|почти)(?!\p{L})[,\s]*)*/iu;

export function asksAboutUnspecifiedResidence(input: AIRequest, model: string): boolean {
  const context = input.context;
  const latest = input.messages.at(-1);
  if (input.mode !== "dialogue" || model !== DEFAULT_MODEL || !context?.role || context.participants?.length ||
      latest?.role !== "user" || !residenceQuestion.test(latest.content)) return false;
  const ownMemory = (context.memory ?? []).filter((line) => line.includes("о собеседнике") && !line.includes("ПРОТИВОРЕЧИЕ"));
  return ![input.situation, context.role, ...ownMemory].some((line) => residenceSource.test(line));
}

/** Убирает самостоятельное утверждение о неустановленном сроке, оставляя остальную реплику. */
export function groundUnspecifiedResidence(reply: string): string {
  const parts = reply.trim().split(/(?<=[.!?…])\s+/u);
  const grounded = parts.filter((part, index) => {
    if (part.endsWith("?")) return true;
    const spoken = part.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, " ");
    const period = duration.exec(spoken);
    const beforePeriod = period ? spoken.slice(0, period.index) : "";
    const answersHowLong = period && ((residenceTopic.test(spoken) && !/(?<!\p{L})через\s*$/iu.test(beforePeriod)) ||
      (index === 0 && beforePeriod.trim().replace(shortAnswer, "").length === 0));
    return !answersHowLong && !ownResidence.test(spoken) && !oldHabit.test(spoken);
  });
  if (grounded.length === parts.length) return reply;
  return ["Точный срок не назову.", ...grounded].join(" ");
}
