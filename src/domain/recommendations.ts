/**
 * 4.0 §15: персональные рекомендации по наблюдаемым трудностям.
 * Объяснимые (видно, на чём основаны), отключаемые, считаются заново из
 * сохранённых попыток и нигде не хранятся как профиль. Одна попытка —
 * не основание: нужна повторяемость минимум в двух.
 */
import { mirrorHabits } from "../../shared/mirror";
import type { Attempt } from "../lib/storage";

const focusByHabit: Record<string, string> = {
  justifying: "Ясный отказ и границы",
  "giving-up": "Устойчивость к давлению",
  generalizing: "Спокойствие в конфликте",
  "repeated-blame": "Спокойствие в конфликте",
  "passive-aggression": "Спокойствие в конфликте",
  devaluing: "Эмпатия без уступок",
  "unclear-request": "Прямые просьбы",
};
export interface Recommendation {
  focus: string;
  habit: string;
  /** В скольких из рассмотренных попыток встретилось. */
  seen: number;
  of: number;
  example: string;
}
export function personalRecommendations(attempts: readonly Attempt[], window = 10, min = 2): Recommendation[] {
  const recent = [...attempts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, window);
  const counts = new Map<string, { title: string; seen: number; example: string }>();
  for (const attempt of recent)
    for (const h of mirrorHabits(attempt.messages)) {
      if (attempt.disputedHabits?.includes(h.id)) continue;
      const c = counts.get(h.id);
      counts.set(h.id, { title: h.title, seen: (c?.seen ?? 0) + 1, example: c?.example ?? h.examples[0]?.quote ?? "" });
    }
  const byFocus = new Map<string, Recommendation>();
  for (const [id, c] of counts) {
    const focus = focusByHabit[id];
    if (!focus || c.seen < min) continue;
    const prev = byFocus.get(focus);
    if (!prev || c.seen > prev.seen) byFocus.set(focus, { focus, habit: c.title, seen: c.seen, of: recent.length, example: c.example });
  }
  return [...byFocus.values()].sort((a, b) => b.seen - a.seen).slice(0, 3);
}
