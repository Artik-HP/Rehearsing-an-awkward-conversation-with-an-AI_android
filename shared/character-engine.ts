import { personaById } from "./simulation.js";
import type { PersonaId, Scenario } from "./types.js";
export interface CharacterProfile {
  characterId: PersonaId;
  relationship: string;
  communicationStyle: string;
  emotionalReactivity: number;
  trust: number;
  patience: number;
  assertiveness: number;
  conflictHistory: string[];
  currentGoal: string;
  hiddenConcerns: string[];
  boundaries: string[];
  memoryScope: "current_scenario";
}
/** All numbers describe a fictional counterpart; no user profile is inferred or stored. */
export function characterFor(
  scenario: Scenario,
  id: PersonaId = scenario.persona ?? "rational",
): CharacterProfile {
  const p = personaById(id);
  return {
    characterId: id,
    relationship: scenario.role,
    communicationStyle: p.behavior,
    emotionalReactivity: (p.baseline.irritation ?? 20) / 100,
    trust: (p.baseline.trust ?? 50) / 100,
    patience: 1 - (p.baseline.irritation ?? 20) / 100,
    assertiveness: (p.baseline.certainty ?? 50) / 100,
    conflictHistory: [...(scenario.memory ?? [])],
    currentGoal:
      scenario.counterpartGoal ?? "Понять ситуацию и сохранить свои интересы.",
    hiddenConcerns: [...(scenario.hiddenInterests ?? [])],
    boundaries: [
      "Без унижений и угроз",
      "Согласие другого человека не заменяется давлением",
      "Можно прекратить разговор",
    ],
    memoryScope: "current_scenario",
  };
}
