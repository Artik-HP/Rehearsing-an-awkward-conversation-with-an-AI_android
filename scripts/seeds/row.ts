import type { Seed } from "../../shared/graph";
import type { Category, PersonaId, TwistType } from "../../shared/types";

/**
 * Компактная запись семени сценария (позиционный кортеж), чтобы 150 сценариев
 * читались как таблица. Порядок полей:
 * id, title, role, persona, context, goal, counterpartGoal, opening,
 * [ясная, эмпатичная, «слабая» первая фраза], calm, guilt, pressure,
 * example, hidden, objection, memory, twist, partial,
 * firm, compromise, close, boundary?
 */
export type Row = [
  id: string,
  title: string,
  role: string,
  persona: PersonaId,
  context: string,
  goal: string,
  counterpartGoal: string,
  opening: string,
  clear: string,
  empathy: string,
  weak: string,
  calm: string,
  guilt: string,
  pressure: string,
  example: string,
  hidden: string,
  objection: string,
  memory: string,
  twist: string,
  partial: string,
  firm: string,
  compromise: string,
  close: string,
  boundary?: string,
];

/** Тип неожиданного поворота выводится из текста реплики. */
export function inferTwist(text: string): TwistType {
  if (/деньг|тысяч|бюджет|оплат|скидк|премию|цен[уа]|\d+ ?%/i.test(text)) return "money";
  if (/прямо сейчас|сегодня|немедленно|до конца|решайте/i.test(text)) return "immediate-decision";
  if (/пример/i.test(text)) return "ask-example";
  if (/помнишь|в прошлом|в прошлый раз/i.test(text)) return "old-grievance";
  if (/\.\.\.|…/.test(text) && text.length < 60) return "silence";
  if (/но тогда|только если|при условии|но (и )?ты|но и вы/i.test(text)) return "counter-condition";
  return "unexpected-compromise";
}

export function fromRows(
  category: Category,
  rows: Row[],
  options: { tag?: (id: string) => string | undefined } = {},
): Seed[] {
  return rows.map((r) => {
    if (r.length < 23 || r.length > 24)
      throw new Error(`Строка ${r[0]}: ожидается 23–24 поля, получено ${r.length}`);
    const tag = options.tag?.(r[0]);
    return {
      id: r[0],
      title: r[1],
      category,
      role: r[2],
      persona: r[3],
      context: r[4],
      goal: r[5],
      counterpartGoal: r[6],
      opening: r[7],
      openings: [r[8], r[9], r[10]],
      calm: r[11],
      guilt: r[12],
      pressure: r[13],
      example: r[14],
      hidden: r[15],
      objection: r[16],
      memory: r[17],
      twist: r[18],
      twistType: inferTwist(r[18]),
      partial: r[19],
      firm: r[20],
      compromise: r[21],
      close: r[22],
      ...(r[23] ? { boundary: r[23] } : {}),
      ...(tag ? { tag } : {}),
    };
  });
}
