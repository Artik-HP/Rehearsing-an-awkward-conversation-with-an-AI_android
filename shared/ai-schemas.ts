/**
 * Типизированные контракты ответов ИИ-модулей.
 *
 * Модель обязана вернуть JSON; ответ проверяется схемой. Принцип, проверенный
 * живыми прогонами на моделях разных провайдеров (gpt-6.1-sol, claude-haiku-5.5,
 * gemini-3.8-flash): СТРОГО к типам и безопасности, СНИСХОДИТЕЛЬНО к длине.
 *  - лишние элементы списков и слишком длинные строки обрезаются, а не валят ответ;
 *  - неизвестное значение перечисления заменяется безопасным по умолчанию;
 *  - строка вместо объекта-цитаты принимается как цитата;
 *  - отсутствие обязательных полей или неверный тип по-прежнему отклоняется.
 * Если JSON повреждён, шлюз использует безопасный запасной вариант (gateway.ts).
 */
import { z } from "zod";
import { categorySchema, personaIds, stateKeys, twistTypes } from "./types.js";
import type { AIMode, StateKey } from "./types.js";

/** Непустая строка; превышение длины обрезается с многоточием. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .transform((s) =>
      s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s,
    );
/** Массив, у которого лишние элементы отбрасываются. */
const capped = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).transform((a) => a.slice(0, max));
const list = (n: number, max = 400) => capped(text(max), n).default([]);
/** Перечисление с безопасным значением по умолчанию. */
const oneOf = <const T extends readonly [string, ...string[]]>(
  values: T,
  fallback: T[number],
) => z.enum(values).catch(fallback);
/** Изменения состояния: неизвестные ключи отбрасываются, значения ограничиваются ±30. */
const stateDelta = z.record(z.string(), z.unknown()).transform((raw) => {
  const out: Partial<Record<StateKey, number>> = {};
  for (const k of stateKeys) {
    const v = Number(raw[k]);
    if (raw[k] !== undefined && Number.isFinite(v))
      out[k] = Math.max(-30, Math.min(30, v));
  }
  return out;
});
/** Цитата с пояснением; строку модель иногда присылает без пояснения. */
const quote = z.union([
  z.object({ quote: text(300), note: text(400) }),
  text(300).transform((q) => ({ quote: q, note: "Модель не дала пояснения." })),
]);
const quoted = capped(quote, 5).default([]);

/** AI Conversation Simulator — реплика собеседника. */
export const dialogueOutput = z.object({
  reply: text(1200),
  stateDelta: stateDelta.optional(),
  twist: z
    .object({ type: oneOf(twistTypes, "new-argument"), reason: text(300) })
    .nullable()
    .optional()
    .catch(null),
  newFacts: list(3, 300),
  end: z.boolean().optional().catch(undefined),
  safety: z.boolean().optional().catch(undefined),
});
/** Формат OpenRouter для Haiku. Ограничения длины и диапазона остаются в Zod. */
export const dialogueResponseFormat = {
  type: "json_schema",
  json_schema: {
    name: "dialogue_turn",
    strict: true,
    schema: {
      type: "object",
      properties: {
        reply: { type: "string" },
        stateDelta: {
          type: "object",
          properties: Object.fromEntries(stateKeys.map((key) => [key, { type: "number" }])),
          additionalProperties: false,
        },
        twist: { anyOf: [
          { type: "null" },
          {
            type: "object",
            properties: { type: { type: "string", enum: twistTypes }, reason: { type: "string" } },
            required: ["type", "reason"],
            additionalProperties: false,
          },
        ] },
        newFacts: { type: "array", items: { type: "string" } },
        end: { type: "boolean" },
        safety: { type: "boolean" },
      },
      required: ["reply", "stateDelta", "twist", "newFacts", "end", "safety"],
      additionalProperties: false,
    },
  },
} as const;
/** AI Communication Coach — короткие советы. */
export const coachOutput = z.object({
  summary: text(800),
  tips: z
    .array(z.object({ title: text(120), why: text(400), example: text(400) }))
    .min(1)
    .transform((a) => a.slice(0, 4)),
  pauseAdvice: z
    .string()
    .max(2000)
    .optional()
    .catch(undefined)
    .transform((s) => s?.slice(0, 400)),
});
/** AI Dialogue Evaluator — подробный разбор (раздел 8 ТЗ). */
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
  reactions: capped(
    z.union([
      z.object({ quote: text(300), reaction: text(400) }),
      text(300).transform((q) => ({ quote: q, reaction: "—" })),
    ]),
    6,
  ).default([]),
  alternatives: capped(
    z.object({ instead: text(300), better: text(400) }),
    4,
  ).default([]),
  improvedPhrases: z
    .array(text(300))
    .min(1)
    .transform((a) => a.slice(0, 3)),
  limits: z
    .string()
    .optional()
    .catch(undefined)
    .transform((s) => s?.slice(0, 400)),
});
/** AI Response Rewriter — три версии фразы. */
export const perspectiveOutput = z.object({
  summary: text(700),
  hypotheses: z
    .array(
      z.object({
        interpretation: text(400),
        quote: text(300),
        speaker: z.enum(["user", "assistant"]),
        question: text(300),
      }),
    )
    .min(1)
    .max(3),
  limits: text(500),
});
export type PerspectiveOutput = z.infer<typeof perspectiveOutput>;

export const rewriteOutput = z.object({
  soft: text(500),
  neutral: text(500),
  confident: text(500),
  note: z
    .string()
    .optional()
    .catch(undefined)
    .transform((s) => s?.slice(0, 400)),
});
/** AI Scenario Generator — семя сценария (структуру графа строит код). */
export const scenarioOutput = z.object({
  title: text(100),
  category: categorySchema.catch("Просьбы, отказы и границы"),
  role: text(120),
  persona: oneOf(personaIds, "kind-disagreeing"),
  context: text(1500),
  goal: text(400),
  counterpartGoal: text(400),
  contradictions: list(4),
  assumptions: list(4),
  opening: text(400),
  // Некоторые модели присылают объект {ясная, эмпатичная, слабая} — берём значения по порядку.
  openings: z
    .preprocess(
      (v) =>
        v && typeof v === "object" && !Array.isArray(v) ? Object.values(v) : v,
      z.array(text(400)).min(3),
    )
    .transform((a) => [a[0], a[1], a[2]] as [string, string, string]),
  calm: text(400),
  guilt: text(400),
  pressure: text(400),
  example: text(400),
  hidden: text(400),
  objection: text(400),
  memory: text(400),
  twist: text(400),
  twistType: oneOf(twistTypes, "counter-condition"),
  partial: text(400),
  firm: text(400),
  compromise: text(400),
  close: text(400),
});
/** AI Scenario Validator — проверка реалистичности и безопасности. */
export const validateOutput = z.object({
  ok: z.boolean(),
  issues: capped(
    z.object({
      severity: oneOf(["info", "warning", "error"] as const, "warning"),
      text: text(400),
    }),
    8,
  ).default([]),
  suggestions: list(5),
});
/** AI Reply Suggester — варианты следующей реплики пользователя. */
export const suggestStyles = [
  "ясно",
  "мягко",
  "эмпатично",
  "вопрос",
  "компромисс",
  "граница",
  "пауза",
] as const;
export const suggestOutput = z.object({
  options: z
    .array(
      z.object({
        text: text(300),
        style: oneOf(suggestStyles, "ясно"),
        why: text(200),
      }),
    )
    .min(2)
    .transform((a) => a.slice(0, 4)),
});
/** AI Scenario Ideas — идеи новых ситуаций. */
export const ideasOutput = z.object({
  ideas: z
    .array(
      z.object({
        title: text(100),
        description: text(400),
        category: categorySchema.catch("Просьбы, отказы и границы"),
        persona: oneOf(personaIds, "kind-disagreeing"),
      }),
    )
    .min(1)
    .transform((a) => a.slice(0, 6)),
});
/** AI Drill Line — новая реплика давления для микротренировки. */
export const drillLineKinds = [
  "guilt",
  "pressure",
  "objection",
  "twist",
  "memory",
  "ultimatum",
  "doubt",
  "deflect",
] as const;
export const drillOutput = z.object({
  line: text(400),
  kind: oneOf(drillLineKinds, "pressure"),
  hint: text(200),
});

export const outputSchemas = {
  dialogue: dialogueOutput,
  coach: coachOutput,
  evaluate: evaluateOutput,
  perspective: perspectiveOutput,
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

/** Лимит ответа по модулю (с запасом на многословный русский JSON — живой замер). */
export const maxTokensFor: Record<AIMode, number> = {
  // 7.0: на длинных разговорах 450 обрывало ответ (живой прогон 2026-11-09).
  dialogue: 800,
  coach: 900,
  alternatives: 450,
  rewrite: 450,
  evaluate: 2000,
  perspective: 1000,
  scenario: 2600,
  validate: 900,
  suggest: 600,
  ideas: 900,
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
  return result.success
    ? { ok: true, data: result.data as OutputOf<M> }
    : { ok: false };
}
