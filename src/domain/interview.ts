/**
 * MASTER PROMPT 6.0 §10–18: тренажёр собеседований, в том числе без диплома.
 * Правила честности: опыт не выдумывается, работодатель может отказать
 * (особенно если диплом или допуск обязательны), трудоустройство не обещается.
 * Регулируемые профессии с обязательным образованием или лицензией
 * объясняются как ограничение, а не обходятся.
 */
import { makeCustomScenario } from "./engine";
import type { PersonaId, Scenario } from "../../shared/types";

export const positions = [
  "Программист",
  "Frontend Developer",
  "Backend Developer",
  "Разработчик Telegram-ботов",
  "Специалист по Excel",
  "Специалист по автоматизации",
  "AI Developer",
  "Системный администратор",
  "Менеджер",
  "Другая профессия",
] as const;
export const experienceOptions = [
  "Учебные проекты",
  "Личные проекты",
  "Реальные заказы",
  "Фриланс",
  "Работа без официального оформления",
  "Коммерческий опыт",
  "Практика без трудового стажа",
] as const;
export const educationOptions = [
  "Нет высшего образования",
  "Неоконченное высшее",
  "Среднее образование",
  "Диплом по другой специальности",
  "Самостоятельное обучение",
  "Онлайн-курсы",
  "Профессиональные сертификаты",
] as const;
export const wantOptions = [
  "Получить приглашение на собеседование",
  "Убедительно представить свои навыки",
  "Договориться о практической проверке",
  "Получить предложение работы",
  "Обсудить зарплату",
  "Найти подходящую начальную должность",
] as const;
export const employerOptions: Record<string, PersonaId> = {
  Доброжелательный: "supportive-boss",
  Обычный: "hr-recruiter",
  Строгий: "strict-boss",
  Скептичный: "distrustful",
  "Очень требовательный": "tech-interviewer",
  Адаптивный: "fair-critic",
};
/** 6.0 §12: роли интервьюера и что каждая проверяет. */
export const interviewers: Record<string, { persona: PersonaId; checks: string }> = {
  "HR-рекрутер": { persona: "hr-recruiter", checks: "диплом и стаж по требованиям вакансии, мотивацию, ожидания по зарплате, коммуникацию" },
  "Руководитель отдела": { persona: "strict-boss", checks: "как кандидат решит задачи отдела, ответственность, сроки" },
  "Технический специалист": { persona: "tech-interviewer", checks: "конкретные технические знания уточняющими вопросами" },
  "Team Lead": { persona: "tech-interviewer", checks: "код, отладку, работу в команде, ревью" },
  CTO: { persona: "argumentative", checks: "архитектурное мышление, выбор технологий и компромиссы" },
  "Владелец небольшой компании": { persona: "small-business-owner", checks: "конкретный результат, деньги, ответственность" },
  "Руководитель стартапа": { persona: "outgoing", checks: "скорость, самостоятельность, готовность учиться" },
  "Строгий корпоративный рекрутер": { persona: "persistent", checks: "формальные требования, документы, процедуры" },
  "Заказчик-фрилансер": { persona: "demanding-client", checks: "сроки, цену, примеры похожих работ" },
  "Скептичный работодатель": { persona: "distrustful", checks: "доказательства каждого утверждения" },
};
export type InterviewKind = "standard" | "strict" | "technical" | "portfolio";
export const techLevels = ["Junior", "Middle", "Practical"] as const;
export const techTopics = [
  "JavaScript", "Node.js", "TypeScript", "React", "REST API", "Git и GitHub", "SQL и PostgreSQL", "VPS и Linux",
  "Telegram Bot API", "Excel/CSV автоматизация", "AI API и OpenRouter", "Docker", "Развёртывание", "Основы безопасности", "Тестирование",
] as const;
/** 6.0 §14: вопросы защиты портфолио. */
export const portfolioQuestions = [
  "Почему выбрали именно эту технологию?",
  "Какие проблемы возникали и как вы их решили?",
  "Как обеспечили безопасность?",
  "Какие альтернативы рассматривали?",
  "Как тестировали приложение?",
  "Что именно делали сами, а что — другие или готовые решения?",
  "Как исправляли ошибки после запуска?",
  "Как будете поддерживать проект дальше?",
];
export interface InterviewSetup {
  position: string;
  positionOther?: string;
  skills: string;
  experience: string[];
  education: string;
  want: string;
  employer: string;
  interviewer: string;
  kind: InterviewKind;
  techLevel?: (typeof techLevels)[number];
  topics?: string[];
  /** Обязателен ли диплом в вакансии (6.0 §15: работодатель может не менять решение). */
  diplomaRequired?: boolean;
  project?: { name: string; did: string; tech: string; problem: string; link: string; proofs: string; limits: string };
}
/** Регулируемые профессии, где образование или допуск обязательны по закону. */
export const regulated = /врач|медсестр|фельдшер|юрист|адвокат|нотариус|пилот|учитель|педагог|архитектор|инженер-строитель|электрик с допуском|аудитор/i;

/** Строгое интервью: часть вопросов меняется от попытки к попытке. */
export function pickFocus(pool: readonly string[], count: number, random = Math.random): string[] {
  const list = [...pool];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.slice(0, count);
}

export function interviewScenario(s: InterviewSetup, random = Math.random): { scenario?: Scenario; error?: string } {
  const position = s.position === "Другая профессия" ? (s.positionOther ?? "").trim() : s.position;
  if (!position) return { error: "Укажите должность." };
  if (s.skills.trim().length < 10) return { error: "Опишите, что вы умеете, хотя бы одним предложением." };
  const role = interviewers[s.interviewer] ?? interviewers["HR-рекрутер"];
  const persona = s.kind === "technical" ? "tech-interviewer" : (employerOptions[s.employer] ?? role.persona);
  const noDiploma = /нет высшего|неоконченное|среднее|самостоятельн|онлайн|сертификат|другой специальности/i.test(s.education);
  const focus =
    s.kind === "technical"
      ? pickFocus(s.topics?.length ? s.topics : techTopics, 3, random)
      : s.kind === "portfolio"
        ? pickFocus(portfolioQuestions, 4, random)
        : s.kind === "strict"
          ? pickFocus([...portfolioQuestions, "Почему вы ушли с прошлого места?", "Что будете делать, если не справитесь со сроком?", "Почему у вас нет диплома и как вы это компенсируете?"], 4, random)
          : [];
  const rules = [
    `Роль интервьюера: ${s.interviewer}. Он проверяет: ${role.checks}.`,
    noDiploma ? "У кандидата нет профильного диплома; интервьюер может спросить об этом и сомневаться." : "",
    s.diplomaRequired ? "В вакансии диплом указан как обязательный: интервьюер может не изменить решение, даже при сильных навыках." : "Диплом в вакансии желателен, но не обязателен.",
    regulated.test(position) ? "Это регулируемая профессия: без законного образования или допуска работать нельзя — интервьюер объясняет это ограничение." : "",
    "Интервьюер задаёт по одному вопросу, просит конкретику и доказательства, не принимает расплывчатые ответы, замечает противоречия. Может пригласить на следующий этап или отказать. Не обещает трудоустройство.",
    s.kind === "strict" ? "Строгое собеседование: без подсказок и похвалы, оценку не раскрывает до конца." : "",
    s.kind === "technical" ? `Техническое интервью уровня ${s.techLevel ?? "Junior"} по темам: ${focus.join(", ")}. Оценка без запуска кода — предварительная, интервьюер об этом говорит.` : "",
    s.kind === "portfolio" && s.project ? `Защита проекта «${s.project.name}». Вопросы: ${focus.join(" ")}` : "",
    "Кандидат не должен выдумывать опыт или документы; если он преувеличивает, интервьюер уточняет и замечает это.",
  ]
    .filter(Boolean)
    .join(" ");
  const context = [
    `Собеседование на должность «${position}».`,
    `Навыки кандидата: ${s.skills.trim()}.`,
    s.experience.length ? `Опыт: ${s.experience.join(", ")}.` : "",
    `Образование: ${s.education}.`,
    s.project ? `Проект: ${s.project.name}; сделал сам: ${s.project.did}; технологии: ${s.project.tech}; решённая проблема: ${s.project.problem}; ограничения: ${s.project.limits}.` : "",
    rules,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 2000);
  const base = makeCustomScenario(`Собеседование: ${position}`.slice(0, 100), context, s.want, s.interviewer, persona);
  const setup: Record<string, string> = {
    mode: "interview",
    kind: s.kind,
    position: position.slice(0, 120),
    interviewer: s.interviewer,
    education: s.education,
  };
  if (focus.length) setup.focus = focus.join(" | ").slice(0, 600);
  if (s.techLevel) setup.level = s.techLevel;
  if (s.diplomaRequired) setup.diploma = "обязателен";
  return { scenario: { ...base, category: "Работа и карьера", custom: true, tag: "Собеседование 6.0", setup } };
}
