import { z } from "zod";
import type { MemoryRecord } from "./long-memory.js";

/* ------------------------------------------------------------------ */
/* Категории и уровни                                                  */
/* ------------------------------------------------------------------ */

export const categories = [
  "Романтические отношения",
  "Просьбы, отказы и границы",
  "Врачи и медицина",
  "Работа и карьера",
  "Семья и родственники",
  "Бизнес и фриланс",
  "Бытовые ситуации",
  "Друзья и соседи",
  "Учёба",
  "Родители и дети",
  /* 3.0: девятая целевая категория. Только в конце списка — индексы прежних не меняются. */
  "Финансы и долги",
] as const;
export type Category = (typeof categories)[number];
/** Названия категорий версии 1.0 остаются читаемыми в истории и импортах. */
export const legacyCategories: Record<string, Category> = {
  "Покупки и услуги": "Бытовые ситуации",
  Отношения: "Просьбы, отказы и границы",
  "Повседневное общение": "Просьбы, отказы и границы",
  // Короткие названия, которые может вернуть генератор ИИ.
  Финансы: "Финансы и долги",
  "Деньги и долги": "Финансы и долги",
};
export const categorySchema = z.preprocess(
  (value) =>
    typeof value === "string" && Object.hasOwn(legacyCategories, value)
      ? legacyCategories[value]
      : value,
  z.enum(categories),
);

/**
 * Пять уровней. Значения easy/medium/hard сохранены из версии 1.0,
 * поэтому старые попытки и запросы остаются валидными.
 */
export const difficulties = [
  "easy",
  "medium",
  "emotional",
  "hard",
  "extreme",
] as const;
export const difficultySchema = z.enum(difficulties);
export type Difficulty = z.infer<typeof difficultySchema>;
export const levelOf = (d: Difficulty) => difficulties.indexOf(d) + 1;

export const coachStyleSchema = z.enum(["supportive", "neutral", "strict"]);
export type CoachStyle = z.infer<typeof coachStyleSchema>;

/* ------------------------------------------------------------------ */
/* Сообщения и эмоциональная модель                                    */
/* ------------------------------------------------------------------ */

export const messageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(4000),
  })
  .strict();
export type Message = z.infer<typeof messageSchema> & {
  /** Стабильный локальный источник. В облачном окне остаются только role и content. */
  id?: string;
  factWarning?: true;
  /** Local branch snapshot: never sent as a user/assistant message to the provider. */
  memorySnapshot?: { facts: string[]; twistCount: number; records?: MemoryRecord[] };
  /** 5.0 §5: имя участника, сказавшего реплику (многоперсонажная сцена). */
  speaker?: string;
  nodeId?: string;
  /** Состояние симуляции после этой реплики (только локально). */
  state?: SimState;
  skill?: Skill;
  twist?: string;
};

export const stateKeys = [
  "trust",
  "irritation",
  "openness",
  "interest",
  "threat",
  "engagement",
  "certainty",
] as const;
export type StateKey = (typeof stateKeys)[number];
export type SimState = Record<StateKey, number>;
export const stateSchema = z
  .object(
    Object.fromEntries(
      stateKeys.map((k) => [k, z.number().min(0).max(100)]),
    ) as Record<StateKey, z.ZodNumber>,
  )
  .strict();
export const stateDeltaSchema = z
  .object(
    Object.fromEntries(
      stateKeys.map((k) => [k, z.number().min(-30).max(30).optional()]),
    ) as Record<StateKey, z.ZodOptional<z.ZodNumber>>,
  )
  .strict();

/* ------------------------------------------------------------------ */
/* Сценарий                                                            */
/* ------------------------------------------------------------------ */

/** clear/explain/pause — значения версии 1.0. */
export const skills = [
  "clear",
  "explain",
  "pause",
  "empathy",
  "question",
  "boundary",
  "compromise",
  "summary",
  "apology",
  "concede",
  "harsh",
] as const;
export type Skill = (typeof skills)[number];

export const outcomes = [
  "agreement",
  "partial",
  "no-deal",
  "pause",
  "conceded",
] as const;
export type Outcome = (typeof outcomes)[number];

export const nodeKinds = [
  "opening",
  "calm",
  "guilt",
  "pressure",
  "clarify",
  "hidden",
  "objection",
  "memory",
  "twist",
  "escalate",
  "withdraw",
  "concede",
  "explain",
  "partial",
  "followup",
  "deflect",
  "ultimatum",
  "warm",
  "doubt",
  "end",
] as const;
export type NodeKind = (typeof nodeKinds)[number];

const nodeId = z.string().regex(/^[a-z][a-z0-9-]{0,49}$/);
const choiceSchema = z
  .object({
    text: z.string().min(1).max(500),
    /** id узла, "$branch" (v1: calm/guilt/pressure) или "$react" (v2: выбор по состоянию). */
    next: z.string().min(1),
    skill: z.enum(skills),
    options: z.array(nodeId).min(1).max(10).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.next === "$react" && !value.options?.length)
      ctx.addIssue({ code: "custom", message: "Для $react нужны options" });
  });
const nodeSchema = z.object({
  text: z.string().max(2000),
  choices: z.array(choiceSchema).max(8),
  terminal: z.boolean().optional(),
  kind: z.enum(nodeKinds).optional(),
  outcome: z.enum(outcomes).optional(),
});
export const personaIds = [
  "rational",
  "emotional",
  "touchy",
  "persistent",
  "passive-aggressive",
  "kind-disagreeing",
  "strict-boss",
  "insecure",
  "avoidant",
  "skeptical-doctor",
  "busy-specialist",
  "demanding-client",
  "jealous-partner",
  "guilt-tripper",
  "compromiser",
  "open-partner",
  "reserved-partner",
  "cautious-partner",
  "hurt-partner",
  "conflict-avoiding",
  "fair-critic",
  "calm-doctor",
  "time-pressed-doctor",
  "direct-colleague",
  "accountable-partner",
  /* 4.0 §5: ещё 15 профилей — только в конце, прежние ID не меняются. */
  "argumentative",
  "stubborn",
  "distrustful",
  "anxious",
  "shy",
  "outgoing",
  "playful",
  "busy-uninterested",
  "hr-recruiter",
  "tech-interviewer",
  "small-business-owner",
  "supportive-boss",
  "pushy-relative",
  "elderly-parent",
  "fairness-seeker",
] as const;
export type PersonaId = (typeof personaIds)[number];
export const twistTypes = [
  "new-argument",
  "old-grievance",
  "partial-agree",
  "money",
  "immediate-decision",
  "silence",
  "ask-example",
  "counter-condition",
  "warmer-tone",
  "unexpected-compromise",
] as const;
export type TwistType = (typeof twistTypes)[number];

const shortList = (n: number, len = 300) =>
  z.array(z.string().min(1).max(len)).max(n);
export const scenarioSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,80}$/),
    title: z.string().min(1).max(100),
    category: categorySchema,
    role: z.string().min(1).max(120),
    context: z.string().min(1).max(2000),
    goal: z.string().min(1).max(500),
    duration: z.string().max(30),
    tag: z.string().max(60),
    start: z.string(),
    nodes: z.record(nodeId, nodeSchema),
    custom: z.boolean().optional(),
    /* --- версия 2 --- */
    version: z.literal(2).optional(),
    persona: z.enum(personaIds).optional(),
    counterpartGoal: z.string().max(500).optional(),
    hiddenInterests: shortList(5).optional(),
    objections: shortList(6).optional(),
    memory: shortList(8).optional(),
    twists: shortList(6).optional(),
    safety: z.enum(["standard", "medical"]).optional(),
    skillsFocus: z.array(z.enum(skills)).max(6).optional(),
    setup: z.record(z.string().max(40), z.string().max(600)).optional(),
    /* --- версия 3: расширенные поля (предыстория, роли, исходы, ошибки, повтор). Проверяются shared/scenario-v3.ts --- */
    v3: z.unknown().optional(),
  })
  .superRefine((value, ctx) => {
    const ids = Object.keys(value.nodes);
    if (!Object.hasOwn(value.nodes, value.start))
      ctx.addIssue({
        code: "custom",
        message: "Стартовая реплика отсутствует",
      });
    if (ids.length > 100) {
      ctx.addIssue({ code: "custom", message: "Допускается до 100 узлов" });
      return;
    }
    const targets = (choice: Choice): string[] =>
      choice.next === "$branch"
        ? ["calm", "guilt", "pressure"]
        : choice.next === "$react"
          ? (choice.options ?? [])
          : [choice.next];
    for (const [id, node] of Object.entries(value.nodes)) {
      if (!node.terminal && !node.choices.length)
        ctx.addIssue({
          code: "custom",
          message: `У реплики «${id}» нет продолжения`,
        });
      if (node.terminal && node.choices.length)
        ctx.addIssue({
          code: "custom",
          message: `Завершающая реплика «${id}» не должна иметь вариантов`,
        });
      for (const choice of node.choices)
        for (const target of targets(choice))
          if (!Object.hasOwn(value.nodes, target))
            ctx.addIssue({
              code: "custom",
              message: `Ветка «${target}» не найдена`,
            });
    }
    const requiredNodes = value.setup?.guidedPractice === "1"
      ? ["opening", "priority", "clarify", "objection", "offer", "unclear", "accepted", "refused", "pause"]
      : ["calm", "guilt", "pressure"];
    for (const id of requiredNodes)
      if (!Object.hasOwn(value.nodes, id))
        ctx.addIssue({ code: "custom", message: "Нет обязательной ветки" });
    // Каждый узел должен иметь путь к завершению при ЛЮБОМ выборе движка:
    // для $branch/$react все варианты должны уметь завершиться.
    const canFinish = new Set(ids.filter((id) => value.nodes[id].terminal));
    let changed = true;
    while (changed) {
      changed = false;
      for (const [id, node] of Object.entries(value.nodes)) {
        if (canFinish.has(id)) continue;
        if (
          node.choices.some((choice) =>
            targets(choice).every((t) => canFinish.has(t)),
          )
        ) {
          canFinish.add(id);
          changed = true;
        }
      }
    }
    if (ids.some((id) => !canFinish.has(id)))
      ctx.addIssue({
        code: "custom",
        message: "У каждого узла должен быть путь к завершению",
      });
  });
export type Scenario = z.infer<typeof scenarioSchema>;
export type ScenarioNode = Scenario["nodes"][string];
export interface Choice {
  text: string;
  next: string;
  skill: Skill;
  options?: string[];
}
export type Branch = "auto" | Exclude<NodeKind, "opening" | "end" | "explain">;

/* ------------------------------------------------------------------ */
/* Контракт ИИ                                                         */
/* ------------------------------------------------------------------ */

/** Основная модель приложения (решение владельца, 2026-11-09). Пользователь может выбрать другую в настройках. */
export const DEFAULT_MODEL = "anthropic/claude-haiku-5.5";

export const aiModes = [
  "dialogue",
  "coach",
  "alternatives",
  "rewrite",
  "evaluate",
  "perspective",
  "scenario",
  "validate",
  "suggest",
  "ideas",
  "drill",
] as const;
export type AIMode = (typeof aiModes)[number];

export const aiContextSchema = z
  .object({
    persona: z.enum(personaIds).optional(),
    role: z.string().max(120).optional(),
    counterpartGoal: z.string().max(500).optional(),
    hiddenInterests: shortList(5).optional(),
    memory: shortList(12).optional(),
    revisitUserBoundary: z.enum(["height", "alcohol", "seafood"]).optional(),
    state: stateSchema.optional(),
    twistAllowed: z.boolean().optional(),
    // 7.0: долгие разговоры — номер хода больше не ограничен сотней.
    turn: z.number().int().min(0).max(5000).optional(),
    maxTurns: z.number().int().min(1).max(1000).optional(),
    /** Резюме ранней части разговора, не попавшей в окно последних реплик. */
    summary: z.string().max(1500).optional(),
    chronicle: z.string().max(600).optional(),
    /** 7.0 §4.4: дословные реплики из ранней части разговора, когда пользователь вспоминает прошлое. */
    quotes: shortList(3).optional(),
    /** Желаемая длина разговора; open — без лимита по числу реплик. */
    length: z.enum(["short", "normal", "deep", "long", "open"]).optional(),
    /** 5.0 §5: участники многоперсонажной сцены и говорящий на этом ходу. */
    participants: z
      .array(z.object({ name: z.string().min(1).max(40), role: z.string().max(80), goal: z.string().max(300) }).strict())
      .max(3)
      .optional(),
    speaker: z.string().max(40).optional(),
    /** 7.0 §17: инициативность собеседника. */
    initiative: z.enum(["low", "normal", "high", "adaptive"]).optional(),
    /** 3.0 §9: тонкая настройка поведения собеседника. */
    tuning: z
      .object({
        objections: z.enum(["low", "normal", "high"]),
        emotionality: z.enum(["low", "normal", "high"]),
        twists: z.enum(["low", "normal", "high"]),
      })
      .strict()
      .optional(),
    setup: z
      .record(z.string().max(40), z.string().max(600))
      .refine((v) => Object.keys(v).length <= 14, "Слишком много полей")
      .optional(),
    medical: z.boolean().optional(),
  })
  .strict();
export type AIContext = z.infer<typeof aiContextSchema>;

export const aiRequestSchema = z
  .object({
    mode: z.enum(aiModes),
    consent: z.literal(true),
    model: z
      .string()
      .regex(/^[\w./:+-]{1,150}$/)
      .optional(),
    difficulty: difficultySchema,
    style: coachStyleSchema,
    situation: z.string().trim().min(1).max(2500),
    goal: z.string().trim().min(1).max(500),
    messages: z.array(messageSchema).min(1).max(14),
    sessionId: z.string().uuid(),
    context: aiContextSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.messages.reduce((sum, m) => sum + m.content.length, 0) > 14000)
      ctx.addIssue({ code: "custom", message: "История слишком длинная" });
    if (value.messages.at(-1)?.role !== "user")
      ctx.addIssue({
        code: "custom",
        message: "Последняя реплика должна быть пользовательской",
      });
  });
export type AIRequest = z.infer<typeof aiRequestSchema>;
export interface ModelInfo {
  id: string;
  name: string;
  prompt: number | null;
  completion: number | null;
  request: number | null;
  context: number;
}
export interface AIResult {
  text: string;
  /** Проверенный структурированный ответ модуля (см. shared/ai-schemas.ts). */
  data?: unknown;
  /** true, если модель не вернула валидный JSON и использован безопасный запасной вариант. */
  fallback?: boolean;
  model: string;
  estimatedCost: number | null;
  chargedCost: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
}
