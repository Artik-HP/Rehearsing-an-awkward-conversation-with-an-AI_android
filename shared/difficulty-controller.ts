import type { Difficulty, SimState } from "./types.js";
export const trainingModes = [
  "tutorial",
  "easy",
  "normal",
  "hard",
  "very-hard",
  "expert",
  "adaptive",
] as const;
export type TrainingMode = (typeof trainingModes)[number];
export interface TrainingProfile {
  label: string;
  difficulty: Difficulty;
  maxTurns: number;
  hints: boolean;
  twists: boolean;
  description: string;
}
export const trainingProfiles: Record<TrainingMode, TrainingProfile> = {
  tutorial: {
    label: "1 · Учебный",
    difficulty: "easy",
    maxTurns: 4,
    hints: true,
    twists: false,
    description: "Подсказки, короткие ответы и пауза в любой момент.",
  },
  easy: {
    label: "2 · Лёгкий",
    difficulty: "easy",
    maxTurns: 6,
    hints: true,
    twists: false,
    description: "Доброжелательный собеседник с небольшими возражениями.",
  },
  normal: {
    label: "3 · Обычный",
    difficulty: "medium",
    maxTurns: 10,
    hints: true,
    twists: true,
    description: "Реалистичное несовпадение интересов и уточняющие вопросы.",
  },
  hard: {
    label: "4 · Сложный",
    difficulty: "hard",
    maxTurns: 14,
    hints: true,
    twists: true,
    description: "Эмоции, недопонимание и повторные возражения без угроз.",
  },
  "very-hard": {
    label: "5 · Очень сложный",
    difficulty: "extreme",
    maxTurns: 18,
    hints: true,
    twists: true,
    description: "Несколько тем и настойчивое давление в безопасных пределах.",
  },
  expert: {
    label: "6 · Экспертный",
    difficulty: "extreme",
    maxTurns: 24,
    hints: false,
    twists: true,
    description:
      "Продолжительная беседа без готовых подсказок; пауза остаётся доступной.",
  },
  adaptive: {
    label: "7 · Адаптивный ИИ",
    difficulty: "medium",
    maxTurns: 18,
    hints: true,
    twists: true,
    description:
      "Сложность меняется по событиям текущей симуляции, без профиля личности.",
  },
};
export function modeFromDifficulty(value: Difficulty): TrainingMode {
  return value === "easy"
    ? "easy"
    : value === "medium"
      ? "normal"
      : value === "emotional"
        ? "hard"
        : value === "hard"
          ? "hard"
          : "very-hard";
}
export function adaptiveDifficulty(
  state: SimState,
  turn: number,
  previous: Difficulty,
): Difficulty {
  if (turn < 2 || turn % 3 !== 0) return previous;
  if (state.threat > 75 || state.irritation > 75) return "medium";
  if (state.openness > 65 && state.trust > 60)
    return previous === "medium"
      ? "hard"
      : previous === "hard"
        ? "extreme"
        : previous;
  return previous;
}
