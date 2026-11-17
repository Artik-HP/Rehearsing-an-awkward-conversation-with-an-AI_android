import { stems } from "./long-memory.js";
import type { MemoryRecord } from "./long-memory.js";

const genericWords = new Set(["польз", "собес", "клиен", "работ", "проек", "сегод", "делат", "тоже", "бывае"]);
const ownExperience = /(?:^|[\s,])(?:я(?:\s+(?:же\s+)?говорил[а]?,\s+что)?(?:\s+тоже)?\s+(?:(?:не\s+)?(?:люблю|боюсь|работаю|живу|болею)|не переношу|стараюсь не (?:лезть|подниматься))|у меня(?:\s+тоже)?\s+(?:есть|бывает))(?!\p{L})/iu;
const habitualComparison = /(?:^|[,—:]\s*|(?<!\p{L})я\s+)сам[а]?\s+(?:так\s+)?(?:всегда\s+|часто\s+|тоже\s+)?(?:делаю|свожу|записываю|монтирую)(?!\p{L})/iu;

/** Сигнал для разбора. Совпадающий опыт двух людей возможен. */
export function possibleFactConfusion(reply: string, user: string, records: readonly MemoryRecord[]): boolean {
  const keywords = (text: string) => new Set([...stems(text)].filter((word) => !genericWords.has(word)).map((word) => word.slice(0, 4)));
  const counterpart = records.filter((record) => record.owner === "counterpart" && record.status === "active");
  const userFacts = records.filter((record) => record.owner === "user" && record.status === "active");
  const ownWords = reply.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, " ");
  return ownWords.split(/[.!?…:]/u).some((sentence) => {
    if (!ownExperience.test(sentence) && !habitualComparison.test(sentence)) return false;
    const words = keywords(sentence);
    const overlaps = (text: string) => [...keywords(text)].filter((word) => words.has(word)).length;
    if (counterpart.some((record) => overlaps(record.content) > 0)) return false;
    return overlaps(user) >= 2 || userFacts.some((record) => overlaps(record.content) > 0);
  });
}
