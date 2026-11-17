import { difficulties } from "../../shared/types";
import type { CoachStyle, Difficulty } from "../../shared/types";
import type { AudioQuality } from "./audio";
import {
  modeFromDifficulty,
  trainingModes,
} from "../../shared/difficulty-controller";
import type { TrainingMode } from "../../shared/difficulty-controller";
export interface Preferences {
  theme: "light" | "dark";
  privateMode: boolean;
  quality: AudioQuality;
  coachStyle: CoachStyle;
  model: string;
  /* --- версия 2 --- */
  difficulty: Difficulty;
  /** Показывать готовые фразы. Выключено — режим «без подсказок». */
  hints: boolean;
  /** Показывать словесное описание внутреннего состояния собеседника. */
  showState: boolean;
  /** Разрешить неожиданные повороты (уровни 3–5 и ИИ). */
  twists: boolean;
  /** Озвучивать реплики собеседника локальным голосом. */
  voiceReplies: boolean;
  /** После озвучивания автоматически слушать ответ (только локальное распознавание). */
  handsFree: boolean;
  /** В режиме без рук можно отдельно подтвердить распознанную реплику голосом. Ключ сохранён для совместимости. */
  autoSend: boolean;
  speechRate: number;
  /** Короткая пауза «вдох-выдох» перед каждым ответом. */
  pauseBeforeReply: boolean;
  /** Открывать репетиции сразу в режиме живого ИИ-собеседника. */
  preferAI: boolean;
  trainingMode: TrainingMode;
  scenarioMemoryEnabled: boolean;
  /** 4.0 §7: срок хранения попыток и записей в днях; 0 — бессрочно (по умолчанию). */
  retentionDays: RetentionDays;
  /** 4.0 §15: персональные рекомендации на странице прогресса. */
  personalized: boolean;
}
export const retentionOptions = [0, 365, 90, 30, 7] as const;
export type RetentionDays = (typeof retentionOptions)[number];
export const defaults: Preferences = {
  theme: "light",
  privateMode: false,
  quality: "standard",
  coachStyle: "supportive",
  model: "",
  difficulty: "medium",
  hints: true,
  showState: true,
  twists: true,
  voiceReplies: false,
  handsFree: false,
  autoSend: false,
  speechRate: 1,
  pauseBeforeReply: false,
  preferAI: false,
  trainingMode: "normal",
  scenarioMemoryEnabled: false,
  retentionDays: 0,
  personalized: true,
};
const bool = (v: unknown, fallback: boolean) =>
  typeof v === "boolean" ? v : fallback;
export function readPreferences(): Preferences {
  try {
    const value = JSON.parse(
      localStorage.getItem("rehearsal-settings") ?? "{}",
    );
    return {
      theme: value.theme === "dark" ? "dark" : "light",
      privateMode: value.privateMode === true,
      quality: value.quality === "high" ? "high" : "standard",
      coachStyle: ["supportive", "neutral", "strict"].includes(value.coachStyle)
        ? value.coachStyle
        : "supportive",
      model: typeof value.model === "string" ? value.model.slice(0, 150) : "",
      difficulty: (difficulties as readonly string[]).includes(value.difficulty)
        ? value.difficulty
        : defaults.difficulty,
      hints: bool(value.hints, defaults.hints),
      showState: bool(value.showState, defaults.showState),
      twists: bool(value.twists, defaults.twists),
      voiceReplies: bool(value.voiceReplies, defaults.voiceReplies),
      handsFree: bool(value.handsFree, defaults.handsFree),
      autoSend: bool(value.autoSend, defaults.autoSend),
      speechRate:
        typeof value.speechRate === "number" &&
        value.speechRate >= 0.6 &&
        value.speechRate <= 1.6
          ? value.speechRate
          : 1,
      pauseBeforeReply: bool(value.pauseBeforeReply, defaults.pauseBeforeReply),
      preferAI: bool(value.preferAI, defaults.preferAI),
      trainingMode: trainingModes.includes(value.trainingMode)
        ? value.trainingMode
        : modeFromDifficulty(
            (difficulties as readonly string[]).includes(value.difficulty)
              ? value.difficulty
              : defaults.difficulty,
          ),
      scenarioMemoryEnabled: value.scenarioMemoryEnabled === true,
      retentionDays: (retentionOptions as readonly number[]).includes(value.retentionDays)
        ? value.retentionDays
        : 0,
      personalized: bool(value.personalized, true),
    };
  } catch {
    return { ...defaults };
  }
}
