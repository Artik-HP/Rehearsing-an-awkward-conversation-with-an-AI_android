import type { SimState } from "./types.js";
export interface CharacterEmotion {
  irritation: number;
  trust: number;
  hurt: number;
  interest: number;
  listening: number;
  defensiveness: number;
  negotiation: number;
  fatigue: number;
  tension: number;
}
export const emotionLabels: Record<keyof CharacterEmotion, string> = {
  irritation: "Раздражение",
  trust: "Доверие",
  hurt: "Обида",
  interest: "Интерес",
  listening: "Готовность слушать",
  defensiveness: "Защитная позиция",
  negotiation: "Готовность договариваться",
  fatigue: "Усталость",
  tension: "Напряжение",
};
const bounded = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
/** Explainable derived state of the game character; it is never an estimate of the user's emotions. */
export function emotionalState(
  state: SimState,
  turn: number,
): CharacterEmotion {
  return {
    irritation: state.irritation,
    trust: state.trust,
    hurt: bounded((state.threat + 100 - state.trust) / 2),
    interest: state.interest,
    listening: state.openness,
    defensiveness: state.threat,
    negotiation: bounded(
      (state.openness + state.trust + 100 - state.irritation) / 3,
    ),
    fatigue: bounded((100 - state.engagement) / 2 + turn * 2),
    tension: bounded((state.irritation + state.threat) / 2),
  };
}
