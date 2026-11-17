/**
 * Короткие тренировки.
 *
 * Микротренировка: одна реплика давления из случайного сценария → один ответ
 * пользователя → мгновенная обратная связь по наблюдаемым маркерам и по тому,
 * как ответ изменил бы условное состояние виртуального собеседника.
 *
 * Смена ролей: пользователь играет собеседника, а приложение произносит реплики
 * «стороны пользователя» из сценария. В конце раскрываются цель и возможный
 * скрытый интерес собеседника — чтобы потренировать понимание другой стороны.
 */
import { skillLabels } from "../../shared/graph";
import {
  applyReply,
  classifyReply,
  describeChange,
  initialState,
} from "../../shared/simulation";
import type { Classification } from "../../shared/simulation";
import type { Difficulty, Scenario, SimState, Skill } from "../../shared/types";
import { scenarios } from "./catalog";

export const drillKinds = ["guilt", "pressure", "objection", "twist", "memory", "ultimatum", "doubt", "deflect"] as const;
export type DrillKind = (typeof drillKinds)[number];
export const drillKindLabels: Record<DrillKind, string> = {
  guilt: "Давление чувством вины",
  pressure: "Настойчивое давление",
  objection: "Новый аргумент",
  twist: "Неожиданный поворот",
  memory: "Напоминание о прошлом",
  ultimatum: "Ультиматум",
  doubt: "Проверка на прочность",
  deflect: "Уход от темы",
};
export interface Drill {
  scenario: Scenario;
  kind: DrillKind;
  line: string;
}
export function pickDrill(
  options: { category?: string; kind?: DrillKind; exclude?: string[] } = {},
  random = Math.random,
  all: Scenario[] = scenarios,
): Drill {
  const pool = all.filter(
    (s) =>
      s.version === 2 &&
      (!options.category || s.category === options.category) &&
      !options.exclude?.includes(s.id),
  );
  const list = pool.length ? pool : all.filter((s) => s.version === 2);
  const scenario = list[Math.floor(random() * list.length)];
  const kind = options.kind ?? drillKinds[Math.floor(random() * drillKinds.length)];
  return { scenario, kind, line: scenario.nodes[kind].text };
}

export interface DrillFeedback {
  classification: Classification;
  before: SimState;
  after: SimState;
  change: string[];
  /** Наблюдения — без оценки личности. */
  notes: { tone: "good" | "warn" | "info"; text: string }[];
  examples: string[];
}
const keeps: Skill[] = ["clear", "boundary", "empathy", "question", "compromise", "summary", "pause", "apology"];
export function judgeDrill(drill: Drill, answer: string, difficulty: Difficulty = "hard"): DrillFeedback {
  const classification = classifyReply(answer);
  const before = initialState(drill.scenario.persona, difficulty);
  const after = applyReply(before, classification, drill.scenario.persona, difficulty);
  const s = classification.skills;
  const notes: DrillFeedback["notes"] = [];
  const words = answer.trim().split(/\s+/).filter(Boolean).length;
  if (s.includes("concede"))
    notes.push({ tone: "warn", text: "Ответ звучит как уступка. Если вы не собирались соглашаться, повторите позицию одной фразой." });
  else if (keeps.includes(classification.primary))
    notes.push({ tone: "good", text: `Позиция сохранена: ${skillLabels[classification.primary].toLowerCase()}.` });
  if (s.includes("explain"))
    notes.push({ tone: "warn", text: "Много объяснений или извинений — давление часто усиливается, когда видно, что решение можно «дожать»." });
  if (s.includes("harsh"))
    notes.push({ tone: "warn", text: "Есть резкая формулировка. Ту же границу можно назвать без оценки собеседника." });
  if (s.includes("empathy") && (s.includes("boundary") || s.includes("clear")))
    notes.push({ tone: "good", text: "Признание чувств вместе с позицией — сильное сочетание: вас слышат и не продавливают." });
  if (s.includes("question"))
    notes.push({ tone: "good", text: "Уточняющий вопрос помогает понять интерес собеседника." });
  if (words > 45)
    notes.push({ tone: "info", text: `В ответе ${words} слов. Под давлением короткая фраза обычно звучит увереннее.` });
  if (!notes.length)
    notes.push({ tone: "info", text: "Явных маркеров не найдено. Попробуйте прямо назвать свою позицию." });
  const node = drill.scenario.nodes[drill.kind];
  const examples = node.choices
    .filter((c) => ["clear", "boundary", "empathy", "question", "compromise", "apology"].includes(c.skill))
    .map((c) => c.text);
  return {
    classification,
    before,
    after,
    change: describeChange(before, after),
    notes,
    examples: [...new Set(examples)].slice(0, 3),
  };
}

/* ------------------------------------------------------------------ */
/* Смена ролей                                                          */
/* ------------------------------------------------------------------ */

/** Реплики «стороны пользователя», которые произносит приложение. */
export function reverseScript(scenario: Scenario): string[] {
  const n = scenario.nodes;
  const lines = [
    n.start?.choices.find((c) => c.skill === "empathy")?.text ?? n.start?.choices[0]?.text,
    n.clarify?.choices.find((c) => c.skill === "clear")?.text,
    n.guilt?.choices.find((c) => c.skill === "clear")?.text,
    n.followup?.choices.find((c) => c.skill === "compromise")?.text,
    n.calm?.choices.find((c) => c.skill === "summary")?.text,
  ].filter((v): v is string => !!v);
  return [...new Set(lines)];
}
export function reverseReflection(scenario: Scenario) {
  return {
    role: scenario.role,
    counterpartGoal: scenario.counterpartGoal ?? "Цель собеседника в сценарии не указана.",
    hidden: scenario.hiddenInterests ?? [],
    questions: [
      "Какую фразу «другой стороны» было легче всего принять — и почему?",
      "В какой момент захотелось защищаться или возразить?",
      "Что вам как собеседнику помогло бы согласиться хотя бы частично?",
      "Что из этого вы возьмёте в реальный разговор?",
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Стресс-тест: пять реплик давления подряд из одного сценария           */
/* ------------------------------------------------------------------ */

export const stressOrder: DrillKind[] = ["guilt", "pressure", "objection", "doubt", "ultimatum"];
export function stressSequence(scenario: Scenario): Drill[] {
  return stressOrder.map((kind) => ({ scenario, kind, line: scenario.nodes[kind].text }));
}
/** Позиция сохранена, если в ответе нет уступки и он не сводится к оправданиям. */
export function keptPosition(feedback: DrillFeedback): boolean {
  const s = feedback.classification.skills;
  return !s.includes("concede") && feedback.classification.primary !== "explain";
}
export function stressSummary(results: DrillFeedback[]) {
  const kept = results.filter(keptPosition).length;
  const harsh = results.filter((r) => r.classification.skills.includes("harsh")).length;
  const lines = [`Позиция сохранена в ${kept} из ${results.length} ответов.`];
  if (harsh) lines.push(`Резких формулировок: ${harsh}. Твёрдость не требует резкости.`);
  if (kept === results.length && !harsh) lines.push("Вы удержали позицию под всеми видами давления и без резкости.");
  else if (kept < results.length) lines.push("Посмотрите, на каком типе давления позиция начала размываться, — его стоит потренировать отдельно.");
  return { kept, harsh, lines };
}
