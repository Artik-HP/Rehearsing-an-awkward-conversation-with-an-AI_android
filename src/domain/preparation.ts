export interface Preparation {
  situation: string;
  role: string;
  fact: string;
  goal: string;
  boundary: string;
  question: string;
  pause: string;
}
export const emptyPreparation: Preparation = {
  situation: "",
  role: "",
  fact: "",
  goal: "",
  boundary: "",
  question: "",
  pause: "Сейчас мне нужна пауза. Давай вернёмся к разговору позже.",
};
export const preparationSteps: Record<2 | 5 | 10, string[]> = {
  2: [
    "Назовите один наблюдаемый факт без оценки личности.",
    "Выберите одну конкретную просьбу.",
    "Подготовьте право на паузу.",
  ],
  5: [
    "Отделите событие от предположений.",
    "Сформулируйте достижимую цель.",
    "Назовите свою границу.",
    "Придумайте вопрос о позиции собеседника.",
    "Прочитайте первую фразу вслух.",
  ],
  10: [
    "Коротко опишите обстоятельства.",
    "Вспомните один точный пример.",
    "Отделите факт от догадки о мотивах.",
    "Выберите основной результат.",
    "Определите допустимый компромисс.",
    "Назовите свою границу.",
    "Подготовьте уточняющий вопрос.",
    "Продумайте спокойную паузу.",
    "Проверьте, что просьба не требует чужого согласия силой.",
    "Порепетируйте начало разговора.",
  ],
};
export function preparationOpening(value: Preparation): string {
  return [
    value.fact.trim()
      ? `Когда ${value.fact.trim().replace(/[.!?]+$/, "")}, мне важно это обсудить.`
      : "",
    value.goal.trim()
      ? `Моя просьба: ${value.goal.trim().replace(/[.!?]+$/, "")}.`
      : "",
    value.question.trim(),
  ]
    .filter(Boolean)
    .join(" ");
}
export function preparationPlan(value: Preparation): string {
  return [
    ["Ситуация", value.situation],
    ["Собеседник", value.role],
    ["Наблюдаемый факт", value.fact],
    ["Моя цель", value.goal],
    ["Моя граница", value.boundary],
    ["Что уточнить", value.question],
    ["Фраза для паузы", value.pause],
    ["Первая фраза", preparationOpening(value)],
  ]
    .filter(([, text]) => text.trim())
    .map(([label, text]) => `${label}: ${text.trim()}`)
    .join("\n\n");
}
