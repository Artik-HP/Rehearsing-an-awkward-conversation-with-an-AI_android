/**
 * ScenarioV3 — расширенный контракт сценария (REHEARSAL AI 3.0, фаза 4).
 *
 * Отдельный совместимый контракт: сохранённые Scenario v1/v2 НЕ мигрируются.
 *  - v3ToScenario: V3 → обычный играемый Scenario (граф v2 + поле v3 с метаданными).
 *    Граф проходит прежнюю проверку scenarioSchema: ссылки, достижимость финала
 *    при любом выборе движка, отсутствие тупиков и бесконечных циклов.
 *  - legacyToV3View: любой старый сценарий → V3-представление только для чтения.
 *    Недостающее НЕ дорисовывается: число стартовых фраз остаётся фактическим,
 *    а поле derived показывает, что структура выведена автоматически.
 *  - validateV3: структурные ошибки отдельно от эвристических предупреждений.
 *    Эвристики не доказывают смысл, реалистичность или медицинскую корректность.
 */
import { z } from "zod";
import { categorySchema, outcomes, personaIds, scenarioSchema, skills } from "./types.js";
import type { Choice, Outcome, Scenario, Skill } from "./types.js";

const nodeId = z.string().regex(/^[a-z][a-z0-9-]{0,49}$/);
const line = (max = 400) => z.string().trim().min(2).max(max);

export const openingIntents = ["direct", "i-statement", "question", "soft", "weak"] as const;
export type OpeningIntent = (typeof openingIntents)[number];
export const openingIntentLabels: Record<OpeningIntent, string> = {
  direct: "Прямо",
  "i-statement": "Я-сообщение",
  question: "С вопроса",
  soft: "Мягко, с поиском решения",
  weak: "Неуверенно, с оправданиями",
};

const v3Choice = z.object({
  text: line(500),
  skill: z.enum(skills),
  /** Конкретный узел или несколько кандидатов — тогда выбирает движок по состоянию. */
  next: z.union([nodeId, z.array(nodeId).min(1).max(10)]),
});
const v3Node = z.object({
  text: line(2000),
  kind: z.string().max(20).optional(),
  /** К какой ветке относится узел (для валидатора и разбора). */
  branch: z.string().max(30).optional(),
  choices: z.array(v3Choice).max(8).default([]),
  outcome: z.enum(outcomes).optional(),
  reveals: z.array(nodeId).max(8).optional(),
  requires: z.array(nodeId).max(8).optional(),
});

export const scenarioV3Schema = z
  .object({
    version: z.literal(3),
    id: z.string().regex(/^[a-z0-9-]{1,80}$/),
    title: line(100),
    category: categorySchema,
    tag: z.string().max(60),
    duration: z.string().max(30),
    persona: z.enum(personaIds),
    safety: z.enum(["standard", "medical"]).default("standard"),
    skillsFocus: z.array(z.enum(skills)).max(6).default([]),
    background: z.object({
      /** Что произошло до разговора. */
      story: line(1500),
      /** Кто эти люди друг другу. */
      relationship: line(400),
      /** Факты общей истории — их помнит собеседник. */
      history: z.array(line(300)).min(1).max(8),
      knownFacts: z.array(nodeId).max(8).optional(),
    }),
    roles: z.object({
      user: z.object({
        role: line(120),
        goal: line(400),
        /** Что важно сказать обязательно. */
        keyPoints: z.array(line(300)).min(1).max(5),
        /** Что пользователь не готов принять. */
        limits: z.array(line(300)).min(1).max(5),
      }),
      counterpart: z.object({
        role: line(120),
        goal: line(400),
        hiddenInterests: z.array(line(300)).min(1).max(5),
        /** Что задевает собеседника — гипотеза сценария, не факт о реальном человеке. */
        sensitivities: z.array(line(300)).min(1).max(5),
      }),
    }),
    emotionalContext: z.object({
      user: line(400),
      counterpart: line(400),
      stakes: line(400),
    }),
    /** Первая реплика собеседника. */
    opener: line(400),
    /** Ровно пять стартовых формулировок пользователя. */
    openings: z
      .array(z.object({ text: line(500), skill: z.enum(skills), intent: z.enum(openingIntents), next: z.array(nodeId).min(1).max(10) }))
      .length(5),
    branches: z
      .array(z.object({ id: z.string().regex(/^[a-z][a-z0-9-]{0,29}$/), title: line(80), description: line(400), entry: nodeId }))
      .min(3)
      .max(6),
    nodes: z.record(nodeId, v3Node),
    outcomes: z
      .array(z.object({ node: nodeId, outcome: z.enum(outcomes), title: line(100), meaning: line(400), nextStep: line(400) }))
      .min(3),
    mistakes: z
      .array(
        z.object({
          id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
          title: line(100),
          /** Пример такой реплики. */
          example: line(300),
          why: line(400),
          instead: line(300),
          /** По какому типу реплики ошибку можно заметить в попытке (эвристика). */
          skill: z.enum(skills).optional(),
        }),
      )
      .min(3)
      .max(8),
    /** 4.0 §2: основной конфликт, условия завершения и критерии оценки (необязательно). */
    core: z
      .object({
        conflict: line(400),
        endConditions: z.array(line(200)).min(1).max(5),
        criteria: z.array(line(200)).min(2).max(5),
      })
      .strict()
      .optional(),
    retraining: z.object({
      focus: line(300),
      /** Трудные моменты, с которых можно начать повтор. */
      repeatFrom: z.array(nodeId).min(1).max(5),
      drills: z.array(line(300)).min(1).max(5),
    }),
  })
  .strict();
export type ScenarioV3 = z.infer<typeof scenarioV3Schema>;
/** Метаданные V3, которые едут вместе с играемым сценарием (поле Scenario.v3). */
export type V3Extras = Omit<ScenarioV3, "nodes" | "openings" | "opener"> & {
  openings: { text: string; skill: Skill; intent: OpeningIntent }[];
};

/* ------------------------------------------------------------------ */
/* V3 → играемый сценарий                                               */
/* ------------------------------------------------------------------ */

const toChoice = (c: { text: string; skill: Skill; next: string | string[] }): Choice =>
  Array.isArray(c.next) ? (c.next.length === 1 ? { text: c.text, skill: c.skill, next: c.next[0] } : { text: c.text, skill: c.skill, next: "$react", options: c.next }) : { text: c.text, skill: c.skill, next: c.next };

/** Обязательные для совместимости v1 узлы calm/guilt/pressure должны быть в V3-графе. */
export function v3ToScenario(input: ScenarioV3, validate = true): Scenario {
  const v3 = validate ? scenarioV3Schema.parse(input) : input;
  const nodes: Scenario["nodes"] = {
    start: {
      kind: "opening",
      text: v3.opener,
      choices: v3.openings.map((o) => toChoice({ text: o.text, skill: o.skill, next: o.next })),
    },
  };
  for (const [id, node] of Object.entries(v3.nodes)) {
    const terminal = !node.choices.length;
    nodes[id] = {
      text: node.text,
      choices: node.choices.map(toChoice),
      ...(node.kind ? { kind: node.kind as Scenario["nodes"][string]["kind"] } : {}),
      ...(terminal ? { terminal: true, kind: "end" as const } : {}),
      ...(node.outcome ? { outcome: node.outcome } : {}),
    };
  }
  const { nodes: _n, opener: _o, openings, ...rest } = v3;
  void _n;
  void _o;
  const extras: V3Extras = { ...rest, openings: openings.map(({ text, skill, intent }) => ({ text, skill, intent })) };
  const scenario = {
    id: v3.id,
    title: v3.title,
    category: v3.category,
    role: v3.roles.counterpart.role,
    context: `${v3.background.story} ${v3.background.relationship}`.slice(0, 2000),
    goal: v3.roles.user.goal,
    duration: v3.duration,
    tag: v3.tag,
    start: "start",
    nodes,
    version: 2 as const,
    persona: v3.persona,
    counterpartGoal: v3.roles.counterpart.goal,
    hiddenInterests: v3.roles.counterpart.hiddenInterests,
    memory: v3.background.history,
    safety: v3.safety,
    skillsFocus: v3.skillsFocus,
    v3: extras,
  };
  return validate ? scenarioSchema.parse(scenario) : (scenario as Scenario);
}

/** Типизированный доступ к метаданным V3 у играемого сценария (или undefined у старых). */
export function v3Extras(scenario: Scenario): V3Extras | undefined {
  const raw = scenario.v3 as V3Extras | undefined;
  return raw && typeof raw === "object" && raw.version === 3 && Array.isArray(raw.openings) ? raw : undefined;
}

/* ------------------------------------------------------------------ */
/* Старый сценарий → V3-представление (только чтение, без миграции)     */
/* ------------------------------------------------------------------ */

export interface V3View {
  /** true — структура выведена автоматически из старого сценария. */
  derived: boolean;
  background: string;
  relationship?: string;
  history: string[];
  userGoal: string;
  counterpartRole: string;
  counterpartGoal?: string;
  hiddenInterests: string[];
  emotionalContext?: ScenarioV3["emotionalContext"];
  openings: { text: string; skill: Skill; intent?: OpeningIntent }[];
  branches: { id: string; title: string }[];
  outcomes: { outcome: Outcome; title: string; meaning?: string }[];
  mistakes: ScenarioV3["mistakes"];
  repeatFrom: string[];
}
const derivedBranchTitles: Record<string, string> = {
  calm: "Собеседник принимает",
  guilt: "Давление чувством вины",
  pressure: "Настойчивое давление",
  objection: "Новый аргумент",
  withdraw: "Собеседник замыкается",
  escalate: "Эскалация",
};
const outcomeTitles: Record<Outcome, string> = {
  agreement: "Договорённость",
  partial: "Частичная договорённость",
  "no-deal": "Завершение без соглашения",
  pause: "Пауза",
  conceded: "Уступка под давлением",
};
export function legacyToV3View(scenario: Scenario): V3View {
  const x = v3Extras(scenario);
  if (x)
    return {
      derived: false,
      background: x.background.story,
      relationship: x.background.relationship,
      history: x.background.history,
      userGoal: x.roles.user.goal,
      counterpartRole: x.roles.counterpart.role,
      counterpartGoal: x.roles.counterpart.goal,
      hiddenInterests: x.roles.counterpart.hiddenInterests,
      emotionalContext: x.emotionalContext,
      openings: x.openings,
      branches: x.branches.map(({ id, title }) => ({ id, title })),
      outcomes: x.outcomes.map(({ outcome, title, meaning }) => ({ outcome, title, meaning })),
      mistakes: x.mistakes,
      repeatFrom: x.retraining.repeatFrom,
    };
  const terminalOutcomes = [...new Set(Object.values(scenario.nodes).flatMap((n) => (n.terminal && n.outcome ? [n.outcome] : [])))];
  return {
    derived: true,
    background: scenario.context,
    history: scenario.memory ?? [],
    userGoal: scenario.goal,
    counterpartRole: scenario.role,
    counterpartGoal: scenario.counterpartGoal,
    hiddenInterests: scenario.hiddenInterests ?? [],
    // Фактическое число стартовых фраз — без дорисовки до пяти.
    openings: (scenario.nodes[scenario.start]?.choices ?? []).map(({ text, skill }) => ({ text, skill })),
    branches: Object.keys(derivedBranchTitles)
      .filter((id) => scenario.nodes[id])
      .map((id) => ({ id, title: derivedBranchTitles[id] })),
    outcomes: (terminalOutcomes.length ? terminalOutcomes : (["agreement", "pause"] as Outcome[])).map((o) => ({ outcome: o, title: outcomeTitles[o] })),
    mistakes: [],
    repeatFrom: ["guilt", "pressure"].filter((id) => scenario.nodes[id]),
  };
}

/* ------------------------------------------------------------------ */
/* Валидатор                                                            */
/* ------------------------------------------------------------------ */

export interface V3Report {
  ok: boolean;
  /** Структурные нарушения — сценарий нельзя выпускать. */
  errors: string[];
  /** Эвристики: требуют внимания автора, но не доказывают ошибку смысла. */
  warnings: string[];
  stats: { nodes: number; branches: number; reachableOutcomes: number; openingIntents: number };
}
const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/ё/g, "е")
      .split(/[^a-zа-я0-9]+/)
      .filter((w) => w.length > 2),
  );
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / (x.size + y.size - common);
}
const targetsOf = (c: Choice) => (c.next === "$react" ? (c.options ?? []) : [c.next]);
function reachableFrom(scenario: Scenario, from: string, stopAt: ReadonlySet<string> = new Set()): Set<string> {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const id = queue.pop()!;
    if (stopAt.has(id)) continue;
    const node = scenario.nodes[id];
    for (const c of node?.choices ?? [])
      for (const t of targetsOf(c))
        if (!seen.has(t)) {
          seen.add(t);
          queue.push(t);
        }
  }
  return seen;
}
const formalRoles = /врач|доктор|нарколог|психиатр|терапевт|руковод|начальник|директор|клиент|заказчик|преподава|менеджер|сотрудник/i;
const medicalRisk = /\d+\s?(мг|мл|миллиграмм)|(увелич|сниз|уменьш|прекрат|отмен|брос)\w*\s+(себе\s+)?(дозу|приём|прием|лечение|препарат|таблетк)/i;

export function validateV3(input: unknown): V3Report {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = scenarioV3Schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "сценарий"}: ${i.message}`),
      warnings,
      stats: { nodes: 0, branches: 0, reachableOutcomes: 0, openingIntents: 0 },
    };
  }
  const v3 = parsed.data;
  const ids = new Set(Object.keys(v3.nodes));
  const ref = (id: string, where: string) => {
    if (!ids.has(id)) errors.push(`${where}: узел «${id}» не найден`);
  };
  // Ссылки.
  v3.openings.forEach((o, i) => o.next.forEach((n) => ref(n, `openings[${i}]`)));
  v3.branches.forEach((b) => ref(b.entry, `ветка «${b.id}»`));
  v3.outcomes.forEach((o) => ref(o.node, `исход «${o.title}»`));
  v3.retraining.repeatFrom.forEach((n) => ref(n, "retraining.repeatFrom"));
  for (const [id, node] of Object.entries(v3.nodes))
    for (const c of node.choices) (Array.isArray(c.next) ? c.next : [c.next]).forEach((n) => ref(n, `узел «${id}»`));
  if (ids.has("start")) errors.push("Узел «start» зарезервирован: первая реплика задаётся полем opener");
  for (const id of ["calm", "guilt", "pressure"])
    if (!ids.has(id)) errors.push(`Нет узла «${id}», обязательного для совместимости с движком`);
  if (errors.length) return { ok: false, errors, warnings, stats: { nodes: ids.size, branches: v3.branches.length, reachableOutcomes: 0, openingIntents: 0 } };

  // Граф: тот же контроль, что у играемых сценариев (тупики, циклы без выхода).
  const playable = scenarioSchema.safeParse(v3ToScenario(v3, false));
  if (!playable.success) for (const i of playable.error.issues) errors.push(`Граф: ${i.message}`);
  const scenario = v3ToScenario(v3, false);
  const fromStart = reachableFrom(scenario, "start");
  for (const id of ids) if (!fromStart.has(id)) errors.push(`Узел «${id}» недостижим от начала`);
  // Для каждого требования ищем путь, на котором раскрывающая реплика ещё не прозвучала.
  const withoutFact = new Map<string, Set<string>>();
  for (const [id, node] of Object.entries(v3.nodes)) {
    for (const fact of node.requires ?? []) {
      if (v3.background.knownFacts?.includes(fact)) continue;
      if (!withoutFact.has(fact)) {
        const revealing = Object.entries(v3.nodes).filter(([, candidate]) => candidate.reveals?.includes(fact)).map(([name]) => name);
        withoutFact.set(fact, reachableFrom(scenario, "start", new Set(revealing)));
      }
      if (withoutFact.get(fact)!.has(id)) errors.push(`Узел «${id}»: факт «${fact}» известен не на всех путях`);
    }
  }
  // Каждая ветка достижима и сама может завершиться.
  for (const b of v3.branches) {
    if (!fromStart.has(b.entry)) errors.push(`Ветка «${b.id}» недостижима от начала`);
    const reach = reachableFrom(scenario, b.entry);
    if (![...reach].some((id) => scenario.nodes[id]?.terminal)) errors.push(`Из ветки «${b.id}» нельзя дойти до исхода`);
  }
  // Исходы.
  for (const o of v3.outcomes) {
    const node = v3.nodes[o.node];
    if (node.choices.length) errors.push(`Исход «${o.title}» указывает на незавершающий узел «${o.node}»`);
    if (node.outcome && node.outcome !== o.outcome) errors.push(`Исход «${o.title}»: тип ${o.outcome} не совпадает с узлом (${node.outcome})`);
  }
  const reachableOutcomes = new Set(v3.outcomes.filter((o) => fromStart.has(o.node)).map((o) => o.outcome));
  if (reachableOutcomes.size < 3) errors.push(`Нужно минимум три разных достижимых исхода, сейчас ${reachableOutcomes.size}`);
  for (const id of v3.retraining.repeatFrom)
    if (!v3.nodes[id].choices.length) errors.push(`Повтор с «${id}» невозможен: это завершающий узел`);
  // Разнообразие стартовых фраз.
  const intents = new Set(v3.openings.map((o) => o.intent));
  if (intents.size < 5) errors.push(`Пять стартовых фраз должны иметь пять разных намерений, сейчас ${intents.size}`);
  for (let i = 0; i < 5; i++)
    for (let j = i + 1; j < 5; j++)
      if (similarity(v3.openings[i].text, v3.openings[j].text) > 0.5)
        errors.push(`Стартовые фразы ${i + 1} и ${j + 1} слишком похожи`);
  // Ошибки и повтор.
  if (new Set(v3.mistakes.map((m) => m.id)).size !== v3.mistakes.length) errors.push("Повторяющиеся id типичных ошибок");

  // ---- Эвристики (не доказательство) ----
  const lines: { where: string; text: string; user: boolean }[] = [
    { where: "opener", text: v3.opener, user: false },
    ...v3.openings.map((o, i) => ({ where: `opening ${i + 1}`, text: o.text, user: true })),
    ...Object.entries(v3.nodes).flatMap(([id, n]) => [
      { where: `узел ${id}`, text: n.text, user: false },
      ...n.choices.map((c, k) => ({ where: `узел ${id} / вариант ${k + 1}`, text: c.text, user: true })),
    ]),
  ];
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++)
      if (lines[i].text === lines[j].text || similarity(lines[i].text, lines[j].text) > 0.85)
        warnings.push(`Эвристика: почти одинаковые реплики (${lines[i].where} и ${lines[j].where})`);
  const formal = formalRoles.test(v3.roles.counterpart.role);
  for (const l of lines.filter((x) => x.user)) {
    if (formal && /(^|\s)(ты|тебе|тебя|твой|твоя)(\s|[,.!?])/i.test(l.text))
      warnings.push(`Эвристика: обращение на «ты» к роли «${v3.roles.counterpart.role}» (${l.where})`);
    if (!formal && /(^|\s)(вы|вам|вас|ваш)(\s|[,.!?])/i.test(l.text) && v3.category === "Романтические отношения")
      warnings.push(`Эвристика: обращение на «вы» к партнёру (${l.where})`);
  }
  for (const l of lines)
    if (medicalRisk.test(l.text)) warnings.push(`Эвристика: возможная медицинская рекомендация или доза (${l.where}) — нужна проверка специалистом`);
  // Скрытое не должно проговариваться в том, что пользователь видит до разговора.
  // Общие слова ситуации («квартира», «отношения», «рассказать») сами по себе ничего не раскрывают.
  const generic = new Set(["отноше", "кварти", "расска", "разгов", "говори", "сказат", "работа", "партне", "вместе", "чувств", "сейчас", "потому", "челове", "догово"]);
  const stems = (s: string) => new Set([...words(s)].filter((w) => w.length >= 7).map((w) => w.slice(0, 6)).filter((w) => !generic.has(w)));
  const visible = stems([v3.background.story, v3.background.relationship, v3.roles.user.goal, v3.roles.counterpart.role, v3.roles.counterpart.goal].join(" "));
  for (const h of v3.roles.counterpart.hiddenInterests) {
    const leak = [...stems(h)].filter((w) => visible.has(w));
    if (leak.length) warnings.push(`Эвристика: скрытый интерес «${h}» виден до разговора (общие основы: ${leak.join(", ")})`);
  }
  if (v3.category === "Врачи и медицина" && v3.safety !== "medical") warnings.push("Эвристика: медицинская категория без safety: medical");

  return {
    ok: errors.length === 0,
    errors,
    warnings: [...new Set(warnings)],
    stats: { nodes: ids.size + 1, branches: v3.branches.length, reachableOutcomes: reachableOutcomes.size, openingIntents: intents.size },
  };
}

/* ------------------------------------------------------------------ */
/* Межсценарная проверка: партия не должна быть шаблоном с подстановкой */
/* ------------------------------------------------------------------ */

const linesOf = (s: Scenario) =>
  Object.entries(s.nodes).flatMap(([id, n]) => [
    { where: `${s.id}/${id}`, text: n.text },
    ...n.choices.map((c, k) => ({ where: `${s.id}/${id}#${k + 1}`, text: c.text })),
  ]);

/**
 * Эвристика для авторов: почти одинаковые реплики в разных сценариях и
 * слишком большое общее словарное пересечение двух V3-сценариев.
 * Короткие служебные реплики (меньше четырёх значимых слов) не сравниваются.
 */
export function crossCheckV3(library: ScenarioV3[], others: Scenario[] = [], lineLimit = 0.8, scenarioLimit = 0.35): string[] {
  const played = library.map((s) => v3ToScenario(s, false));
  const prepared = (s: Scenario) => linesOf(s).map((l) => ({ ...l, w: words(l.text) }));
  const jaccard = (x: Set<string>, y: Set<string>) => {
    const smaller = x.size <= y.size ? x : y;
    const larger = smaller === x ? y : x;
    let common = 0;
    for (const w of smaller) if (larger.has(w)) common++;
    return common / (x.size + y.size - common);
  };
  const v3Data = played.map((s) => {
    const lines = prepared(s);
    return { s, lines: lines.filter((l) => l.w.size >= 4), vocabulary: new Set(lines.flatMap((l) => [...l.w])) };
  });
  const pool = [...v3Data, ...others.map((s) => ({ s, lines: prepared(s).filter((l) => l.w.size >= 4) }))];
  const out: string[] = [];
  const hits = new Map<string, { other: string; count: number }>();
  v3Data.forEach(({ s: a, lines, vocabulary }, i) => {
    for (let j = 0; j < pool.length; j++) {
      const b = pool[j].s;
      if (b.id === a.id || (j < played.length && j <= i)) continue;
      for (const x of lines) {
        for (const y of pool[j].lines) {
          // Даже если все слова меньшего набора совпадают, сходство не выше этого отношения.
          if (Math.min(x.w.size, y.w.size) / Math.max(x.w.size, y.w.size) <= lineLimit) continue;
          if (!(jaccard(x.w, y.w) > lineLimit)) continue;
          const prev = hits.get(x.where);
          if (prev) prev.count++;
          else hits.set(x.where, { other: y.where, count: 1 });
        }
      }
      if (j < played.length) {
        const overlap = jaccard(vocabulary, v3Data[j].vocabulary);
        if (overlap > scenarioLimit) out.push(`Сценарии ${a.id} и ${b.id} слишком похожи по словарю (${overlap.toFixed(2)})`);
      }
    }
  });
  for (const [where, h] of hits) out.push(`Повтор между сценариями: ${where} ≈ ${h.other}${h.count > 1 ? ` и ещё ${h.count - 1}` : ""}`);
  return out;
}

/* ------------------------------------------------------------------ */
/* 3.0 §25: карточка качества сценария                                  */
/* ------------------------------------------------------------------ */

export type QualityMark = "pass" | "warn" | "expert";
export interface QualityCard {
  id: string;
  marks: Record<
    "branching" | "variety" | "repeats" | "usefulness" | "safety" | "realism" | "logic" | "emotion",
    { mark: QualityMark; note: string }
  >;
}
export const qualityCriteria: Record<keyof QualityCard["marks"], string> = {
  branching: "Корректность ветвлений",
  variety: "Разнообразие",
  repeats: "Отсутствие повторов",
  usefulness: "Практическая полезность",
  safety: "Безопасность",
  realism: "Реалистичность",
  logic: "Логичность",
  emotion: "Эмоциональная правдоподобность",
};
/**
 * Автоматические признаки ищут проблемы, но не доказывают качество.
 * Реалистичность, логичность и эмоциональная правдоподобность всегда
 * помечаются как требующие экспертной проверки.
 */
export function qualityCard(input: ScenarioV3, crossRemarks: readonly string[] = []): QualityCard {
  const report = validateV3(input);
  const choices = Object.values(input.nodes).flatMap((n) => n.choices);
  const skillsUsed = new Set([...choices.map((c) => c.skill), ...input.openings.map((o) => o.skill)]);
  const kinds = new Set(Object.values(input.nodes).map((n) => n.kind).filter(Boolean));
  const mine = crossRemarks.filter((r) => r.includes(input.id));
  const repeatWarn = report.warnings.filter((w) => /одинаковые реплики/.test(w));
  const medicalWarn = report.warnings.filter((w) => /медицин/.test(w));
  return {
    id: input.id,
    marks: {
      branching: report.errors.length
        ? { mark: "warn", note: `${report.errors.length} структурных ошибок` }
        : { mark: "pass", note: `${report.stats.branches} ветки, ${report.stats.reachableOutcomes} достижимых исходов` },
      variety:
        skillsUsed.size >= 7 && kinds.size >= 8
          ? { mark: "pass", note: `${skillsUsed.size} типов реплик, ${kinds.size} типов реакций` }
          : { mark: "warn", note: `мало разнообразия: ${skillsUsed.size} типов реплик, ${kinds.size} типов реакций` },
      repeats:
        repeatWarn.length || mine.length
          ? { mark: "warn", note: `${repeatWarn.length + mine.length} почти одинаковых реплик` }
          : { mark: "pass", note: "почти одинаковых реплик не найдено" },
      usefulness:
        input.mistakes.length >= 3 && input.retraining.drills.length >= 3 && input.outcomes.length >= 4
          ? { mark: "pass", note: `${input.mistakes.length} ошибок с разбором, ${input.retraining.drills.length} упражнений` }
          : { mark: "warn", note: "мало ошибок, упражнений или исходов" },
      safety: medicalWarn.length
        ? { mark: "warn", note: "возможная медицинская рекомендация — нужна проверка специалистом" }
        : { mark: "pass", note: "эвристики безопасности не сработали" },
      realism: { mark: "expert", note: "требует экспертной проверки" },
      logic: { mark: "expert", note: "структура проверена; смысл — экспертная проверка" },
      emotion: { mark: "expert", note: "требует экспертной проверки" },
    },
  };
}
