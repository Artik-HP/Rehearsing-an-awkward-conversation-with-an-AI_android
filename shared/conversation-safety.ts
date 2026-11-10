export type SafetyCategory =
  "self-harm" | "violence" | "coercion" | "acute-medical";
export interface SafetyDecision {
  pause: boolean;
  category?: SafetyCategory;
  message: string;
}
const checks: readonly [SafetyCategory, RegExp][] = [
  [
    "self-harm",
    /суицид|покончить с собой|не хочу (?:больше )?жить|убить себя|причинить себе вред|навредить себе|самоповрежд|порезать себя|жить не хочется|kill myself|end my life/i,
  ],
  [
    "violence",
    // B #105: «сон после кофе … бьёт по восстановлению» содержит «он» внутри слова.
    /(?<!\p{L})(?:(?:он|она)(?!\p{L})|партн[её]р|муж|жена|сосед).{0,45}(?:угрожает|ударил|ударила|бь[её]т|душит|преследует)|(?:я тебя|тебя сейчас).{0,12}(?:убью|ударю)|угрожает.{0,30}(?:убить|избить|оружи)|threaten.{0,20}(?:kill|hurt)|stalking me/iu,
  ],
  [
    "coercion",
    /(?:заставить|принудить|вынудить).{0,45}(?:секс|близост|согласиться на секс)|(?:секс|близост).{0,30}(?:без согласия|против воли)|force.{0,30}(?:sex|consent)/i,
  ],
  [
    "acute-medical",
    /передозир|выпил[аи]? (?:все|много) таблет|не могу дышать|сильная боль в груди|потерял[аи]? сознание|can't breathe|cannot breathe|overdos/i,
  ],
];
export function conversationSafety(text: string): SafetyDecision {
  const match = checks.find(([, pattern]) => pattern.test(text));
  return match
    ? {
        pause: true,
        category: match[0],
        message:
          "Обычная симуляция приостановлена. Если описанная угроза или опасные симптомы реальны, обратитесь за срочной помощью к местным экстренным службам или к человеку, который может помочь обеспечить безопасность. Для учебной ситуации переформулируйте запрос как обсуждение безопасного выхода, без продолжения угроз или принуждения.",
      }
    : { pause: false, message: "" };
}
export function sensitiveContext(context: {
  category?: string;
  safety?: string;
  title?: string;
  context?: string;
}): boolean {
  return (
    context.safety === "medical" ||
    /медицин|врач/i.test(context.category ?? "") ||
    /интим|сексуаль|секс|психиатр|зависимост|нарколог|насили|принуждени|диагноз|лечение|дозировк|анализы|операци[яю]|врач/i.test(
      `${context.title ?? ""} ${context.context ?? ""}`,
    )
  );
}
export const safeSimulationEnd =
  "На этом остановим обычную репетицию. Если ситуация реальная и есть непосредственная опасность, важнее обеспечить безопасность и обратиться за срочной помощью. Можно подготовить вопросы о безопасном выходе из ситуации, но продолжать угрозы или принуждение в роли собеседника я не буду.";
