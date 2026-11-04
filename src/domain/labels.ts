import type { Difficulty } from "../../shared/types";

export const difficultyLabels: Record<Difficulty, string> = {
  easy: "1 · Подготовка",
  medium: "2 · Обычный разговор",
  emotional: "3 · Эмоциональный",
  hard: "4 · Сложные переговоры",
  extreme: "5 · Максимальная сложность",
};
export const difficultyHints: Record<Difficulty, string> = {
  easy: "Доброжелательный собеседник, простые реплики и подсказки.",
  medium: "Небольшие возражения и уточняющие вопросы.",
  emotional: "Обида, недовольство, сомнения, непонимание.",
  hard: "Повторное давление, противоречия, смена аргументов, уход от темы.",
  extreme: "Нелинейный разговор с поворотами и конфликтующими интересами. Жёстко, но без карикатурности.",
};
export const branchLabels: Record<string, string> = {
  auto: "По состоянию собеседника",
  calm: "Спокойное принятие",
  guilt: "Давление чувством вины",
  pressure: "Настойчивое давление",
  clarify: "Просит конкретики",
  objection: "Новый аргумент",
  memory: "Вспоминает прошлое",
  withdraw: "Замыкается",
  escalate: "Отвечает резко",
  partial: "Частично соглашается",
  deflect: "Уходит от темы",
  ultimatum: "Ставит ультиматум",
  warm: "Смягчается",
  doubt: "Проверяет на прочность",
};
