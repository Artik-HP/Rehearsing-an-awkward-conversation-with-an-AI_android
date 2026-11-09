/**
 * 5.0 §20: архитектурная готовность к тарифам. Платежей нет и не
 * имитируется. Пока владелец не выбрал модель распространения, все
 * функции доступны (activeTier = "all"). Удаление и экспорт личных данных
 * никогда не относятся к платным — это проверяется тестом.
 */
export const features = {
  offlineScenarios: "free",
  voiceRecording: "free",
  phraseBuilder: "free",
  dataDeletion: "free",
  dataExport: "free",
  privateMode: "free",
  aiConversation: "free-limited",
  longConversation: "pro",
  advancedAnalysis: "pro",
  adaptiveTraining: "pro",
  extraPersonas: "pro",
  voiceSettings: "pro",
} as const;
export type Feature = keyof typeof features;
export type Tier = "free" | "pro" | "all";
/** Пока тарифы не включены владельцем, доступно всё. */
export const activeTier: Tier = "all";
export function isAvailable(feature: Feature, tier: Tier = activeTier): boolean {
  if (tier === "all") return true;
  const need = features[feature];
  return need === "free" || need === "free-limited" || tier === "pro";
}
/** Функции, которые не могут стать платными ни при каком тарифе. */
export const alwaysFree: readonly Feature[] = ["dataDeletion", "dataExport", "privateMode"];
