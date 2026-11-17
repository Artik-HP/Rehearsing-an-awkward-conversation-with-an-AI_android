/**
 * Внутренняя модель симуляции собеседника.
 *
 * ВАЖНО: числа ниже — условные параметры игровой модели, которые определяют
 * поведение виртуального персонажа. Это не измерение эмоций реальных людей
 * и не психологическая диагностика. В интерфейсе они показываются словами
 * с соответствующей оговоркой.
 */
import { levelOf, stateKeys } from "./types.js";
import type {
  Difficulty,
  NodeKind,
  Outcome,
  PersonaId,
  SimState,
  Skill,
  StateKey,
} from "./types.js";

export interface Persona {
  id: PersonaId;
  label: string;
  /** Описание поведения для ИИ-собеседника и подсказок. */
  behavior: string;
  baseline: Partial<SimState>;
  /** Множители эффектов реплик пользователя (1 = без изменений). */
  sensitivity: Partial<Record<Skill, number>>;
  /** Предпочтения реакций: добавка к оценке типа узла. */
  bias: Partial<Record<NodeKind, number>>;
}

export const personas: Persona[] = [
  {
    id: "rational",
    label: "Спокойный и рациональный",
    behavior:
      "говорит ровно, просит факты и конкретику, плохо реагирует на обобщения, хорошо — на цифры и примеры",
    baseline: { trust: 55, irritation: 15, certainty: 55, interest: 55 },
    sensitivity: { clear: 1.3, empathy: 0.7, explain: 1.3, question: 1.2 },
    bias: { clarify: 18, objection: 8, escalate: -15 },
  },
  {
    id: "emotional",
    label: "Эмоциональный",
    behavior:
      "реагирует ярко, быстро вспыхивает и быстро смягчается, когда чувствует, что его услышали",
    baseline: { irritation: 35, engagement: 70, certainty: 45 },
    sensitivity: { harsh: 1.6, empathy: 1.5, pause: 1.3 },
    bias: { warm: 8, escalate: 12, guilt: 8, calm: 4 },
  },
  {
    id: "touchy",
    label: "Обидчивый",
    behavior:
      "легко воспринимает слова как упрёк, может обидеться и вспомнить старое, смягчается от признания чувств",
    baseline: { trust: 40, threat: 45, irritation: 30 },
    sensitivity: { harsh: 1.8, boundary: 1.4, empathy: 1.4, apology: 1.4 },
    bias: { guilt: 15, memory: 12, withdraw: 10 },
  },
  {
    id: "persistent",
    label: "Настойчивый",
    behavior:
      "повторяет просьбу разными словами, проверяет, насколько твёрдо решение, уступки воспринимает как приглашение дожать",
    baseline: { certainty: 70, engagement: 75 },
    sensitivity: { concede: 1.6, explain: 1.5, clear: 0.8, boundary: 0.9 },
    bias: { doubt: 15, ultimatum: 8, pressure: 18, objection: 10, calm: -10 },
  },
  {
    id: "passive-aggressive",
    label: "Пассивно-агрессивный",
    behavior:
      "не спорит прямо, отвечает колкостями, сарказмом и «да пожалуйста», избегает прямого признания недовольства",
    baseline: { trust: 35, irritation: 40, openness: 30 },
    sensitivity: { question: 1.3, harsh: 1.4, clear: 1.1 },
    bias: { deflect: 10, memory: 10, withdraw: 10, guilt: 8, escalate: -5 },
  },
  {
    id: "kind-disagreeing",
    label: "Доброжелательный, но несогласный",
    behavior:
      "тёплый и уважительный, но имеет свою позицию и спокойно её отстаивает; не враг, а другая точка зрения",
    baseline: { trust: 65, irritation: 10, certainty: 60, openness: 50 },
    sensitivity: { empathy: 1.2, compromise: 1.3, harsh: 1.3 },
    bias: { warm: 10, objection: 15, hidden: 10, escalate: -20 },
  },
  {
    id: "strict-boss",
    label: "Строгий руководитель",
    behavior:
      "краток, ценит факты и результат, давит сроками и приоритетами, но уважает подготовленную позицию",
    baseline: { trust: 45, certainty: 70, interest: 40 },
    sensitivity: { clear: 1.3, explain: 1.6, harsh: 1.5, concede: 1.3 },
    bias: { ultimatum: 10, pressure: 12, clarify: 10, objection: 8 },
  },
  {
    id: "insecure",
    label: "Неуверенный человек",
    behavior:
      "сомневается, боится ошибиться, может согласиться слишком быстро или уйти в оправдания; нуждается в ясности и безопасности",
    baseline: { certainty: 30, threat: 40, trust: 50 },
    sensitivity: { harsh: 1.7, empathy: 1.4, question: 1.2 },
    bias: { warm: 6, withdraw: 12, hidden: 10, pressure: -12 },
  },
  {
    id: "avoidant",
    label: "Избегающий конфликта",
    behavior:
      "старается сменить тему, отшутиться или отложить разговор; не отказывает прямо, но и не договаривается",
    baseline: { engagement: 40, openness: 45, threat: 40 },
    sensitivity: { question: 1.3, pause: 1.2, boundary: 1.3 },
    bias: { deflect: 18, withdraw: 18, partial: 6, escalate: -10 },
  },
  {
    id: "skeptical-doctor",
    label: "Скептичный врач",
    behavior:
      "профессионален и сдержан, сомневается в самостоятельных выводах пациента, ценит точное описание симптомов и конкретные вопросы; не ставит диагноз в симуляции",
    baseline: { trust: 45, certainty: 70, interest: 50, irritation: 15 },
    sensitivity: { question: 1.4, clear: 1.2, explain: 1.2, harsh: 1.5 },
    bias: { clarify: 20, objection: 10, guilt: -20 },
  },
  {
    id: "busy-specialist",
    label: "Занятый специалист",
    behavior:
      "торопится, отвечает коротко, может попытаться закончить разговор раньше; хорошо реагирует на структурированные вопросы",
    baseline: { engagement: 35, interest: 40, irritation: 25 },
    sensitivity: { explain: 1.7, question: 1.3, summary: 1.4 },
    bias: { deflect: 6, followup: 10, withdraw: 8, clarify: 8, guilt: -15 },
  },
  {
    id: "demanding-client",
    label: "Требовательный клиент",
    behavior:
      "хочет больше за те же деньги, торгуется, ссылается на конкурентов и отзывы, но ценит профессиональную определённость",
    baseline: { certainty: 65, trust: 40, openness: 35 },
    sensitivity: { concede: 1.6, clear: 1.2, compromise: 1.2 },
    bias: { ultimatum: 12, pressure: 14, twist: 10, objection: 10 },
  },
  {
    id: "jealous-partner",
    label: "Ревнивый партнёр",
    behavior:
      "тревожится о потере близости, задаёт подозрительные вопросы, может вспоминать прошлые эпизоды; за ревностью часто стоит страх, а не злой умысел",
    baseline: { trust: 30, threat: 55, irritation: 35 },
    sensitivity: { empathy: 1.5, harsh: 1.7, boundary: 1.4 },
    bias: { ultimatum: 6, memory: 14, guilt: 10, hidden: 8 },
  },
  {
    id: "guilt-tripper",
    label: "Давящий чувством вины",
    behavior:
      "напоминает о своих жертвах и помощи, говорит «после всего, что я для тебя сделал», ставит отношения в зависимость от уступки",
    baseline: { certainty: 60, trust: 45 },
    sensitivity: { explain: 1.6, concede: 1.5, apology: 0.8 },
    bias: { doubt: 8, guilt: 25, memory: 12 },
  },
  {
    id: "compromiser",
    label: "Готовый к компромиссу",
    behavior:
      "ищет решение, которое устроит обоих, задаёт вопросы об интересах, предлагает варианты, но не отказывается от своих потребностей",
    baseline: { openness: 70, trust: 60, irritation: 10 },
    sensitivity: { compromise: 1.4, question: 1.3, harsh: 1.2 },
    bias: { warm: 15, partial: 20, hidden: 12, calm: 8, escalate: -20 },
  },
];
personas.push(
  {
    id: "open-partner",
    label: "Открытый партнёр",
    behavior:
      "прямо называет свои потребности, интересуется ответом, допускает несогласие и не обещает компромисс заранее",
    baseline: { trust: 65, openness: 70, certainty: 60 },
    sensitivity: { empathy: 1.2, question: 1.3, harsh: 1.4 },
    bias: { hidden: 18, warm: 12, partial: 14 },
  },
  {
    id: "reserved-partner",
    label: "Сдержанный партнёр",
    behavior:
      "отвечает коротко, просит время подумать, раскрывает подробности постепенно после конкретных вопросов",
    baseline: { engagement: 40, openness: 35, trust: 45 },
    sensitivity: { question: 1.4, pause: 1.4, harsh: 1.5 },
    bias: { withdraw: 20, clarify: 12, hidden: 5 },
  },
  {
    id: "cautious-partner",
    label: "Осторожный партнёр",
    behavior:
      "проверяет, выполнимы ли обещания, возвращается к деталям и согласен на небольшой пробный шаг вместо громких гарантий",
    baseline: { trust: 40, certainty: 60, openness: 45 },
    sensitivity: { clear: 1.4, compromise: 1.3 },
    bias: { doubt: 22, clarify: 18, partial: 10 },
  },
  {
    id: "hurt-partner",
    label: "Партнёр после обиды",
    behavior:
      "описывает конкретный болезненный эпизод, может не принять извинение сразу; обсуждает ответственность без мести и унижений",
    baseline: { trust: 30, irritation: 45, threat: 50 },
    sensitivity: { apology: 1.4, empathy: 1.3, harsh: 1.8 },
    bias: { memory: 22, objection: 12, hidden: 12 },
  },
  {
    id: "conflict-avoiding",
    label: "Избегающий ссоры",
    behavior:
      "старается закончить спор, но может согласиться только внешне; на спокойный уточняющий вопрос объясняет, с чем не согласен",
    baseline: { certainty: 35, openness: 40, threat: 50 },
    sensitivity: { pause: 1.5, question: 1.3, harsh: 1.7 },
    bias: { deflect: 20, withdraw: 15, doubt: 8 },
  },
  {
    id: "fair-critic",
    label: "Справедливый, но требовательный критик",
    behavior:
      "предъявляет конкретную обоснованную претензию, готов признать уточнение; не считает пользователя автоматически правым",
    baseline: { certainty: 70, trust: 50, irritation: 25 },
    sensitivity: { apology: 1.5, clear: 1.2, explain: 0.8 },
    bias: { objection: 22, clarify: 20, partial: 8 },
  },
  {
    id: "calm-doctor",
    label: "Спокойный врач",
    behavior:
      "уточняет вопросы пациента, объясняет порядок обсуждения и проверяет понимание; не выдаёт в симуляции диагнозы или схемы лечения",
    baseline: { trust: 60, openness: 65, irritation: 10 },
    sensitivity: { question: 1.5, clear: 1.3 },
    bias: { clarify: 24, warm: 10, partial: 12 },
  },
  {
    id: "time-pressed-doctor",
    label: "Врач с ограниченным временем",
    behavior:
      "просит назвать главный вопрос и хронологию, предлагает отдельный приём для остальных тем; не подменяет реальную консультацию",
    baseline: { engagement: 40, certainty: 75, irritation: 25 },
    sensitivity: { clear: 1.5, summary: 1.5, explain: 0.7 },
    bias: { clarify: 25, deflect: 12, objection: 8 },
  },
  {
    id: "direct-colleague",
    label: "Прямой коллега",
    behavior:
      "коротко называет ограничения по срокам и ресурсам, спрашивает о приоритетах, не путает деловое несогласие с личным конфликтом",
    baseline: { certainty: 70, trust: 55, openness: 55 },
    sensitivity: { clear: 1.4, summary: 1.3, compromise: 1.2 },
    bias: { objection: 14, partial: 18, clarify: 15 },
  },
  {
    id: "accountable-partner",
    label: "Партнёр, готовый отвечать за свои действия",
    behavior:
      "может признать свою ошибку и предложить исправление, но не принимает на себя всю вину без обсуждения фактов",
    baseline: { trust: 60, openness: 65, certainty: 55 },
    sensitivity: { empathy: 1.2, question: 1.3, harsh: 1.5 },
    bias: { warm: 18, partial: 20, hidden: 10 },
  },
  {
    id: "argumentative",
    label: "Любит спорить",
    behavior:
      "оспаривает почти каждое утверждение и проверяет логику; уважает собеседника, который спокойно держит позицию с аргументами",
    baseline: { certainty: 70, interest: 60, irritation: 25 },
    sensitivity: { clear: 1.3, explain: 1.2, concede: 0.6, harsh: 1.3 },
    bias: { objection: 22, doubt: 14, clarify: 8, calm: -10 },
  },
  {
    id: "stubborn",
    label: "Упрямый",
    behavior:
      "держится за своё решение и меняет его только при новых фактах или реальном компромиссе, на эмоции почти не реагирует",
    baseline: { certainty: 80, openness: 35 },
    sensitivity: { empathy: 0.7, compromise: 1.4, clear: 1.2, harsh: 1.2 },
    bias: { pressure: 15, ultimatum: 10, partial: -6, calm: -12 },
  },
  {
    id: "distrustful",
    label: "Недоверчивый",
    behavior:
      "сомневается в словах и мотивах, просит доказательства и примеры, доверие растёт медленно и падает быстро",
    baseline: { trust: 30, threat: 45, certainty: 55 },
    sensitivity: { clear: 1.2, explain: 1.2, question: 1.1, harsh: 1.7, empathy: 0.8 },
    bias: { doubt: 20, clarify: 12, memory: 8, warm: -8 },
  },
  {
    id: "anxious",
    label: "Тревожный",
    behavior:
      "боится ошибиться и испортить отношения, задаёт уточняющие вопросы, на давление реагирует замыканием, на спокойствие — облегчением",
    baseline: { threat: 55, trust: 45, certainty: 35 },
    sensitivity: { harsh: 1.8, pause: 1.4, empathy: 1.4, boundary: 1.2 },
    bias: { withdraw: 14, clarify: 12, guilt: 6, warm: 6 },
  },
  {
    id: "shy",
    label: "Застенчивый",
    behavior:
      "отвечает коротко и осторожно, редко начинает сам; это не означает отсутствия интереса — раскрывается от искренних вопросов без нажима",
    baseline: { engagement: 40, threat: 40, interest: 50 },
    sensitivity: { question: 1.4, empathy: 1.3, harsh: 1.7, clear: 1.1 },
    bias: { withdraw: 10, clarify: 6, hidden: 8, escalate: -15 },
  },
  {
    id: "outgoing",
    label: "Общительный",
    behavior:
      "легко поддерживает разговор, шутит, задаёт встречные вопросы; при этом имеет свои планы и может вежливо отказать",
    baseline: { engagement: 80, interest: 65, trust: 55 },
    sensitivity: { question: 1.2, empathy: 1.1, harsh: 1.3 },
    bias: { clarify: 10, warm: 8, deflect: 4 },
  },
  {
    id: "playful",
    label: "С юмором",
    behavior:
      "отвечает с иронией и шутками, проверяет собеседника на лёгкость, не любит излишнюю серьёзность и давление",
    baseline: { engagement: 70, interest: 60, irritation: 15 },
    sensitivity: { harsh: 1.4, explain: 0.8, question: 1.2 },
    bias: { deflect: 12, clarify: 8, warm: 6 },
  },
  {
    id: "busy-uninterested",
    label: "Занят и не очень заинтересован",
    behavior:
      "живёт своей жизнью, не видит пользователя центром своих планов; отвечает вежливо, но кратко, интерес нужно вызвать, а не требовать",
    baseline: { engagement: 35, interest: 35, certainty: 55 },
    sensitivity: { question: 1.3, clear: 1.1, harsh: 1.4, explain: 0.7 },
    bias: { deflect: 16, withdraw: 10, partial: 4, warm: -6 },
  },
  {
    id: "hr-recruiter",
    label: "Рекрутер",
    behavior:
      "проверяет соответствие требованиям вакансии, мотивацию, ожидания по зарплате и коммуникацию; формален, но готов выслушать аргументы",
    baseline: { certainty: 60, interest: 50, trust: 45 },
    sensitivity: { clear: 1.3, explain: 1.1, harsh: 1.5, question: 1.1 },
    bias: { clarify: 16, objection: 12, doubt: 10 },
  },
  {
    id: "tech-interviewer",
    label: "Технический интервьюер",
    behavior:
      "проверяет реальные знания уточняющими вопросами и не принимает общие слова вместо конкретики; признаёт сильный ответ",
    baseline: { certainty: 65, interest: 55 },
    sensitivity: { clear: 1.4, explain: 1.3, empathy: 0.6, concede: 0.5 },
    bias: { clarify: 22, objection: 16, doubt: 12, calm: -8 },
  },
  {
    id: "small-business-owner",
    label: "Владелец небольшого бизнеса",
    behavior:
      "смотрит на результат и деньги, ценит конкретику и готовность взять ответственность, формальности ему менее важны",
    baseline: { certainty: 60, interest: 55, trust: 50 },
    sensitivity: { clear: 1.4, compromise: 1.2, explain: 0.9 },
    bias: { clarify: 12, partial: 10, objection: 8 },
  },
  {
    id: "supportive-boss",
    label: "Поддерживающий руководитель",
    behavior:
      "хочет помочь сотруднику, но связан бюджетом и правилами; объясняет ограничения и ищет промежуточные решения",
    baseline: { trust: 60, openness: 60, certainty: 55 },
    sensitivity: { clear: 1.2, empathy: 1.2, compromise: 1.3, harsh: 1.4 },
    bias: { partial: 18, hidden: 10, followup: 8, ultimatum: -15 },
  },
  {
    id: "pushy-relative",
    label: "Настойчивый родственник",
    behavior:
      "уверен, что знает, как лучше, возвращается к своей просьбе снова и снова, апеллирует к семье и прошлому",
    baseline: { certainty: 70, trust: 45, irritation: 30 },
    sensitivity: { boundary: 1.3, empathy: 1.1, explain: 0.6, harsh: 1.5 },
    bias: { pressure: 18, guilt: 14, memory: 12, calm: -8 },
  },
  {
    id: "elderly-parent",
    label: "Пожилой родитель",
    behavior:
      "переживает за близких и за свою независимость, обижается на снисходительность, ценит терпение и уважение",
    baseline: { trust: 55, threat: 45, certainty: 60 },
    sensitivity: { empathy: 1.4, harsh: 1.8, explain: 1.1, question: 1.2 },
    bias: { guilt: 12, memory: 14, withdraw: 8, warm: 6 },
  },
  {
    id: "fairness-seeker",
    label: "Ищущий справедливости",
    behavior:
      "оценивает, честно ли распределены обязанности и выгоды; принимает решение, если видит взаимность, и спорит, если видит перекос",
    baseline: { certainty: 60, trust: 50, interest: 55 },
    sensitivity: { compromise: 1.4, clear: 1.2, apology: 1.3, harsh: 1.4 },
    bias: { objection: 12, partial: 14, clarify: 10 },
  },
);
export const personaById = (id?: string) =>
  personas.find((p) => p.id === id) ?? personas[0];

/* ------------------------------------------------------------------ */
/* Состояние                                                           */
/* ------------------------------------------------------------------ */

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const neutral: SimState = {
  trust: 50,
  irritation: 20,
  openness: 50,
  interest: 50,
  threat: 30,
  engagement: 60,
  certainty: 50,
};
/** Чем выше уровень, тем ниже исходные доверие и готовность к компромиссу. */
export function initialState(
  persona?: PersonaId,
  difficulty: Difficulty = "medium",
): SimState {
  const level = levelOf(difficulty);
  const p = personaById(persona);
  const s = { ...neutral, ...p.baseline };
  const shift = (level - 2) * 7;
  return {
    trust: clamp(s.trust - shift),
    irritation: clamp(s.irritation + shift),
    openness: clamp(s.openness - shift),
    interest: clamp(s.interest),
    threat: clamp(s.threat + shift / 2),
    engagement: clamp(s.engagement),
    certainty: clamp(s.certainty + shift),
  };
}

/** Состояние приближается к обычной реакции персонажа между встречами. */
export function stateAfterBreak(state: SimState, baseline: SimState, days: number): SimState {
  const next = { ...baseline };
  for (const key of stateKeys) {
    const halfLife = key === "irritation" || key === "threat" ? 1 : 7;
    const retained = 2 ** (-Math.max(0, days) / halfLife);
    next[key] = clamp(baseline[key] + (state[key] - baseline[key]) * retained);
  }
  return next;
}

/** Базовое влияние типа реплики пользователя на состояние собеседника. */
export const skillEffects: Record<Skill, Partial<SimState>> = {
  clear: { trust: 3, openness: 4, threat: 3, interest: 2, certainty: -3 },
  empathy: { trust: 8, irritation: -8, openness: 6, threat: -6, engagement: 5 },
  question: { interest: 8, trust: 4, irritation: -3, engagement: 4 },
  boundary: { threat: 8, irritation: 4, openness: 3, certainty: -5 },
  compromise: { openness: 10, irritation: -5, certainty: -6, trust: 4 },
  summary: { openness: 5, trust: 3, engagement: -3 },
  pause: { irritation: -10, engagement: -8, threat: -4 },
  apology: { trust: 10, irritation: -10, openness: 5, threat: -5 },
  explain: { interest: -6, certainty: 6, trust: -2 },
  concede: { certainty: 12, openness: -6, trust: 2, threat: -6 },
  harsh: {
    irritation: 15,
    threat: 12,
    trust: -10,
    openness: -8,
    engagement: -6,
  },
};
const negativeKeys: StateKey[] = ["irritation", "threat"];

export function applySkill(
  state: SimState,
  skill: Skill,
  persona?: PersonaId,
  difficulty: Difficulty = "medium",
  weight = 1,
): SimState {
  const level = levelOf(difficulty);
  const sensitivity = personaById(persona).sensitivity[skill] ?? 1;
  const next = { ...state };
  for (const key of stateKeys) {
    const delta = skillEffects[skill][key] ?? 0;
    if (!delta) continue;
    // «Хорошее» для разговора изменение на высоких уровнях даётся труднее,
    // «плохое» — легче.
    const helpful = negativeKeys.includes(key) ? delta < 0 : delta > 0;
    const levelFactor = helpful
      ? 1 - 0.1 * (level - 1)
      : 1 + 0.12 * (level - 1);
    next[key] = clamp(state[key] + delta * sensitivity * levelFactor * weight);
  }
  return next;
}
export function applyDelta(
  state: SimState,
  delta: Partial<SimState>,
): SimState {
  const next = { ...state };
  for (const key of stateKeys)
    if (typeof delta[key] === "number")
      next[key] = clamp(state[key] + Math.max(-30, Math.min(30, delta[key]!)));
  return next;
}

/* ------------------------------------------------------------------ */
/* Классификация свободного ответа                                     */
/* ------------------------------------------------------------------ */

export interface Classification {
  primary: Skill;
  skills: Skill[];
  /** Найденные маркеры — чтобы объяснить пользователю, на что опиралась оценка. */
  markers: string[];
}
const rules: [Skill, RegExp][] = [
  [
    "harsh",
    /(ты|вы) (всегда|вечно|никогда)\b|достал|бесишь|бесит|идиот|дура|дурак|заткнись|мне плевать|отстань|отвали|ненормальн|истеричк|сам виноват|сама виновата|какого черта|какого чёрта|задолбал/i,
  ],
  [
    "pause",
    /пауз|вернёмся (к этому )?позже|вернемся (к этому )?позже|давай(те)? остановимся|мне нужно время|возьму время|перерыв/i,
  ],
  [
    "apology",
    /прости меня|извини меня|извините меня|я был(а)? не прав|признаю|моя ошибка|я виноват|мне жаль, что я/i,
  ],
  [
    "concede",
    /ладно, (сделаю|давай|хорошо)|как скажешь|как скажете|как хочешь|ну ладно|я на всё согласен|уступлю|раз ты так хочешь|забудь, что я сказал/i,
  ],
  [
    "compromise",
    /предлагаю|давай(те)? договоримся|вариант|компромисс|готов(а)? (на|к|пойти)|а что если|как насчёт|можем попробовать|пробный/i,
  ],
  [
    "question",
    /\?\s*$|что для (тебя|вас)|как (ты|вы) (видишь|видите|думаешь|думаете)|расскажи|объясните|почему (тебе|вам)|что (тебя|вас) (беспокоит|тревожит)/i,
  ],
  [
    "boundary",
    /не готов|не буду|не смогу|не позволю|если это повторится|для меня (это )?(граница|неприемлемо)|мне неприятно|прошу не|не согласен|не согласна|моё решение|мой ответ/i,
  ],
  [
    "empathy",
    /понимаю|слышу (тебя|вас)|вижу, что|(тебе|вам) (обидно|тяжело|важно|неприятно|страшно)|ценю|спасибо, что/i,
  ],
  [
    "summary",
    /итак|подытож|договорились|зафиксируем|запишем|правильно ли я понял/i,
  ],
];
const excuseMarkers =
  /извини|прости|потому что|просто я|мне неудобно|понимаешь, я|дело в том/gi;

export function classifyReply(text: string): Classification {
  const found: Skill[] = [];
  const markers: string[] = [];
  for (const [skill, pattern] of rules) {
    const match = text.match(pattern);
    if (match) {
      found.push(skill);
      markers.push(`${skill}: «${match[0].trim()}»`);
    }
  }
  const excuses = (text.match(excuseMarkers) ?? []).length;
  if (excuses >= 3 || (text.length > 350 && excuses >= 1)) {
    found.push("explain");
    markers.push(`explain: маркеров объяснения/извинения — ${excuses}`);
  }
  const primary = found[0] ?? "clear";
  return { primary, skills: found.length ? found : ["clear"], markers };
}
/** Применяет все найденные типы: основной — полностью, остальные — наполовину. */
export function applyReply(
  state: SimState,
  c: Classification,
  persona?: PersonaId,
  difficulty?: Difficulty,
): SimState {
  return c.skills.reduce(
    (s, skill, i) =>
      applySkill(s, skill, persona, difficulty, i === 0 ? 1 : 0.5),
    state,
  );
}

/* ------------------------------------------------------------------ */
/* Выбор реакции собеседника                                           */
/* ------------------------------------------------------------------ */

/* 3.0 §9: тонкая настройка поведения собеседника. */
export type Level3 = "low" | "normal" | "high";
export interface Tuning {
  /** Насколько часто собеседник возражает, давит и сомневается. */
  objections: Level3;
  /** Насколько сильно реплики пользователя меняют состояние собеседника. */
  emotionality: Level3;
  /** Частота неожиданных поворотов. */
  twists: Level3;
}
export const defaultTuning: Tuning = { objections: "normal", emotionality: "normal", twists: "normal" };
const objectionKinds: ReadonlySet<NodeKind> = new Set(["pressure", "objection", "doubt", "ultimatum", "guilt", "escalate", "memory"]);
const softKinds: ReadonlySet<NodeKind> = new Set(["calm", "warm", "partial", "followup", "hidden"]);
const step3 = { low: -1, normal: 0, high: 1 } as const;
/** Сдвиг оценки реакции от интенсивности возражений и частоты поворотов. */
export function tuningBias(kind: NodeKind, tuning: Tuning = defaultTuning): number {
  const o = step3[tuning.objections] * 16;
  let b = objectionKinds.has(kind) ? o : softKinds.has(kind) ? -o / 2 : 0;
  if (kind === "twist") b += step3[tuning.twists] * 22;
  return b;
}
/** Эмоциональность: масштабирует изменение состояния после реплики (0,6 / 1 / 1,4). */
export function scaleChange(before: SimState, after: SimState, emotionality: Level3 = "normal"): SimState {
  const k = { low: 0.6, normal: 1, high: 1.4 }[emotionality];
  if (k === 1) return after;
  const out = { ...after };
  for (const key of Object.keys(after) as StateKey[])
    out[key] = Math.round(Math.max(0, Math.min(100, before[key] + (after[key] - before[key]) * k)));
  return out;
}

/**
 * 4.0 §6: эмоциональная инерция. Если собеседник уже сильно раздражён,
 * спокойная реплика не всегда снимает напряжение: с вероятностью, растущей
 * с уровнем, раздражение снижается лишь на треть от обычного.
 */
const soothing: ReadonlySet<Skill> = new Set(["empathy", "clear", "pause", "apology", "question", "summary"]);
export function emotionalInertia(
  before: SimState,
  after: SimState,
  skill: Skill,
  difficulty: Difficulty,
  random: () => number = Math.random,
): SimState {
  if (!soothing.has(skill) || before.irritation < 60 || after.irritation >= before.irritation) return after;
  const chance = 0.15 + levelOf(difficulty) * 0.08;
  if (random() >= chance) return after;
  const drop = before.irritation - after.irritation;
  return { ...after, irritation: Math.round(before.irritation - drop / 3) };
}

export interface ReactContext {
  state: SimState;
  persona?: PersonaId;
  difficulty: Difficulty;
  /** Сколько раз узел уже встречался в этой попытке. */
  visits: Record<string, number>;
  /** Номер реплики пользователя (с 1). */
  turn: number;
  maxTurns: number;
  twistsEnabled: boolean;
  random?: () => number;
  tuning?: Tuning;
}
export const maxTurnsFor = (d: Difficulty) => 4 + levelOf(d) * 2;
const closingKinds: NodeKind[] = ["followup", "partial", "end"];

/** Оценка того, насколько тип реакции правдоподобен при текущем состоянии. */
export function reactionScore(
  kind: NodeKind,
  ctx: ReactContext,
  outcome?: Outcome,
): number {
  const s = ctx.state;
  const level = levelOf(ctx.difficulty);
  switch (kind) {
    case "calm":
      return (
        0.4 * s.trust +
        0.4 * s.openness -
        0.5 * s.irritation -
        0.3 * s.certainty +
        45 -
        level * 6
      );
    case "guilt":
      return 0.3 * s.threat + 0.25 * (100 - s.trust) + 0.15 * s.certainty;
    case "pressure":
      return 0.45 * s.certainty + 0.25 * s.irritation + level * 3;
    case "clarify":
      return 0.45 * s.interest + 0.15 * s.trust;
    case "hidden":
      return 0.45 * s.trust + 0.3 * s.interest - 0.2 * s.irritation;
    case "objection":
      return 0.5 * s.certainty + 8;
    case "memory":
      return 0.35 * (100 - s.trust) + 0.2 * s.irritation;
    case "twist":
      return ctx.twistsEnabled && level >= 3
        ? 30 + 0.2 * s.interest + level * 4
        : -1000;
    case "escalate":
      return 0.85 * s.irritation + 0.3 * s.threat - 45;
    case "withdraw":
      return 0.5 * s.threat + 0.4 * (100 - s.engagement) - 35;
    case "concede":
      return 0.6 * s.certainty - 10;
    case "partial":
      return 0.6 * s.openness + 0.2 * s.trust - 0.3 * s.certainty + 5;
    case "followup":
      return 0.3 * s.openness + 0.3 * s.engagement;
    case "deflect":
      return 0.4 * (100 - s.engagement) + 0.3 * s.threat - 18;
    case "ultimatum":
      return 0.5 * s.certainty + 0.4 * s.irritation - 50 + level * 5;
    case "warm":
      return 0.5 * s.trust + 0.4 * s.openness - 0.5 * s.irritation - 12;
    case "doubt":
      return 0.5 * s.certainty + 0.2 * (100 - s.trust) - 22;
    case "end":
      if (outcome === "no-deal")
        return (
          0.5 * s.certainty +
          0.35 * s.irritation -
          0.35 * s.openness +
          level * 3
        );
      if (outcome === "partial")
        return 0.4 * s.openness + 0.15 * s.certainty + 10;
      return (
        0.5 * s.openness +
        0.3 * s.trust -
        0.3 * s.irritation -
        0.2 * s.certainty +
        15
      );
    default:
      return 0;
  }
}

/**
 * Выбирает следующий узел среди допустимых вариантов.
 * Учитывает состояние, характер собеседника, повторы и длину разговора;
 * немного случайности не даёт разговору стать заученным.
 */
export function chooseReaction(
  candidates: { id: string; kind: NodeKind; outcome?: Outcome }[],
  ctx: ReactContext,
): string {
  if (!candidates.length) throw new Error("Нет вариантов реакции");
  const random = ctx.random ?? Math.random;
  const level = levelOf(ctx.difficulty);
  const bias = personaById(ctx.persona).bias;
  const late = ctx.turn >= ctx.maxTurns;
  let best = candidates[0].id;
  let bestScore = -Infinity;
  for (const c of candidates) {
    let score =
      reactionScore(c.kind, ctx, c.outcome) +
      (bias[c.kind] ?? 0) +
      tuningBias(c.kind, ctx.tuning);
    score -= (ctx.visits[c.id] ?? 0) * 45; // не ходить по кругу
    if (c.kind === "twist" && (ctx.visits[c.id] ?? 0) > 0) score -= 1000;
    if (late && closingKinds.includes(c.kind)) score += 120; // мягко ведём к финалу
    score += (random() - 0.5) * (8 + level * 4);
    if (score > bestScore) {
      bestScore = score;
      best = c.id;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Повороты в ИИ-режиме                                                 */
/* ------------------------------------------------------------------ */

export interface TwistContext {
  /** Уровень 1–5. */
  level: number;
  /** Номер реплики пользователя (с 1). */
  turn: number;
  /** Сколько поворотов уже было в этой попытке. */
  used: number;
  lastWasTwist: boolean;
  state: SimState;
  random: () => number;
  /** 3.0 §9: частота поворотов (по умолчанию normal). */
  frequency?: Level3;
}
/**
 * Разрешить ли модели неожиданный поворот на этом ходе. Модель сама выбирает тип
 * поворота по контексту — здесь решается только, уместен ли он сейчас.
 */
export function allowTwist(ctx: TwistContext): boolean {
  if (ctx.level < 3 || ctx.turn < 2 || ctx.lastWasTwist) return false;
  if (ctx.used >= (ctx.level >= 5 ? 2 : 1) + (ctx.frequency === "high" ? 1 : 0)) return false;
  const s = ctx.state;
  // Поворот уместен, когда собеседник вовлечён и уверен в позиции (ему есть что
  // предложить или чем надавить). Когда разговор и так на грани — раздражение или
  // ощущение угрозы высокие — поворот только перегрузил бы тренировку.
  let chance = 0.25 + (ctx.level - 3) * 0.1;
  chance += (s.engagement - 50) / 250 + (s.certainty - 50) / 300;
  chance -=
    Math.max(0, s.irritation - 60) / 100 + Math.max(0, s.threat - 65) / 120;
  // Нижний порог: на высоких уровнях повороты не должны исчезать совсем.
  chance = Math.max(ctx.level >= 5 ? 0.15 : 0.08, Math.min(0.7, chance));
  chance *= { low: 0.4, normal: 1, high: 1.6 }[ctx.frequency ?? "normal"];
  return ctx.random() < Math.min(0.85, chance);
}

/* ------------------------------------------------------------------ */
/* Человекочитаемое описание состояния                                 */
/* ------------------------------------------------------------------ */

export const stateLabels: Record<StateKey, string> = {
  trust: "Доверие",
  irritation: "Раздражение",
  openness: "Готовность к компромиссу",
  interest: "Заинтересованность",
  threat: "Ощущение угрозы границам",
  engagement: "Желание продолжать",
  certainty: "Уверенность в своей позиции",
};
export function describeLevel(value: number): string {
  return value >= 75
    ? "высокое"
    : value >= 55
      ? "заметное"
      : value >= 35
        ? "умеренное"
        : "низкое";
}
export function describeChange(before: SimState, after: SimState): string[] {
  return stateKeys
    .filter((k) => Math.abs(after[k] - before[k]) >= 5)
    .map((k) => `${stateLabels[k]} ${after[k] > before[k] ? "↑" : "↓"}`);
}
