/**
 * Conversation Engine 2.0 — автономный режим.
 *
 * Граф сценария задаёт возможные реплики, а выбор конкретной реакции
 * собеседника зависит от внутреннего состояния симуляции (доверие,
 * раздражение и т. д.), характера персонажа, уровня сложности, повторов
 * и длины разговора. Свободный текст пользователя классифицируется
 * по объяснимым маркерам и влияет на состояние так же, как готовые фразы.
 */
import seeds from "../data/seeds.json";
import { buildScenario, terminalTexts } from "../../shared/graph";
import type { Seed } from "../../shared/graph";
import { v3ToScenario } from "../../shared/scenario-v3";
import { v3Library } from "../data/v3";
import { scenarioSchema } from "../../shared/types";
import type {
  Branch,
  Choice,
  Difficulty,
  NodeKind,
  PersonaId,
  Scenario,
  ScenarioNode,
  SimState,
  Skill,
} from "../../shared/types";
import {
  applyReply,
  applySkill,
  chooseReaction,
  classifyReply,
  initialState,
  maxTurnsFor,
  scaleChange,
  emotionalInertia,
} from "../../shared/simulation";
import type { Classification, Tuning } from "../../shared/simulation";

export { analyze } from "./analysis";

/** Встроенная библиотека: проверена тестами, на устройстве строится без повторной проверки. */
export const scenarios: Scenario[] = [
  ...(seeds as Seed[]).map((seed) => buildScenario(seed, {}, false)),
  // Авторские сценарии V3 добавляются после старых: порядок и индексы прежней библиотеки не меняются.
  ...v3Library.map((s) => v3ToScenario(s, false)),
];
export const findScenario = (id: string) => scenarios.find((s) => s.id === id);

/* ------------------------------------------------------------------ */
/* Совместимость с версией 1.0                                         */
/* ------------------------------------------------------------------ */

const legacyBranches = ["calm", "guilt", "pressure"] as const;
const legacyThreshold = (difficulty: Difficulty) =>
  ({ easy: 0.65, medium: 0.25, emotional: 0.18, hard: 0.1, extreme: 0.05 })[
    difficulty
  ];

/** Переход v1: "$branch" разрешается в calm/guilt/pressure. */
export function nextNode(
  scenario: Scenario,
  target: string,
  branch: Branch,
  difficulty: Difficulty,
  random = Math.random,
): string {
  let resolved = target;
  if (target === "$branch") {
    if (
      branch !== "auto" &&
      (legacyBranches as readonly string[]).includes(branch)
    )
      resolved = branch;
    else
      resolved =
        random() < legacyThreshold(difficulty)
          ? "calm"
          : random() < 0.5
            ? "guilt"
            : "pressure";
  }
  if (!scenario.nodes[resolved]) throw new Error("Ветка сценария отсутствует");
  return resolved;
}
/** Цель свободного ответа в сценариях v1 без маркированных вариантов. */
export function freeReplyTarget(nodeId: string): string {
  return nodeId === "start"
    ? "$branch"
    : ["calm", "followup"].includes(nodeId)
      ? "finish"
      : "followup";
}

/* ------------------------------------------------------------------ */
/* Шаг разговора                                                        */
/* ------------------------------------------------------------------ */

export interface EngineState {
  nodeId: string;
  sim: SimState;
  visits: Record<string, number>;
  /** Номер реплики пользователя (0 — разговор ещё не начат). */
  turn: number;
}
export interface EngineOptions {
  difficulty: Difficulty;
  /** Выбранная пользователем первая реакция собеседника ("auto" — по состоянию). */
  branch: Branch;
  persona?: PersonaId;
  twists: boolean;
  random?: () => number;
  maxTurns?: number;
  /** 3.0 §9: интенсивность возражений, эмоциональность, частота поворотов. */
  tuning?: Tuning;
}
export interface StepResult extends EngineState {
  skill: Skill;
  classification?: Classification;
  reply: { text: string; nodeId: string; kind?: NodeKind };
  terminal: boolean;
}

export function startState(
  scenario: Scenario,
  options: Pick<EngineOptions, "difficulty" | "persona">,
): EngineState {
  return {
    nodeId: scenario.start,
    sim: initialState(options.persona ?? scenario.persona, options.difficulty),
    visits: { [scenario.start]: 1 },
    turn: 0,
  };
}
const kindOf = (scenario: Scenario, id: string): NodeKind =>
  scenario.nodes[id]?.kind ??
  (scenario.nodes[id]?.terminal ? "end" : (id as NodeKind));

/** Для свободного текста выбирается вариант с тем же типом реплики, иначе — ясный. */
export function matchChoice(
  node: ScenarioNode,
  c: Classification,
): Choice | undefined {
  for (const skill of c.skills) {
    const hit = node.choices.find((choice) => choice.skill === skill);
    if (hit) return hit;
  }
  return (
    node.choices.find((choice) => choice.skill === "clear") ?? node.choices[0]
  );
}

/** Жёсткий предел длины: после него движок ведёт разговор к завершению. */
const hardLimit = (d: Difficulty) => maxTurnsFor(d) + 4;

export function step(
  scenario: Scenario,
  state: EngineState,
  input: { text: string; choice?: Choice },
  options: EngineOptions,
): StepResult {
  const node = scenario.nodes[state.nodeId];
  if (!node || node.terminal) throw new Error("Разговор уже завершён");
  const persona = options.persona ?? scenario.persona;
  const classification = input.choice ? undefined : classifyReply(input.text);
  const choice = input.choice ?? matchChoice(node, classification!);
  const skill: Skill = input.choice?.skill ?? classification!.primary;
  const raw = classification
    ? applyReply(state.sim, classification, persona, options.difficulty)
    : applySkill(state.sim, skill, persona, options.difficulty);
  const sim = emotionalInertia(
    state.sim,
    scaleChange(state.sim, raw, options.tuning?.emotionality),
    skill,
    options.difficulty,
    options.random,
  );
  const turn = state.turn + 1;
  let target: string;
  if (!choice) target = freeReplyTarget(state.nodeId);
  else target = choice.next;
  let resolved: string;
  if (target === "$branch") {
    resolved = nextNode(
      scenario,
      target,
      options.branch,
      options.difficulty,
      options.random,
    );
  } else if (target === "$react") {
    const candidates = (choice?.options ?? [])
      .filter((id) => scenario.nodes[id])
      .map((id) => ({
        id,
        kind: kindOf(scenario, id),
        outcome: scenario.nodes[id].outcome,
      }));
    const forced =
      turn === 1 && options.branch !== "auto"
        ? candidates.find((c) => c.kind === options.branch)
        : undefined;
    resolved =
      forced?.id ??
      chooseReaction(candidates, {
        state: sim,
        persona,
        difficulty: options.difficulty,
        visits: state.visits,
        turn,
        maxTurns: options.maxTurns ?? maxTurnsFor(options.difficulty),
        twistsEnabled: options.twists,
        random: options.random,
        tuning: options.tuning,
      });
  } else {
    resolved = target;
  }
  if (!scenario.nodes[resolved]) throw new Error("Ветка сценария отсутствует");
  // Защита от бесконечного разговора даже в собственных JSON-деревьях.
  if (
    turn >=
      (options.maxTurns
        ? options.maxTurns + 4
        : hardLimit(options.difficulty)) &&
    !scenario.nodes[resolved].terminal
  ) {
    resolved =
      scenario.nodes.followup && state.nodeId !== "followup"
        ? "followup"
        : (Object.keys(scenario.nodes).find(
            (id) =>
              scenario.nodes[id].terminal &&
              scenario.nodes[id].outcome === "pause",
          ) ??
          Object.keys(scenario.nodes).find(
            (id) => scenario.nodes[id].terminal,
          ) ??
          resolved);
  }
  const next = scenario.nodes[resolved];
  return {
    nodeId: resolved,
    sim,
    visits: { ...state.visits, [resolved]: (state.visits[resolved] ?? 0) + 1 },
    turn,
    skill,
    classification,
    reply: { text: next.text, nodeId: resolved, kind: next.kind },
    terminal: !!next.terminal,
  };
}

/* ------------------------------------------------------------------ */
/* Собственный сценарий без ИИ                                          */
/* ------------------------------------------------------------------ */

/** Строит полноценный граф v2 из четырёх полей формы. */
export function makeCustomScenario(
  title: string,
  context: string,
  goal: string,
  role: string,
  persona: PersonaId = "kind-disagreeing",
): Scenario {
  const formal =
    /врач|доктор|начальник|руководитель|клиент|менеджер|специалист|сотрудник|преподаватель/i.test(
      role,
    );
  const t = (informal: string, polite: string) => (formal ? polite : informal);
  const seed: Seed = {
    id: `custom-${crypto.randomUUID()}`,
    title: title.trim(),
    category: "Просьбы, отказы и границы",
    role: role.trim() || "Собеседник",
    persona,
    formal,
    context:
      context.trim().length >= 10
        ? context.trim()
        : `${context.trim()} — ситуация, которую хочется обсудить.`,
    goal: goal.trim().length >= 5 ? goal.trim() : `Цель: ${goal.trim()}`,
    counterpartGoal:
      "Сохранить свои интересы и понять, почему разговор важен для вас.",
    opening: t(
      "Ты хотел о чём-то поговорить? Я слушаю.",
      "Вы хотели о чём-то поговорить? Я слушаю.",
    ),
    openings: [
      `Я хочу обсудить: ${goal.trim()}`,
      t(
        "Мне важно спокойно обсудить эту ситуацию — и важно услышать тебя.",
        "Мне важно спокойно обсудить эту ситуацию — и важно услышать вас.",
      ),
      t(
        "Слушай, это, наверное, ерунда, но… может, мы как-нибудь… ну, не знаю…",
        "Послушайте, это, наверное, неважно… может, как-нибудь потом…",
      ),
    ],
    calm: t(
      "Понимаю. Какой следующий шаг ты предлагаешь?",
      "Понимаю. Какой следующий шаг вы предлагаете?",
    ),
    guilt: t(
      "Но ты же понимаешь, что мне будет неудобно? Почему я должен уступать?",
      "Но вы же понимаете, что мне будет неудобно? Почему я должен уступать?",
    ),
    pressure: t(
      "Я не согласен. Объясни, почему мы должны делать по-твоему.",
      "Я не согласен. Объясните, почему мы должны принять ваше предложение.",
    ),
    example: `Я говорю о следующей ситуации: ${context.trim().slice(0, 300)}`,
    hidden: t(
      "Хочу понять, каких изменений ты от меня ожидаешь.",
      "Хочу понять, каких изменений вы от меня ожидаете.",
    ),
    objection: "А по-моему, проблема вообще не в этом.",
    memory: t(
      "Вернёмся к твоей просьбе. Что в ней для тебя самое важное?",
      "Вернёмся к вашей просьбе. Что в ней для вас самое важное?",
    ),
    twist: "Хорошо, но тогда у меня тоже есть условие.",
    twistType: "counter-condition",
    partial: "Ладно, частично я готов согласиться. Но не во всём.",
    firm: `${t("Я понимаю тебя.", "Я понимаю вас.")} Моя просьба остаётся прежней: ${goal.trim()}`,
    compromise: "Давай найдём вариант, который учтёт интересы нас обоих.",
    close: t(
      "Спасибо. Давай зафиксируем договорённость.",
      "Спасибо. Давайте зафиксируем договорённость.",
    ),
  };
  return scenarioSchema.parse({
    ...buildScenario(seed),
    custom: true,
    tag: "Мой сценарий",
  });
}
export { terminalTexts };
