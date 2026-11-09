/**
 * Специализированные режимы: «Тяжёлый разговор с партнёром», «Разговор с врачом»,
 * «Переговоры с начальником». Каждый режим берёт авторское семя подходящего
 * сценария, подставляет параметры пользователя и строит граф тем же построителем.
 */
import seeds from "../data/seeds.json";
import { buildScenario } from "../../shared/graph";
import type { Seed } from "../../shared/graph";
import type { Branch, Message, PersonaId, Scenario, Skill } from "../../shared/types";
import { packParticipant } from "../../shared/multi-party";
import type { Participant } from "../../shared/multi-party";
import { analyzeConversation } from "./analysis";

const seedById = (id: string) => {
  const seed = (seeds as Seed[]).find((s) => s.id === id);
  if (!seed) throw new Error(`Нет базового сценария ${id}`);
  return structuredClone(seed);
};
const clean = (s: string, max = 400) => s.replace(/\s+/g, " ").trim().slice(0, max);

/* ------------------------------------------------------------------ */
/* Партнёр                                                              */
/* ------------------------------------------------------------------ */

export const partnerTypes = {
  "Ссора": "partner-repeating-fights",
  "Примирение": "partner-apology-no-excuses",
  "Ревность": "partner-jealousy",
  "Недоверие": "partner-distrust",
  "Финансовый конфликт": "partner-shared-expenses",
  "Отказ в близости": "partner-refuse-sex",
  "Личные границы": "partner-personal-space",
  "Расставание": "partner-end-calmly",
  "Восстановление отношений": "partner-reconcile-after-breakup",
  "Просьба о поддержке": "partner-support-hard-time",
} as const;
export const partnerReactions: Record<string, { persona: PersonaId; branch: Branch }> = {
  "Слушает": { persona: "compromiser", branch: "calm" },
  "Защищается": { persona: "persistent", branch: "pressure" },
  "Обижается": { persona: "touchy", branch: "guilt" },
  "Замыкается": { persona: "avoidant", branch: "withdraw" },
  "Не соглашается": { persona: "kind-disagreeing", branch: "objection" },
  "Пытается договориться": { persona: "compromiser", branch: "partial" },
  "Отвечает резко": { persona: "emotional", branch: "escalate" },
  "Переводит разговор на другую проблему": { persona: "passive-aggressive", branch: "memory" },
};
export const partnerGoals = [
  "Быть услышанным",
  "Понять позицию партнёра",
  "Попросить изменить поведение",
  "Обозначить границы",
  "Найти компромисс",
  "Завершить конфликт",
  "Принять решение о будущем отношений",
];
export interface PartnerSetup {
  type: keyof typeof partnerTypes;
  reaction: string;
  goal: string;
  details?: string;
  /* 4.0 §4: симулятор конфликта — все поля необязательные. */
  cause?: string;
  myView?: string;
  theirView?: string;
  before?: string;
  fears?: string;
  style?: keyof typeof conflictStyles;
}
/** Стиль общения, который пользователь хочет потренировать, и навыки, на которые смотрит разбор. */
export const conflictStyles = {
  "Спокойно отстаивать позицию": ["boundary", "clear"],
  "Выразить чувства без обвинений": ["empathy", "clear"],
  "Признать свою часть ответственности": ["apology", "empathy"],
  "Договориться о конкретном решении": ["compromise", "summary"],
  "Выслушать и понять партнёра": ["question", "empathy"],
} as const satisfies Record<string, readonly Skill[]>;
/* 5.0 §5: сцена с несколькими участниками (ИИ-режим). */
export interface MultiSetup {
  situation: string;
  goal: string;
  participants: Participant[];
}
export function multiScenario(setup: MultiSetup): Scenario {
  const seed = seedById("family-favor");
  const people = setup.participants.filter((p) => p.name.trim()).slice(0, 3);
  seed.id = "mode-multi";
  seed.title = `Разговор: ${people.map((p) => p.name).join(", ")}`;
  seed.role = clean(people.map((p) => `${p.name} (${p.role})`).join(", "), 120);
  if (setup.situation.trim()) seed.context = clean(setup.situation, 1500);
  if (setup.goal.trim()) seed.goal = clean(setup.goal);
  const fields: Record<string, string> = { mode: "multi" };
  people.forEach((p, i) => (fields[`p${i + 1}`] = packParticipant(p)));
  return buildScenario(seed, { tag: "Несколько участников", setup: fields });
}
export function partnerScenario(setup: PartnerSetup): { scenario: Scenario; branch: Branch } {
  const seed = seedById(partnerTypes[setup.type]);
  const reaction = partnerReactions[setup.reaction] ?? partnerReactions["Не соглашается"];
  seed.id = `mode-partner-${seed.id}`;
  seed.title = `Партнёр: ${setup.type.toLowerCase()}`;
  seed.persona = reaction.persona;
  seed.goal = clean(`${setup.goal}. ${seed.goal}`);
  if (setup.details?.trim())
    seed.context = clean(`${seed.context} Ваши обстоятельства: ${setup.details}`, 1500);
  const parts = [
    setup.cause?.trim() && `Причина ссоры: ${setup.cause.trim()}.`,
    setup.myView?.trim() && `Позиция пользователя: ${setup.myView.trim()}.`,
    setup.theirView?.trim() && `Известная пользователю позиция партнёра: ${setup.theirView.trim()}.`,
  ].filter(Boolean);
  if (parts.length) seed.context = clean(`${parts.join(" ")} ${seed.context}`, 1500);
  const history = (setup.before ?? "")
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3)
    .slice(0, 6);
  return {
    scenario: buildScenario(seed, {
      tag: "Режим «Партнёр»",
      ...(setup.theirView?.trim() ? { counterpartGoal: clean(setup.theirView, 500) } : {}),
      ...(history.length ? { memory: history.map((h) => clean(h, 300)) } : {}),
      ...(setup.style ? { skillsFocus: [...conflictStyles[setup.style]] } : {}),
      setup: {
        mode: "partner",
        type: setup.type,
        reaction: setup.reaction,
        goal: setup.goal,
        ...(setup.fears?.trim() ? { fears: clean(setup.fears, 400) } : {}),
        ...(setup.style ? { style: setup.style } : {}),
      },
    }),
    branch: reaction.branch,
  };
}

/* ------------------------------------------------------------------ */
/* Врач                                                                 */
/* ------------------------------------------------------------------ */

export const doctorReasons: Record<string, string> = {
  "Непонятный диагноз": "doctor-explain-diagnosis",
  "Непонятное лечение": "doctor-explain-treatment",
  "Побочные эффекты": "doctor-side-effects",
  "Неудобная схема лечения": "doctor-revise-scheme",
  "Лечение не помогает": "doctor-ineffective-therapy",
  "Нужно направление к специалисту": "doctor-referral",
  "Нужны обследования": "doctor-extra-tests",
  "Хочу второе мнение": "doctor-second-opinion",
  "Сомневаюсь, продолжать ли лечение": "doctor-stop-treatment-talk",
  "Альтернативные методы": "doctor-alternatives",
  "Результаты анализов": "doctor-test-results",
  "Хроническая боль": "doctor-chronic-pain",
  "Тревожные симптомы": "doctor-alarming-symptoms",
  "Медицинские риски": "doctor-medical-risks",
  "Лекарственные взаимодействия": "doctor-drug-interactions",
  "Употребление веществ": "doctor-substance-use",
  "Поддерживающая терапия": "doctor-maintenance-therapy",
  "Пересмотр дозы на поддерживающей терапии": "doctor-ost-dose-review",
  "Изменение дозировки": "doctor-dose-change",
  "Симптомы отмены": "doctor-withdrawal-symptoms",
  "Ухудшение эмоционального состояния": "doctor-psychiatrist-worse",
  "Страх побочных эффектов": "doctor-psych-side-effects-fear",
  "Копия документов": "doctor-medical-records",
  "Несогласие с заключением": "doctor-disagree-conclusion",
  "Жалоба на качество помощи": "doctor-quality-complaint",
  "Нарушение приватности": "doctor-privacy-breach",
};
export const specialties = [
  "Терапевт",
  "Кардиолог",
  "Невролог",
  "Эндокринолог",
  "Гастроэнтеролог",
  "Психиатр",
  "Психотерапевт",
  "Гинеколог",
  "Уролог",
  "Хирург",
  "Онколог",
  "Ревматолог",
  "Нарколог",
  "Другой специалист",
];
export interface DoctorSetup {
  specialty: string;
  reason: string;
  complaint: string;
  wants: string;
  questions: string[];
  /** 3.0 §16: симптомы с длительностью и опасения (необязательные). */
  symptoms?: string;
  concerns?: string;
  /** 1 — легко говорить, 5 — очень трудно. */
  hardness: number;
}
export function doctorScenario(setup: DoctorSetup): Scenario {
  const seed = seedById(doctorReasons[setup.reason] ?? "doctor-explain-diagnosis");
  seed.id = `mode-doctor-${seed.id}`;
  seed.title = `Приём: ${setup.reason.toLowerCase()}`;
  seed.role = clean(setup.specialty || seed.role, 100);
  if (setup.complaint.trim())
    seed.context = clean(`${seed.context} Основная жалоба: ${setup.complaint}`, 1500);
  if (setup.wants.trim()) seed.goal = clean(setup.wants);
  return buildScenario(seed, {
    tag: "Режим «Врач»",
    safety: "medical",
    setup: {
      mode: "doctor",
      specialty: setup.specialty,
      reason: setup.reason,
      complaint: clean(setup.complaint, 600),
      wants: clean(setup.wants, 600),
      questions: clean(setup.questions.join(" | "), 600),
      ...(setup.symptoms?.trim() ? { symptoms: clean(setup.symptoms, 600) } : {}),
      ...(setup.concerns?.trim() ? { concerns: clean(setup.concerns, 600) } : {}),
    },
  });
}
/** Уровень по субъективной трудности темы: чем труднее говорить, тем мягче начало. */
export const levelForHardness = (h: number) =>
  h >= 5 ? "easy" : h >= 4 ? "easy" : h >= 3 ? "medium" : h >= 2 ? "emotional" : "hard";

const stems = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .replace(/ё/g, "е")
      .split(/[^a-zа-я0-9]+/)
      .filter((w) => w.length >= 4)
      .map((w) => w.slice(0, 5)),
  );
/** Вопрос считается заданным, если в одной реплике есть больше половины его ключевых основ. */
export function questionAsked(question: string, messages: Message[]): boolean {
  const key = stems(question);
  if (!key.size) return false;
  return messages
    .filter((m) => m.role === "user")
    .some((m) => {
      const words = stems(m.content);
      let hit = 0;
      for (const k of key) if (words.has(k)) hit++;
      return hit / key.size >= 0.5;
    });
}
export function doctorMemo(
  setup: DoctorSetup,
  messages: Message[],
  scenario: Scenario,
  checked: Record<string, boolean> = {},
): string {
  const report = analyzeConversation(messages, scenario);
  const asked = setup.questions.map((q) => ({
    q,
    done: checked[q] ?? questionAsked(q, messages),
  }));
  const lines = [
    "ПАМЯТКА НА ПРИЁМ",
    `Специалист: ${setup.specialty || "—"}`,
    `Причина обращения: ${setup.reason}`,
    "",
    "Что рассказать:",
    `• Основная жалоба: ${setup.complaint || "—"}`,
    `• Симптомы и сколько длятся: ${setup.symptoms?.trim() || "когда началось, как часто, что усиливает и что облегчает"}`,
    ...(setup.concerns?.trim() ? [`• Что меня беспокоит: ${setup.concerns}`] : []),
    "• Какие препараты и добавки принимаю сейчас (список с дозами).",
    "",
    `Что хочу получить: ${setup.wants || "—"}`,
    "",
    "Мои вопросы:",
    ...(asked.length
      ? asked.map((a) => `${a.done ? "✓" : "☐"} ${a.q}`)
      : ["☐ (вопросы не добавлены)"]),
    "",
    "Не забыть уточнить:",
    "☐ Что делать, если станет хуже до следующего приёма, и куда обращаться.",
    "☐ Попросить записать назначения и их цель.",
    "",
    "Формулировки, которые помогли на репетиции:",
    ...(report.helped.slice(0, 3).map((h) => `• «${h.quote}»`) || []),
    ...(report.helped.length ? [] : ["• (пока нет — попробуйте ещё раз)"]),
    "",
    "Памятка составлена по тренировке общения и не является медицинской рекомендацией. Решения о лечении принимаются вместе с врачом.",
  ];
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* Начальник                                                            */
/* ------------------------------------------------------------------ */

export const bossSubjects: Record<string, string> = {
  "Повышение зарплаты": "salary",
  "Пересмотр оплаты по рынку": "salary-justify",
  "Повышение в должности": "work-promotion",
  "Изменение графика": "schedule",
  "Удалённая работа": "work-remote",
  "Перегрузка задачами": "work-overload",
  "Перенос дедлайна": "work-deadline-revision",
  "Отпуск": "work-vacation",
  "Дополнительные ресурсы": "work-more-resources",
};
export const bossTypes: Record<string, PersonaId> = {
  "Строгий": "strict-boss",
  "Занятый": "busy-specialist",
  "Рациональный": "rational",
  "Пассивно-агрессивный": "passive-aggressive",
  "Доброжелательный, но несогласный": "kind-disagreeing",
  "Избегающий решений": "avoidant",
};
export const bossTactics: Record<string, { node: keyof Seed | "withdraw"; text: string }> = {
  "Отказывает": { node: "pressure", text: "Нет. Сейчас я не готов это обсуждать." },
  "Нет бюджета": { node: "objection", text: "Бюджет на этот год утверждён, свободных денег нет." },
  "Критикует производительность": { node: "guilt", text: "Давайте честно: в последнем квартале у вас были просадки по срокам." },
  "Откладывает решение": { node: "withdraw", text: "Давайте вернёмся к этому после закрытия квартала. Сейчас не время." },
  "Предлагает альтернативу": { node: "partial", text: "Вместо этого могу предложить обучение за счёт компании и дополнительный выходной." },
  "Переводит на обязанности": { node: "memory", text: "Прежде чем говорить об этом, давайте обсудим, всё ли вы успеваете по своим обязанностям." },
  "Требует доказательств": { node: "twist", text: "Мне нужны цифры. Подготовьте подтверждение вашего вклада к следующей неделе." },
};
export interface BossSetup {
  position: string;
  bossType: string;
  subject: string;
  achievements: string;
  desired: string;
  minimum: string;
  concessions: string;
  risks: string;
  tactics: string[];
  /** 3.0 §17: доказательства и альтернативный план (необязательные). */
  evidence?: string;
  alternative?: string;
}
export function bossScenario(setup: BossSetup): Scenario {
  const seed = seedById(bossSubjects[setup.subject] ?? "salary");
  seed.id = `mode-boss-${seed.id}`;
  seed.title = `Переговоры: ${setup.subject.toLowerCase()}`;
  seed.persona = bossTypes[setup.bossType] ?? "strict-boss";
  if (setup.position.trim())
    seed.context = clean(`Ваша должность: ${setup.position}. ${seed.context}`, 1500);
  if (setup.desired.trim()) {
    seed.goal = clean(`Добиться: ${setup.desired}. Минимум: ${setup.minimum || "не задан"}.`);
    seed.firm = clean(`Я прошу: ${setup.desired}. Это обосновано моими результатами.`);
  }
  if (setup.achievements.trim()) seed.example = clean(`Мои результаты: ${setup.achievements}`);
  if (setup.minimum.trim())
    seed.compromise = clean(
      `Готов рассмотреть вариант: ${setup.minimum}${setup.concessions.trim() ? `. Со своей стороны могу предложить: ${setup.concessions}` : ""}.`,
    );
  let withdraw: string | undefined;
  for (const tactic of setup.tactics) {
    const t = bossTactics[tactic];
    if (!t) continue;
    if (t.node === "withdraw") withdraw = t.text;
    else (seed as unknown as Record<string, string>)[t.node] = t.text;
  }
  const scenario = buildScenario(seed, {
    tag: "Режим «Начальник»",
    setup: {
      mode: "boss",
      position: clean(setup.position, 200),
      subject: setup.subject,
      desired: clean(setup.desired, 300),
      minimum: clean(setup.minimum, 300),
      concessions: clean(setup.concessions, 300),
      risks: clean(setup.risks, 300),
      tactics: setup.tactics.join(", "),
      ...(setup.evidence?.trim() ? { evidence: clean(setup.evidence, 300) } : {}),
      ...(setup.alternative?.trim() ? { alternative: clean(setup.alternative, 300) } : {}),
    },
  });
  if (withdraw) scenario.nodes.withdraw.text = withdraw;
  return scenario;
}
export function negotiationPlan(setup: BossSetup, messages: Message[], scenario: Scenario): string {
  const report = analyzeConversation(messages, scenario);
  const objections = messages
    .filter((m) => m.role === "assistant" && ["guilt", "pressure", "objection", "twist", "memory", "withdraw"].includes(m.nodeId ?? ""))
    .map((m) => m.content);
  return [
    "ПЛАН РЕАЛЬНЫХ ПЕРЕГОВОРОВ",
    `Тема: ${setup.subject}${setup.position ? ` · должность: ${setup.position}` : ""}`,
    "",
    `1. Желаемый результат: ${setup.desired || "—"}`,
    `2. Минимально приемлемый результат: ${setup.minimum || "—"}`,
    `3. Аргументы и факты: ${setup.achievements || "—"}`,
    `   Доказательства: ${setup.evidence?.trim() || "— (цифры, письма, отзывы, ссылки на результаты)"}`,
    `4. Возможные уступки с моей стороны: ${setup.concessions || "—"}`,
    `5. Риски и ограничения: ${setup.risks || "—"}`,
    `   Альтернатива, если не договоримся: ${setup.alternative?.trim() || "— (подумайте заранее, что будете делать)"}`,
    "",
    "6. Возражения, которые прозвучали на репетиции:",
    ...(objections.length ? [...new Set(objections)].slice(0, 5).map((o) => `   • ${o}`) : ["   • (не прозвучали — попробуйте уровень сложнее)"]),
    "",
    "7. Опорные фразы:",
    ...report.improved.map((p) => `   • «${p}»`),
    "",
    "8. Если решение откладывают: попросить конкретную дату следующей встречи и критерии, по которым будет принято решение.",
    "9. После встречи: письменно зафиксировать договорённости в коротком письме.",
    "",
    `Итог репетиции: ${report.achieved}. Симуляция не прогнозирует поведение реального руководителя.`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Финансовый разговор                                                  */
/* ------------------------------------------------------------------ */

export const financeSubjects: Record<string, string> = {
  "Вернуть долг": "debt",
  "Отказать в займе": "lend-money",
  "Совместные расходы с партнёром": "partner-shared-expenses",
  "Деньги после расставания": "partner-money-after-breakup",
  "Финансовые ожидания родителей": "family-parents-finance",
  "Деньги взрослому ребёнку": "kids-adult-child-money",
  "Оплата выполненной работы": "biz-stage-payment",
  "Предоплата от клиента": "biz-prepayment",
  "Возмещение за сломанную вещь": "friend-broke-item",
  "Возврат денег за услугу": "refund",
};
export interface FinanceSetup {
  subject: string;
  amount: string;
  deadline: string;
  desired: string;
  minimum: string;
  facts: string;
}
export function financeScenario(setup: FinanceSetup): Scenario {
  const seed = seedById(financeSubjects[setup.subject] ?? "debt");
  seed.id = `mode-finance-${seed.id}`;
  seed.title = `Деньги: ${setup.subject.toLowerCase()}`;
  const money = [setup.amount && `Сумма: ${setup.amount}.`, setup.deadline && `Срок: ${setup.deadline}.`]
    .filter(Boolean)
    .join(" ");
  if (money) seed.context = clean(`${seed.context} ${money}`, 1500);
  if (setup.desired.trim()) {
    seed.goal = clean(`Добиться: ${setup.desired}.${setup.minimum ? ` Минимум: ${setup.minimum}.` : ""}`);
    seed.firm = clean(`Я прошу: ${setup.desired}.${setup.deadline ? ` Срок — ${setup.deadline}.` : ""}`);
  }
  if (setup.facts.trim()) seed.example = clean(setup.facts);
  if (setup.minimum.trim()) seed.compromise = clean(`Готов(а) рассмотреть вариант: ${setup.minimum}.`);
  return buildScenario(seed, {
    tag: "Режим «Финансы»",
    setup: {
      mode: "finance",
      subject: setup.subject,
      amount: clean(setup.amount, 100),
      deadline: clean(setup.deadline, 100),
      desired: clean(setup.desired, 300),
      minimum: clean(setup.minimum, 300),
    },
  });
}
export function financePlan(setup: FinanceSetup, messages: Message[], scenario: Scenario): string {
  const report = analyzeConversation(messages, scenario);
  const objections = messages
    .filter(
      (m) =>
        m.role === "assistant" &&
        ["guilt", "pressure", "objection", "memory", "ultimatum", "doubt", "deflect"].includes(m.nodeId ?? ""),
    )
    .map((m) => m.content);
  return [
    "ПЛАН ФИНАНСОВОГО РАЗГОВОРА",
    `Тема: ${setup.subject}`,
    `Сумма: ${setup.amount || "—"} · срок: ${setup.deadline || "—"}`,
    "",
    `1. Чего хочу добиться: ${setup.desired || "—"}`,
    `2. Минимально приемлемо: ${setup.minimum || "—"}`,
    `3. Факты и договорённости: ${setup.facts || "—"}`,
    "",
    "4. Что может сказать собеседник (прозвучало на репетиции):",
    ...(objections.length
      ? [...new Set(objections)].slice(0, 5).map((o) => `   • ${o}`)
      : ["   • (возражений не было — попробуйте уровень сложнее)"]),
    "",
    "5. Опорные фразы:",
    ...report.improved.map((p) => `   • «${p}»`),
    "",
    "6. Обязательно зафиксировать письменно: сумму, даты платежей и способ перевода.",
    "7. Свой бюджет обсуждать не обязательно — достаточно своей позиции.",
    "",
    `Итог репетиции: ${report.achieved}. Симуляция не прогнозирует поведение реального человека.`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* «Сказать нет» — отказ в собственной просьбе пользователя             */
/* ------------------------------------------------------------------ */

export const refusalAskers: Record<string, { role: string; formal: boolean; category: Seed["category"] }> = {
  "Друг или подруга": { role: "Друг", formal: false, category: "Друзья и соседи" },
  "Родственник": { role: "Родственник", formal: false, category: "Семья и родственники" },
  "Партнёр": { role: "Партнёр", formal: false, category: "Романтические отношения" },
  "Коллега": { role: "Коллега", formal: false, category: "Работа и карьера" },
  "Руководитель": { role: "Руководитель", formal: true, category: "Работа и карьера" },
  "Клиент": { role: "Клиент", formal: true, category: "Бизнес и фриланс" },
  "Знакомый": { role: "Знакомый", formal: false, category: "Просьбы, отказы и границы" },
  "Сосед": { role: "Сосед", formal: true, category: "Друзья и соседи" },
};
export interface RefusalSetup {
  asker: string;
  /** Что просят — в неопределённой форме: «одолжить машину на выходные». */
  request: string;
  /** 1 — мягко, 5 — очень настойчиво. */
  pushiness: number;
  alternative: string;
  privateReasons: boolean;
}
const pushPersona = (n: number): PersonaId =>
  n <= 1 ? "kind-disagreeing" : n === 2 ? "insecure" : n === 3 ? "guilt-tripper" : "persistent";
export const levelForPushiness = (n: number) =>
  (["easy", "medium", "emotional", "hard", "extreme"] as const)[Math.max(0, Math.min(4, n - 1))];
export function refusalScenario(setup: RefusalSetup): Scenario {
  const who = refusalAskers[setup.asker] ?? refusalAskers["Знакомый"];
  const ask = clean(setup.request.replace(/[.?!]+$/, ""), 160) || "помочь с делом";
  const t = (informal: string, polite: string) => (who.formal ? polite : informal);
  const alt = setup.alternative.trim();
  const seed: Seed = {
    id: "mode-refusal",
    title: `Сказать «нет»: ${ask}`.slice(0, 100),
    category: who.category,
    role: who.role,
    persona: pushPersona(setup.pushiness),
    context: clean(
      `${who.role} просит вас: ${ask}. Вы не хотите или не можете соглашаться.${setup.privateReasons ? " Объяснять личные причины вы не хотите." : ""}`,
      1500,
    ),
    goal: clean(
      `Спокойно отказать${setup.privateReasons ? " без объяснения личных причин" : ""}${alt ? ` и при желании предложить: ${alt}` : ""}.`,
    ),
    counterpartGoal: clean(`Добиться согласия: ${ask}.`),
    opening: t(`Слушай, у меня к тебе просьба. Можешь ${ask}?`, `У меня к вам просьба. Могли бы вы ${ask}?`),
    openings: [
      `Нет, я не смогу ${ask}.`,
      t(`Понимаю, что тебе это важно. И всё же я не смогу ${ask}.`, `Понимаю, что для вас это важно. И всё же я не смогу ${ask}.`),
      t("Ой… ну… я бы, конечно… просто сейчас… не знаю… может, потом…", "Ой… ну… я бы, конечно… просто сейчас… не знаю… может, позже…"),
    ],
    calm: t("Ладно, понимаю. Спрошу кого-нибудь ещё.", "Хорошо, понимаю. Поищу другой вариант."),
    guilt: t(
      "Я думал(а), на тебя можно положиться. Я бы для тебя это сделал(а).",
      "Я рассчитывал(а) на вас. Мне казалось, мы хорошо сработались.",
    ),
    pressure: t("Ну пожалуйста! Это же совсем несложно. Ты же можешь.", "Это ненадолго и несложно. Я очень прошу."),
    example: setup.privateReasons
      ? "Я уже решил(а). Причины личные, и я не буду их обсуждать."
      : "Я уже решил(а): у меня на это нет ни времени, ни сил.",
    hidden: t(
      "Если честно, я в отчаянии и не знаю, кого ещё просить.",
      "Если честно, у меня горят сроки, и я не знаю, к кому ещё обратиться.",
    ),
    objection: t("Тебе это ничего не стоит, а для меня это очень важно.", "Для вас это мелочь, а для меня — серьёзный вопрос."),
    memory: t("Я тебе тоже помогал(а), когда тебе было нужно.", "Я в своё время тоже шёл(шла) вам навстречу."),
    twist: t("Ладно, а если только наполовину? Или в другой день?", "Хорошо, а если частично или в другой срок?"),
    twistType: "counter-condition",
    partial: t(
      "Хорошо, не надо всё. Может, хотя бы подскажешь, к кому обратиться?",
      "Хорошо. Может, хотя бы подскажете, к кому обратиться?",
    ),
    firm: `Мой ответ — нет. Я не смогу ${ask}.`,
    compromise: alt
      ? `Вместо этого могу ${alt}.`
      : t("Помочь с этим я не смогу, но желаю тебе найти решение.", "Помочь с этим я не смогу, но желаю вам найти решение."),
    close: t("Надеюсь, ты найдёшь решение. Давай на этом закончим.", "Надеюсь, вы найдёте решение. Давайте на этом закончим."),
    formal: who.formal,
  };
  return buildScenario(seed, {
    tag: "Режим «Сказать нет»",
    setup: { mode: "refusal", asker: setup.asker, request: ask, alternative: clean(alt, 200) },
  });
}
