/**
 * Построитель графа разговора версии 2.
 *
 * Один и тот же код превращает в проверенный граф:
 *  - авторские «семена» встроенной библиотеки (scripts/seeds/*),
 *  - ответ ИИ-генератора сценариев,
 *  - формы режимов «Партнёр», «Врач», «Начальник» и конструктора.
 * Поэтому ИИ не может создать тупиковую ветку: он заполняет реплики,
 * а структуру переходов задаёт этот файл.
 */
import { z } from "zod";
import { categories, personaIds, scenarioSchema, twistTypes } from "./types.js";
import { formalByCategory, pools, skillsByCategory } from "./pools.js";
import type {
  Choice,
  PersonaId,
  Scenario,
  Skill,
  TwistType,
} from "./types.js";

const line = z.string().trim().min(2).max(400);
export const seedSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,80}$/),
    title: z.string().trim().min(3).max(100),
    category: z.enum(categories),
    role: z.string().trim().min(2).max(120),
    persona: z.enum(personaIds),
    context: z.string().trim().min(10).max(1500),
    goal: z.string().trim().min(5).max(400),
    counterpartGoal: z.string().trim().min(3).max(400),
    /** Первая реплика собеседника. */
    opening: line,
    /** Ясная, эмпатичная и «слабая» (с оправданиями) формулировки пользователя. */
    openings: z.tuple([line, line, line]),
    calm: line,
    guilt: line,
    pressure: line,
    /** Конкретный пример, который пользователь может привести. */
    example: line,
    /** Собеседник раскрывает скрытый интерес или страх. */
    hidden: line,
    /** Новый аргумент собеседника. */
    objection: line,
    /** Собеседник вспоминает прошлый эпизод (память сценария). */
    memory: line,
    twist: line,
    twistType: z.enum(twistTypes),
    /** Частичное согласие или встречное предложение собеседника. */
    partial: line,
    /** Твёрдое повторение позиции пользователем. */
    firm: line,
    compromise: line,
    close: line,
    boundary: line.optional(),
    formal: z.boolean().optional(),
    tag: z.string().max(60).optional(),
    safety: z.enum(["standard", "medical"]).optional(),
  })
  .strict();
export type Seed = z.infer<typeof seedSchema>;

/* ------------------------------------------------------------------ */
/* Общие реплики по категориям                                         */
/* ------------------------------------------------------------------ */

const hash = (s: string) =>
  [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const pick = <T,>(list: T[], key: string) => list[hash(key) % list.length];

export const terminalTexts = {
  finish:
    "Собеседник принимает договорённость. Разговор завершён: позиция прозвучала, следующий шаг понятен.",
  "partial-end":
    "Вы договорились частично. Это нормальный исход: часть вопроса решена, остальное можно обсудить позже.",
  "no-deal":
    "Разговор завершён без соглашения. Вы сохранили свою позицию и не стали продолжать спор — это тоже допустимый результат.",
  pause:
    "Вы выбрали паузу. Это допустимый способ остановить давление и вернуться к разговору позже.",
  conceded:
    "Вы уступили под давлением. Можно вернуться к ключевому моменту и попробовать другую формулировку — или осознанно оставить этот выбор.",
} as const;

const START_OPTIONS = [
  "calm",
  "guilt",
  "pressure",
  "clarify",
  "objection",
  "memory",
  "withdraw",
  "escalate",
  "partial",
  "deflect",
];

/** Превращает семя в полный граф из 24 узлов и проверяет его схемой. */
export function buildScenario(
  input: Seed,
  extra: Partial<Scenario> = {},
  /** На телефоне встроенная библиотека уже проверена тестами — повторная проверка не нужна. */
  validate = true,
): Scenario {
  const seed = validate ? seedSchema.parse(input) : input;
  const pool = pools[seed.category];
  const formal = seed.formal ?? formalByCategory[seed.category];
  const t = (informal: string, polite: string) => (formal ? polite : informal);
  const c = (
    text: string,
    skill: Skill,
    next: string | string[],
  ): Choice =>
    Array.isArray(next)
      ? { text, skill, next: "$react", options: next }
      : { text, skill, next };
  const pause = c(
    t(
      "Мне нужна пауза. Давай вернёмся к этому разговору позже, когда оба будем спокойнее.",
      "Мне нужна пауза. Давайте вернёмся к этому разговору позже.",
    ),
    "pause",
    "pause",
  );
  const askHidden = c(
    t("Что для тебя в этой ситуации самое важное?", "Что для вас в этой ситуации самое важное?"),
    "question",
    "hidden",
  );
  const firm = (next: string | string[]) => c(seed.firm, "clear", next);
  const boundaryText = seed.boundary ?? pool.boundary;
  const harsh = pick(pool.harsh, seed.id);
  const backToTopic = c(
    t("Давай вернёмся к тому, о чём я говорю. Для меня это важно.", "Давайте вернёмся к моему вопросу. Для меня это важно."),
    "clear",
    ["objection", "followup", "partial", "withdraw"],
  );
  const nodes: Scenario["nodes"] = {
    start: {
      kind: "opening",
      text: seed.opening,
      choices: [
        c(seed.openings[0], "clear", START_OPTIONS),
        c(seed.openings[1], "empathy", START_OPTIONS),
        c(seed.openings[2], "explain", START_OPTIONS),
        c(harsh, "harsh", START_OPTIONS),
      ],
    },
    calm: {
      kind: "calm",
      text: seed.calm,
      choices: [
        c(seed.close, "summary", ["finish", "partial"]),
        askHidden,
        c("Я ещё долго объясню, почему мне пришлось это сказать…", "explain", "explain"),
      ],
    },
    guilt: {
      kind: "guilt",
      text: seed.guilt,
      choices: [
        firm(["followup", "memory", "partial", "escalate", "doubt"]),
        c(
          t(
            "Я понимаю, что тебе неприятно это слышать. При этом моё решение остаётся прежним.",
            "Я понимаю, что вам неприятно это слышать. При этом моя позиция остаётся прежней.",
          ),
          "empathy",
          ["followup", "hidden", "partial", "warm"],
        ),
        c(pool.concede, "concede", "concede"),
        pause,
      ],
    },
    pressure: {
      kind: "pressure",
      text: seed.pressure,
      choices: [
        c(boundaryText, "boundary", ["followup", "escalate", "withdraw", "twist", "ultimatum"]),
        firm(["objection", "followup", "twist", "doubt", "deflect"]),
        c(pick(pool.harsh, `${seed.id}-p`), "harsh", "escalate"),
        pause,
      ],
    },
    clarify: {
      kind: "clarify",
      text: pick(pool.clarify, seed.id),
      choices: [
        c(seed.example, "clear", ["objection", "partial", "hidden", "followup"]),
        c(
          t("А как ты сам это видишь?", "А как вы сами это видите?"),
          "question",
          "hidden",
        ),
        c(
          t(
            "Ну, это сложно объяснить, просто так получается, понимаешь, я не знаю…",
            "Ну, это сложно объяснить, просто так получается, я не знаю…",
          ),
          "explain",
          "explain",
        ),
      ],
    },
    hidden: {
      kind: "hidden",
      text: seed.hidden,
      choices: [
        c(
          t(
            "Спасибо, что говоришь об этом прямо. Это многое объясняет.",
            "Спасибо, что сказали об этом прямо. Это многое объясняет.",
          ),
          "empathy",
          ["partial", "followup", "warm"],
        ),
        c(seed.compromise, "compromise", ["finish", "partial"]),
        firm("followup"),
      ],
    },
    objection: {
      kind: "objection",
      text: seed.objection,
      choices: [
        firm(["twist", "followup", "partial", "escalate", "ultimatum", "deflect"]),
        askHidden,
        c(pool.concede, "concede", "concede"),
        c(harsh, "harsh", "escalate"),
      ],
    },
    memory: {
      kind: "memory",
      text: seed.memory,
      choices: [
        c(
          t(
            "Да, это было, и я это признаю. Но сейчас я говорю о другом.",
            "Да, это было, я это признаю. Но сейчас речь о другом.",
          ),
          "clear",
          ["followup", "partial", "objection"],
        ),
        c(
          "Это справедливое замечание, и мне жаль, что так вышло. И всё же сейчас я прошу о другом.",
          "apology",
          ["followup", "hidden", "partial", "warm"],
        ),
        c("Не надо переводить стрелки.", "harsh", "escalate"),
      ],
    },
    twist: {
      kind: "twist",
      text: seed.twist,
      choices: [
        c(
          t("Давай уточним: что именно ты предлагаешь?", "Давайте уточним: что именно вы предлагаете?"),
          "question",
          ["partial", "objection"],
        ),
        firm(["followup", "no-deal", "ultimatum"]),
        c(seed.compromise, "compromise", ["partial", "finish"]),
        pause,
      ],
    },
    escalate: {
      kind: "escalate",
      text: pick(pool.escalate, seed.id),
      choices: [
        c(
          t(
            "Я вижу, что разговор стал напряжённым. Давай сбавим тон — я хочу договориться, а не победить.",
            "Я вижу, что разговор стал напряжённым. Давайте сбавим тон — я хочу договориться, а не спорить.",
          ),
          "empathy",
          ["objection", "withdraw", "followup", "hidden", "warm"],
        ),
        pause,
        c(pick(pool.harsh, `${seed.id}-e`), "harsh", "no-deal"),
      ],
    },
    withdraw: {
      kind: "withdraw",
      text: pick(pool.withdraw, seed.id),
      choices: [
        c(
          t(
            "Я не тороплю. Мне правда важно понять, что ты об этом думаешь.",
            "Я не тороплю. Мне правда важно понять вашу позицию.",
          ),
          "question",
          ["hidden", "followup", "warm"],
        ),
        pause,
        firm(["followup", "no-deal", "deflect"]),
      ],
    },
    concede: {
      kind: "concede",
      text: pool.taken,
      choices: [
        c(
          `Подожди, это прозвучало как согласие, но это не так. ${seed.firm}`,
          "boundary",
          ["followup", "escalate", "objection"],
        ),
        c("Ладно, пусть будет так.", "concede", "conceded"),
      ],
    },
    explain: {
      kind: "explain",
      text: t(
        "Мне всё ещё неясно: какая именно у тебя позиция?",
        "Мне всё ещё неясно: какая именно у вас позиция?",
      ),
      choices: [firm("followup"), c(boundaryText, "boundary", "followup"), pause],
    },
    partial: {
      kind: "partial",
      text: seed.partial,
      choices: [
        c(
          t(
            "Хорошо, давай зафиксируем эту часть и вернёмся к остальному позже.",
            "Хорошо, давайте зафиксируем эту часть и вернёмся к остальному позже.",
          ),
          "summary",
          "partial-end",
        ),
        firm(["finish", "no-deal", "objection", "doubt"]),
        askHidden,
      ],
    },
    followup: {
      kind: "followup",
      text: t(
        "Я слышу твою позицию. Как предлагаешь закончить этот разговор?",
        "Я слышу вашу позицию. Как вы предлагаете закончить этот разговор?",
      ),
      choices: [
        c(seed.close, "summary", ["finish", "partial-end"]),
        c(seed.compromise, "compromise", "partial-end"),
        c(boundaryText, "boundary", "no-deal"),
        pause,
      ],
    },
    deflect: {
      kind: "deflect",
      text: pick(pool.deflect, seed.id),
      choices: [
        backToTopic,
        c(
          t("Похоже, тебе неудобно об этом говорить. Что смущает?", "Похоже, вам неудобно об этом говорить. Что смущает?"),
          "question",
          ["hidden", "withdraw"],
        ),
        c(t("Ладно, давай о другом…", "Хорошо, давайте о другом…"), "concede", "concede"),
      ],
    },
    ultimatum: {
      kind: "ultimatum",
      text: pick(pool.ultimatum, seed.id),
      choices: [
        c(
          t(
            "Я не принимаю решения под ультиматумом. Давай обсудим спокойно — или вернёмся к этому позже.",
            "Я не готов принимать решение под ультиматумом. Давайте обсудим спокойно или вернёмся к этому позже.",
          ),
          "boundary",
          ["warm", "no-deal", "partial", "followup"],
        ),
        c(
          t("Что стоит за этим «либо — либо»? Что для тебя здесь главное?", "Что стоит за этим условием? Что для вас здесь главное?"),
          "question",
          ["hidden", "warm", "objection"],
        ),
        c(pool.concede, "concede", "concede"),
        pause,
      ],
    },
    warm: {
      kind: "warm",
      text: pick(pool.warm, seed.id),
      choices: [
        c(
          t("Спасибо, что сказал(а) это. Давай тогда спокойно договоримся.", "Спасибо. Давайте тогда спокойно договоримся."),
          "empathy",
          ["partial", "finish", "followup"],
        ),
        c(seed.compromise, "compromise", ["finish", "partial-end"]),
        c(t("Поздно спохватился(ась).", "Поздно вы это поняли."), "harsh", "escalate"),
      ],
    },
    doubt: {
      kind: "doubt",
      text: pick(pool.doubt, seed.id),
      choices: [
        c(t("Да, я уверен(а). Я это обдумал(а).", "Да, я уверен(а). Я это обдумал(а)."), "clear", ["followup", "partial", "ultimatum"]),
        c(seed.close, "summary", ["finish", "partial-end"]),
        c(t("Ну… вообще-то не совсем… может, я и правда тороплюсь…", "Ну… вообще-то не совсем… может, я правда тороплюсь…"), "explain", "concede"),
      ],
    },
    finish: { kind: "end", outcome: "agreement", text: terminalTexts.finish, choices: [], terminal: true },
    "partial-end": { kind: "end", outcome: "partial", text: terminalTexts["partial-end"], choices: [], terminal: true },
    "no-deal": { kind: "end", outcome: "no-deal", text: terminalTexts["no-deal"], choices: [], terminal: true },
    pause: { kind: "end", outcome: "pause", text: terminalTexts.pause, choices: [], terminal: true },
    conceded: { kind: "end", outcome: "conceded", text: terminalTexts.conceded, choices: [], terminal: true },
  };
  const scenario: Scenario = {
    id: seed.id,
    title: seed.title,
    category: seed.category,
    role: seed.role,
    context: seed.context,
    goal: seed.goal,
    duration: "5–10 минут",
    tag: seed.tag ?? skillTag(skillsByCategory[seed.category][0]),
    start: "start",
    nodes,
    version: 2,
    persona: seed.persona,
    counterpartGoal: seed.counterpartGoal,
    hiddenInterests: [seed.hidden],
    objections: [seed.guilt, seed.pressure, seed.objection],
    memory: [seed.memory],
    twists: [seed.twist],
    safety: seed.safety ?? (seed.category === "Врачи и медицина" ? "medical" : "standard"),
    skillsFocus: skillsByCategory[seed.category],
    ...extra,
  };
  return validate ? scenarioSchema.parse(scenario) : scenario;
}

export const skillLabels: Record<Skill, string> = {
  clear: "Ясная позиция",
  explain: "Длинное оправдание",
  pause: "Пауза",
  empathy: "Признание чувств",
  question: "Уточняющий вопрос",
  boundary: "Граница",
  compromise: "Компромисс",
  summary: "Фиксация итога",
  apology: "Признание ошибки",
  concede: "Уступка",
  harsh: "Резкость",
};
export const skillHints: Record<Skill, string> = {
  clear: "Коротко называет позицию без лишних оправданий.",
  explain: "Многословное объяснение может размыть позицию — проверьте, как отреагирует собеседник.",
  pause: "Остановка разговора — допустимый ход, если давление растёт.",
  empathy: "Показывает, что вы услышали собеседника, не отказываясь от своей позиции.",
  question: "Помогает понять интересы собеседника и снизить напряжение.",
  boundary: "Называет предел и последствия. Может усилить напряжение, но защищает вас.",
  compromise: "Предлагает вариант, который учитывает обе стороны.",
  summary: "Фиксирует договорённость и следующий шаг.",
  apology: "Признаёт свою часть ответственности — без самобичевания.",
  concede: "Уступка под давлением. Иногда это осознанный выбор, иногда — потеря позиции.",
  harsh: "Резкая формулировка. Посмотрите, как она меняет ход разговора.",
};
const skillTag = (s: Skill) => skillLabels[s];

export type { PersonaId, TwistType };
