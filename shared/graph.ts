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
import type {
  Category,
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

interface Pool {
  harsh: string[];
  concede: string;
  escalate: string[];
  withdraw: string[];
  taken: string;
  clarify: string[];
  boundary: string;
}
const pools: Record<Category, Pool> = {
  "Романтические отношения": {
    harsh: [
      "Ты вечно думаешь только о себе, и меня это достало.",
      "С тобой вообще бесполезно о чём-то говорить.",
    ],
    concede: "Ладно, забудь. Наверное, я сама себе это придумала… или сам. Неважно.",
    escalate: [
      "Знаешь что? Я тоже могу припомнить много всего. Хочешь так разговаривать?",
      "Отлично, значит, я во всём виноват. Удобно.",
    ],
    withdraw: ["…Я не знаю, что на это сказать.", "Давай не сейчас. Я устал(а)."],
    taken: "Вот и хорошо. Значит, всё остаётся как было.",
    clarify: [
      "Подожди. Приведи конкретный пример — когда это было?",
      "Я не понимаю, о чём именно ты. Что конкретно тебя задело?",
    ],
    boundary: "Мне важно, чтобы это не повторялось. Если повторится, я буду прекращать такой разговор.",
  },
  "Просьбы, отказы и границы": {
    harsh: [
      "Ты постоянно пользуешься людьми. Мне надоело.",
      "Отстань уже со своими просьбами.",
    ],
    concede: "Ну ладно, раз тебе так нужно… сделаю.",
    escalate: [
      "Ну и пожалуйста. Я запомню, как ты ко мне относишься.",
      "Вот, значит, какой ты человек на самом деле.",
    ],
    withdraw: ["Понятно. Ну ладно.", "…Ясно. Не буду больше ничего просить."],
    taken: "Отлично, я знал(а), что на тебя можно рассчитывать!",
    clarify: [
      "А почему нет? Объясни нормально, в чём проблема.",
      "Что именно тебе мешает? Скажи конкретно.",
    ],
    boundary: "Мой ответ не изменится. Если разговор продолжится в таком тоне, я его закончу.",
  },
  "Врачи и медицина": {
    harsh: [
      "Вы меня вообще не слушаете. Зачем я сюда пришёл?",
      "Вам, видимо, всё равно, что со мной происходит.",
    ],
    concede: "Ладно, не буду отнимать у вас время. Как скажете.",
    escalate: [
      "Если вы мне не доверяете, давайте так и скажем. У меня очередь пациентов.",
      "Я не могу работать в таком тоне. Давайте вернёмся к фактам.",
    ],
    withdraw: [
      "Хорошо. Что-то ещё? У нас осталось несколько минут.",
      "Понятно. Тогда давайте на этом остановимся.",
    ],
    taken: "Хорошо, тогда продолжаем по прежнему плану. Следующий пациент.",
    clarify: [
      "Опишите точнее: когда это началось, как часто и что вы при этом чувствуете?",
      "Мне нужна конкретика. Можете привести пример, когда это проявилось?",
    ],
    boundary: "Мне важно получить понятный ответ. Я прошу записать мой вопрос в карту.",
  },
  "Работа и карьера": {
    harsh: [
      "Это просто несправедливо, и вы это прекрасно знаете.",
      "Похоже, мои результаты здесь вообще никого не интересуют.",
    ],
    concede: "Хорошо, понял. Забудем, что я поднимал этот вопрос.",
    escalate: [
      "Если вас что-то не устраивает, никто никого не держит.",
      "Я не собираюсь выслушивать претензии в таком тоне.",
    ],
    withdraw: [
      "Давайте обсудим это в другой раз. Сейчас не время.",
      "Хм. Я подумаю.",
    ],
    taken: "Отлично, что мы друг друга поняли. Тогда работаем как раньше.",
    clarify: [
      "Конкретнее, пожалуйста. Какие факты и цифры за этим стоят?",
      "Приведите пример. Что именно вы имеете в виду?",
    ],
    boundary: "Я готов обсуждать задачи, но это решение для меня принципиально.",
  },
  "Семья и родственники": {
    harsh: [
      "Вы никогда меня не понимали и не поймёте.",
      "Мне надоело, что в этой семье всё решают за меня.",
    ],
    concede: "Ладно, как скажете. Не хочу ссориться.",
    escalate: [
      "Вот как ты с родными разговариваешь? Не так мы тебя воспитывали.",
      "Ну конечно, мы же всегда во всём виноваты.",
    ],
    withdraw: ["Делай как знаешь.", "…Хорошо. Больше ничего не скажу."],
    taken: "Вот и правильно. Семья — это главное.",
    clarify: [
      "А что именно тебя не устраивает? Скажи прямо.",
      "Когда это было? Я что-то не помню такого.",
    ],
    boundary: "Я люблю вас, и при этом это решение остаётся за мной.",
  },
  "Бизнес и фриланс": {
    harsh: [
      "С такими клиентами работать просто невозможно.",
      "Вы хотите всё и бесплатно — так не бывает.",
    ],
    concede: "Хорошо, сделаю в рамках текущей оплаты. Не будем спорить.",
    escalate: [
      "Если так, то, может, нам вообще не стоит работать вместе?",
      "Мне говорили, что с вами будут проблемы. Похоже, так и есть.",
    ],
    withdraw: ["Мне нужно посоветоваться. Я вернусь позже.", "Ладно. Я подумаю."],
    taken: "Отлично, договорились. Тогда жду всё к пятнице.",
    clarify: [
      "Обоснуйте, пожалуйста. Из чего складывается эта сумма или срок?",
      "Приведите конкретику: что именно изменилось?",
    ],
    boundary: "Работа за пределами согласованного объёма оплачивается отдельно. Это моё условие.",
  },
  "Бытовые ситуации": {
    harsh: [
      "Вы вообще понимаете, с кем разговариваете?",
      "Это безобразие, я буду жаловаться куда только можно.",
    ],
    concede: "Ладно, оставим как есть. Не хочу тратить время.",
    escalate: [
      "Не повышайте на меня голос. Я тоже человек.",
      "Если вам не нравится, можете идти в другое место.",
    ],
    withdraw: ["Я не уполномочен это решать.", "Подождите… Я не знаю, что вам ответить."],
    taken: "Вот и хорошо. Всего доброго.",
    clarify: [
      "Что конкретно не так? Покажите или опишите точно.",
      "Когда это произошло? Есть подтверждение?",
    ],
    boundary: "Я прошу зафиксировать моё обращение письменно и сообщить срок ответа.",
  },
};
const formalByCategory: Record<Category, boolean> = {
  "Романтические отношения": false,
  "Просьбы, отказы и границы": false,
  "Врачи и медицина": true,
  "Работа и карьера": true,
  "Семья и родственники": false,
  "Бизнес и фриланс": true,
  "Бытовые ситуации": true,
};
const skillsByCategory: Record<Category, Skill[]> = {
  "Романтические отношения": ["empathy", "clear", "boundary", "question"],
  "Просьбы, отказы и границы": ["boundary", "clear", "pause"],
  "Врачи и медицина": ["question", "clear", "summary"],
  "Работа и карьера": ["clear", "compromise", "summary"],
  "Семья и родственники": ["boundary", "empathy", "clear"],
  "Бизнес и фриланс": ["clear", "boundary", "compromise"],
  "Бытовые ситуации": ["clear", "summary", "boundary"],
};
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
];

/** Превращает семя в полный граф из 20 узлов и проверяет его схемой. */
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
        firm(["followup", "memory", "partial", "escalate"]),
        c(
          t(
            "Я понимаю, что тебе неприятно это слышать. При этом моё решение остаётся прежним.",
            "Я понимаю, что вам неприятно это слышать. При этом моя позиция остаётся прежней.",
          ),
          "empathy",
          ["followup", "hidden", "partial"],
        ),
        c(pool.concede, "concede", "concede"),
        pause,
      ],
    },
    pressure: {
      kind: "pressure",
      text: seed.pressure,
      choices: [
        c(boundaryText, "boundary", ["followup", "escalate", "withdraw", "twist"]),
        firm(["objection", "followup", "twist"]),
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
        c("Ну, это сложно объяснить, просто так получается, понимаешь, я не знаю…", "explain", "explain"),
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
          ["partial", "followup"],
        ),
        c(seed.compromise, "compromise", ["finish", "partial"]),
        firm("followup"),
      ],
    },
    objection: {
      kind: "objection",
      text: seed.objection,
      choices: [
        firm(["twist", "followup", "partial", "escalate"]),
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
          ["followup", "hidden", "partial"],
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
        firm(["followup", "no-deal"]),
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
          ["objection", "withdraw", "followup", "hidden"],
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
          ["hidden", "followup"],
        ),
        pause,
        firm(["followup", "no-deal"]),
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
        firm(["finish", "no-deal", "objection"]),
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
