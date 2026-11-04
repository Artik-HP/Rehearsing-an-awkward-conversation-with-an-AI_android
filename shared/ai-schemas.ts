/**
 * Типизированные контракты ответов шести ИИ-компонентов.
 * Модель обязана вернуть JSON; ответ проверяется схемой. Если JSON
 * повреждён, шлюз использует безопасный запасной вариант (см. gateway.ts),
 * а не передаёт в интерфейс непроверенные данные.
 */
import { z } from "zod";
import { categories, personaIds, stateDeltaSchema, twistTypes } from "./types.js";
import type { AIMode } from "./types.js";

const text = (max: number) => z.string().trim().min(1).max(max);
const list = (n: number, max = 400) => z.array(text(max)).max(n).default([]);

/** AI Conversation Simulator — реплика собеседника. */
export const dialogueOutput = z.object({
  reply: text(1200),
  stateDelta: stateDeltaSchema.partial().optional(),
  twist: z
    .object({ type: z.enum(twistTypes), reason: text(300) })
    .nullable()
    .optional(),
  newFacts: list(3, 300),
  end: z.boolean().optional(),
  safety: z.boolean().optional(),
});
/** AI Communication Coach — короткие советы. */
export const coachOutput = z.object({
  summary: text(800),
  tips: z
    .array(z.object({ title: text(120), why: text(400), example: text(400) }))
    .min(1)
    .max(4),
  pauseAdvice: z.string().max(400).optional(),
});
/** AI Dialogue Evaluator — подробный разбор (раздел 8 ТЗ). */
const quoted = z.array(z.object({ quote: text(300), note: text(400) })).max(5).default([]);
export const evaluateOutput = z.object({
  userWanted: text(400),
  achieved: text(400),
  facts: list(6),
  interpretations: list(5),
  misunderstandings: list(4),
  helped: quoted,
  escalated: quoted,
  justifying: quoted,
  overConceding: quoted,
  harsh: quoted,
  reactions: z.array(z.object({ quote: text(300), reaction: text(400) })).max(6).default([]),
  alternatives: z.array(z.object({ instead: text(300), better: text(400) })).max(4).default([]),
  improvedPhrases: z.array(text(300)).min(1).max(3),
  limits: z.string().max(400).optional(),
});
/** AI Response Rewriter — три версии фразы. */
export const rewriteOutput = z.object({
  soft: text(500),
  neutral: text(500),
  confident: text(500),
  note: z.string().max(400).optional(),
});
/** AI Scenario Generator — семя сценария (структуру графа строит код). */
export const scenarioOutput = z.object({
  title: text(100),
  category: z.enum(categories),
  role: text(120),
  persona: z.enum(personaIds),
  context: text(1500),
  goal: text(400),
  counterpartGoal: text(400),
  contradictions: list(4),
  assumptions: list(4),
  opening: text(400),
  openings: z.tuple([text(400), text(400), text(400)]),
  calm: text(400),
  guilt: text(400),
  pressure: text(400),
  example: text(400),
  hidden: text(400),
  objection: text(400),
  memory: text(400),
  twist: text(400),
  twistType: z.enum(twistTypes),
  partial: text(400),
  firm: text(400),
  compromise: text(400),
  close: text(400),
});
/** AI Reply Suggester — варианты следующей реплики пользователя. */
export const suggestStyles = ["ясно", "мягко", "эмпатично", "вопрос", "компромисс", "граница", "пауза"] as const;
export const suggestOutput = z.object({
  options: z
    .array(z.object({ text: text(300), style: z.enum(suggestStyles), why: text(200) }))
    .min(2)
    .max(4),
});
/** AI Scenario Ideas — идеи новых ситуаций. */
export const ideasOutput = z.object({
  ideas: z
    .array(z.object({ title: text(100), description: text(400), category: z.enum(categories), persona: z.enum(personaIds) }))
    .min(1)
    .max(6),
});
/** AI Drill Line — новая реплика давления для микротренировки. */
export const drillLineKinds = ["guilt", "pressure", "objection", "twist", "memory", "ultimatum", "doubt", "deflect"] as const;
export const drillOutput = z.object({ line: text(400), kind: z.enum(drillLineKinds), hint: text(200) });
/** AI Scenario Validator — проверка реалистичности и безопасности. */
export const validateOutput = z.object({
  ok: z.boolean(),
  issues: z
    .array(z.object({ severity: z.enum(["info", "warning", "error"]), text: text(400) }))
    .max(8)
    .default([]),
  suggestions: list(5),
});

export const outputSchemas = {
  dialogue: dialogueOutput,
  coach: coachOutput,
  evaluate: evaluateOutput,
  alternatives: rewriteOutput,
  rewrite: rewriteOutput,
  scenario: scenarioOutput,
  validate: validateOutput,
  suggest: suggestOutput,
  ideas: ideasOutput,
  drill: drillOutput,
} satisfies Record<AIMode, z.ZodType>;
export type DialogueOutput = z.infer<typeof dialogueOutput>;
export type CoachOutput = z.infer<typeof coachOutput>;
export type EvaluateOutput = z.infer<typeof evaluateOutput>;
export type RewriteOutput = z.infer<typeof rewriteOutput>;
export type ScenarioOutput = z.infer<typeof scenarioOutput>;
export type ValidateOutput = z.infer<typeof validateOutput>;
export type SuggestOutput = z.infer<typeof suggestOutput>;
export type IdeasOutput = z.infer<typeof ideasOutput>;
export type DrillOutput = z.infer<typeof drillOutput>;

/** Лимит ответа по модулю: длинный разбор и генерация требуют больше токенов. */
export const maxTokensFor: Record<AIMode, number> = {
  dialogue: 450,
  coach: 700,
  alternatives: 450,
  rewrite: 450,
  evaluate: 1400,
  scenario: 1600,
  validate: 600,
  suggest: 500,
  ideas: 800,
  drill: 300,
};

/** Извлекает первый JSON-объект из ответа (модели иногда оборачивают его в ```json). */
export function extractJson(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const source = fenced ?? raw;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(source.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
export type OutputOf<M extends AIMode> = z.infer<(typeof outputSchemas)[M]>;
export function parseOutput<M extends AIMode>(
  mode: M,
  raw: string,
): { ok: true; data: OutputOf<M> } | { ok: false } {
  const json = extractJson(raw);
  const result = outputSchemas[mode].safeParse(json);
  return result.success ? { ok: true, data: result.data as OutputOf<M> } : { ok: false };
}
