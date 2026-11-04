/**
 * Специализированные режимы: «Тяжёлый разговор с партнёром», «Разговор с врачом»,
 * «Переговоры с начальником». Каждый режим берёт авторское семя подходящего
 * сценария, подставляет параметры пользователя и строит граф тем же построителем.
 */
import seeds from "../data/seeds.json";
import { buildScenario } from "../../shared/graph";
import type { Seed } from "../../shared/graph";
import type { Branch, Message, PersonaId, Scenario } from "../../shared/types";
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
  return {
    scenario: buildScenario(seed, {
      tag: "Режим «Партнёр»",
      setup: { mode: "partner", type: setup.type, reaction: setup.reaction, goal: setup.goal },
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
    "• Когда началось, как часто, что усиливает и что облегчает.",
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
    `4. Возможные уступки с моей стороны: ${setup.concessions || "—"}`,
    `5. Риски и ограничения: ${setup.risks || "—"}`,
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
