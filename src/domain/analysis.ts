/**
 * Локальный разбор репетиции.
 *
 * Принцип: сначала НАБЛЮДАЕМЫЕ ФАКТЫ (что было сказано, какие маркеры найдены,
 * как изменилась реакция виртуального собеседника), затем отдельно —
 * ВЕРОЯТНЫЕ ИНТЕРПРЕТАЦИИ с оговоркой. Разбор не оценивает личность и не
 * утверждает, что знает намерения реального человека.
 */
import { skillLabels } from "../../shared/graph";
import { classifyReply, describeChange } from "../../shared/simulation";
import type { Message, Outcome, Scenario, Skill } from "../../shared/types";

export interface Metric {
  label: string;
  status: "observed" | "practice" | "unknown";
  evidence: string;
  improvement: string;
}

/** Восемь объяснимых параметров версии 1.0 (сохранены для совместимости). */
export function analyze(messages: Message[], goal: string): Metric[] {
  const users = messages.filter((m) => m.role === "user");
  const text = users.map((m) => m.content).join(" ");
  const quote = (pattern: RegExp) =>
    users.find((m) => pattern.test(m.content))?.content;
  const position = quote(
    /не смогу|не готов|не буду|хочу|прошу|мне важно|решение|предлагаю/i,
  );
  const polite = quote(/спасибо|пожалуйста|понимаю|ценю|давай|давайте/i);
  const uncertainty = quote(/наверное|может быть|передумаю|постараюсь/i);
  const boundary = quote(
    /не смогу|не готов|не буду|пауза|паузу|законч|не измен|мне нужно/i,
  );
  const excuses = (
    text.match(/извини|прости|потому что|просто я|мне неудобно/gi) ?? []
  ).length;
  const pressure = messages.some(
    (m) =>
      m.role === "assistant" &&
      ["guilt", "pressure", "objection", "escalate", "twist", "concede"].includes(
        m.nodeId ?? "",
      ),
  );
  const repeat =
    users.length > 1 &&
    users
      .slice(1)
      .some((m) =>
        /решение|позици|не смогу|не готов|предлагаю|прошу|мне важно/i.test(
          m.content,
        ),
      );
  const entry = (
    label: string,
    condition: boolean,
    evidence: string,
    improvement: string,
  ): Metric => ({
    label,
    status: !users.length ? "unknown" : condition ? "observed" : "practice",
    evidence,
    improvement,
  });
  return [
    entry(
      "Ясность позиции",
      !!position,
      position
        ? `В тексте есть явная позиция: «${position}»`
        : "В ответах не найдено явной просьбы или позиции. Это ограничение текстовых правил.",
      `Назовите одну просьбу: «${goal}»`,
    ),
    entry(
      "Вежливость",
      !!polite,
      polite
        ? `Есть уважительное обращение: «${polite}»`
        : "Маркеры благодарности или уважительного обращения не найдены. Само по себе это не означает грубость.",
      "Добавьте «спасибо» или «я понимаю», сохранив основную просьбу.",
    ),
    entry(
      "Уверенность формулировок",
      !uncertainty,
      uncertainty
        ? `Есть смягчение, которое может размыть решение: «${uncertainty}»`
        : "В тексте не найдены «наверное», «может быть» или обещание передумать. Интонация не оценивалась.",
      "Если решение принято, скажите: «Я решил. Мой ответ не изменится».",
    ),
    entry(
      "Личные границы",
      !!boundary,
      boundary
        ? `Вы обозначили предел или паузу: «${boundary}»`
        : "Не найдено явного обозначения предела. Уточните, что для вас допустимо.",
      "«Я готов обсуждать задачу, но не готов продолжать разговор в таком тоне».",
    ),
    entry(
      "Краткость объяснений",
      excuses < 3,
      `Найдено маркеров извинения или объяснения: ${excuses}. Это подсказка по тексту, а не оценка необходимости извинений.`,
      "Одного короткого объяснения достаточно. Затем спокойно повторите решение.",
    ),
    entry(
      "Конструктивность",
      /предлагаю|давай|давайте|срок|дат[уа]|вариант|спасибо/i.test(text),
      "Проверены предложения следующего шага, даты, варианта решения или завершения.",
      "«Предлагаю договориться о конкретном следующем шаге».",
    ),
    entry(
      "Возвращение к теме",
      repeat,
      repeat
        ? "После начала разговора вы снова сформулировали позицию."
        : "Повторное обозначение позиции не найдено или разговор был коротким.",
      "«Давайте вернёмся к моей просьбе. Мне важно обсудить именно это».",
    ),
    {
      ...entry(
        "Реакция на давление",
        pressure && !!boundary,
        pressure
          ? "В диалоге была ветка давления; проверьте, сохранилась ли ваша позиция после неё."
          : "В этой попытке нет отмеченной сценарной ветки давления. Для ИИ-реплик этот параметр автоматически не оценивается.",
        "«Я услышал тебя. При этом моё решение остаётся прежним».",
      ),
      ...(!pressure ? { status: "unknown" as const } : {}),
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Разбор 2.0                                                          */
/* ------------------------------------------------------------------ */

export const outcomeLabels: Record<Outcome, string> = {
  agreement: "Договорённость внутри симуляции",
  partial: "Частичная договорённость",
  "no-deal": "Завершение без соглашения с сохранением позиции",
  pause: "Пауза",
  conceded: "Уступка под давлением",
};
export interface Quote {
  quote: string;
  note: string;
}
export interface Report {
  wanted: string;
  achieved: string;
  outcome?: Outcome;
  /** Наблюдаемые факты диалога. */
  facts: string[];
  /** Вероятные интерпретации — с оговоркой. */
  interpretations: string[];
  helped: Quote[];
  risky: Quote[];
  justifying: Quote[];
  overConceding: Quote[];
  harsh: Quote[];
  reactions: { quote: string; reaction: string; change: string[] }[];
  misunderstandings: string[];
  improved: string[];
  skills: Partial<Record<Skill, number>>;
  turns: number;
}

const helpful: Skill[] = ["clear", "empathy", "question", "compromise", "summary", "apology", "boundary"];

export function analyzeConversation(messages: Message[], scenario: Scenario): Report {
  const skills: Partial<Record<Skill, number>> = {};
  const report: Report = {
    wanted: scenario.goal,
    achieved: "Разговор не доведён до завершения внутри симуляции.",
    facts: [],
    interpretations: [],
    helped: [],
    risky: [],
    justifying: [],
    overConceding: [],
    harsh: [],
    reactions: [],
    misunderstandings: [],
    improved: [],
    skills,
    turns: 0,
  };
  let previous = messages.find((m) => m.state)?.state;
  messages.forEach((message, index) => {
    if (message.role !== "user") return;
    report.turns++;
    const c = classifyReply(message.content);
    const skill = message.skill ?? c.primary;
    skills[skill] = (skills[skill] ?? 0) + 1;
    const q = message.content.length > 160 ? `${message.content.slice(0, 157)}…` : message.content;
    const answer = messages[index + 1];
    const after = message.state;
    const change = previous && after ? describeChange(previous, after) : [];
    if (after) previous = after;
    if (answer?.role === "assistant")
      report.reactions.push({
        quote: q,
        reaction: answer.content.length > 140 ? `${answer.content.slice(0, 137)}…` : answer.content,
        change,
      });
    const nextKind = answer?.nodeId;
    if (skill === "explain" || c.skills.includes("explain"))
      report.justifying.push({ quote: q, note: "Много объяснений или извинений — позиция может звучать как просьба о разрешении." });
    if (skill === "concede")
      report.overConceding.push({ quote: q, note: "Уступка в ответ на давление. Если это не было вашим осознанным выбором, попробуйте повторить позицию." });
    if (skill === "harsh")
      report.harsh.push({ quote: q, note: "Резкая формулировка или обобщение («всегда», «никогда»). Такие фразы часто усиливают оборону собеседника." });
    if (helpful.includes(skill) && !["escalate", "withdraw"].includes(nextKind ?? ""))
      report.helped.push({ quote: q, note: `${skillLabels[skill]}. После этой реплики разговор продолжился без эскалации.` });
    if (["escalate", "withdraw", "concede"].includes(nextKind ?? ""))
      report.risky.push({
        quote: q,
        note:
          nextKind === "escalate"
            ? "После этой реплики виртуальный собеседник вспылил."
            : nextKind === "withdraw"
              ? "После этой реплики виртуальный собеседник замолчал или ушёл от темы."
              : "После этой реплики собеседник воспринял ответ как согласие.",
      });
    if (nextKind === "clarify" || nextKind === "explain")
      report.misunderstandings.push(
        `После «${q}» собеседник попросил уточнить — возможно, позиция или пример прозвучали недостаточно конкретно.`,
      );
  });
  const last = [...messages].reverse().find((m) => m.role === "assistant");
  const outcome = last?.nodeId ? scenario.nodes[last.nodeId]?.outcome : undefined;
  if (outcome) {
    report.outcome = outcome;
    report.achieved = outcomeLabels[outcome];
  }
  // Факты.
  report.facts.push(`Ваших реплик: ${report.turns}.`);
  const used = Object.entries(skills)
    .map(([k, n]) => `${skillLabels[k as Skill]} — ${n}`)
    .join(", ");
  if (used) report.facts.push(`Типы реплик по текстовым маркерам: ${used}.`);
  const pressureTurns = messages.filter((m) =>
    ["guilt", "pressure", "objection", "twist", "memory"].includes(m.nodeId ?? ""),
  ).length;
  if (pressureTurns)
    report.facts.push(
      `Собеседник возражал, давил или напоминал о прошлом: ${pressureTurns} ${pressureTurns % 10 >= 2 && pressureTurns % 10 <= 4 && (pressureTurns % 100 < 10 || pressureTurns % 100 >= 20) ? "раза" : "раз"}.`,
    );
  const twists = messages.filter((m) => m.twist || m.nodeId === "twist").length;
  if (twists) report.facts.push(`Неожиданных поворотов: ${twists}.`);
  if (outcome) report.facts.push(`Итог в симуляции: ${outcomeLabels[outcome].toLowerCase()}.`);
  // Интерпретации.
  const say = (t: string) => report.interpretations.push(t);
  if (report.justifying.length >= 2)
    say("Возможно, вам было важно, чтобы собеседник одобрил решение. Попробуйте одно короткое объяснение вместо нескольких.");
  if (report.overConceding.length)
    say("Похоже, под давлением позицию было трудно удержать. Это частая реакция; полезно заранее подготовить одну фразу-опору.");
  if (report.harsh.length && !report.overConceding.length)
    say("Резкость могла быть способом защитить границу. Ту же границу можно назвать спокойнее — без оценок личности.");
  if ((skills.question ?? 0) + (skills.empathy ?? 0) >= 2)
    say("Вы проявляли интерес к позиции собеседника — это часто снижает напряжение, не отменяя вашей просьбы.");
  if (outcome === "no-deal")
    say("Отсутствие соглашения — не провал. Иногда сохранить позицию и спокойно закончить разговор — лучший доступный результат.");
  if (!report.interpretations.length)
    say("Явных повторяющихся паттернов в этой попытке не видно. Попробуйте более высокий уровень сложности.");
  // Три улучшенные фразы — из реплик самого сценария, подобранные к слабым местам.
  const firm = scenario.nodes.guilt?.choices.find((c) => c.skill === "clear")?.text;
  const compromise = scenario.nodes.followup?.choices.find((c) => c.skill === "compromise")?.text;
  const close = scenario.nodes.calm?.choices.find((c) => c.skill === "summary" || c.skill === "clear")?.text;
  const empathyFirm = scenario.nodes.guilt?.choices.find((c) => c.skill === "empathy")?.text;
  const candidates = [
    report.justifying.length || report.overConceding.length ? firm : undefined,
    report.harsh.length ? empathyFirm : undefined,
    firm,
    compromise,
    close,
    empathyFirm,
  ].filter((v): v is string => !!v);
  report.improved = [...new Set(candidates)].slice(0, 3);
  while (report.improved.length < 3)
    report.improved.push(
      [
        `Мне важно сказать прямо: ${scenario.goal}`,
        "Я слышу тебя. При этом моя позиция остаётся прежней.",
        "Давай договоримся о конкретном следующем шаге.",
      ][report.improved.length],
    );
  return report;
}
