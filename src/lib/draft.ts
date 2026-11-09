/**
 * 5.0 §14: черновик незавершённой репетиции — продолжение после закрытия
 * приложения. Хранится только на устройстве; не сохраняется в приватном
 * режиме и для чувствительных разговоров без отдельного согласия.
 */
import { scenarioSchema } from "../../shared/types";
import type { Difficulty, Message, Scenario } from "../../shared/types";

const KEY = "rehearsal-draft";
export interface Draft {
  scenario: Scenario;
  messages: Message[];
  difficulty: Difficulty;
  mode: "offline" | "ai";
  date: string;
}
export function shouldSaveDraft(opts: { privateMode: boolean; sensitive: boolean; sensitiveConsent: boolean; finished: boolean; userTurns: number; replay: boolean }): boolean {
  if (opts.privateMode || opts.finished || opts.replay || opts.userTurns < 1) return false;
  return !opts.sensitive || opts.sensitiveConsent;
}
export function saveDraft(draft: Draft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Нет места или запрет хранилища — черновик просто не сохраняется.
  }
}
export function loadDraft(): Draft | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!raw || !Array.isArray(raw.messages) || !raw.messages.length) return undefined;
    const scenario = scenarioSchema.safeParse(raw.scenario);
    if (!scenario.success) return undefined;
    return { ...raw, scenario: scenario.data };
  } catch {
    return undefined;
  }
}
export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
