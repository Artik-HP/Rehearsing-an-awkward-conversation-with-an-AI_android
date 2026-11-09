/**
 * «Поменяться ролями» (MASTER PROMPT 4.0, §11). ИИ играет пользователя на
 * основе его заявленной цели, пользователь — собеседника. Отдельный режим ИИ
 * не нужен: в диалоговый режим передаются переставленные роль и цели.
 * Позиция «пользователя» в исполнении ИИ — модель по описанию сценария,
 * а не установленная правда о реальном человеке.
 */
import type { Scenario } from "./types.js";

export interface ReversedRoles {
  /** Описание ситуации для модели с пояснением обмена ролями. */
  situation: string;
  /** Цель того, кого теперь играет пользователь (бывший собеседник). */
  goal: string;
  /** Роль, которую играет ИИ. */
  role: string;
  /** Цель персонажа ИИ — исходная цель пользователя. */
  counterpartGoal: string;
  /** Первая реплика ИИ: исходная стартовая фраза пользователя. */
  firstLine: string;
}
export function reverseRoles(scenario: Scenario): ReversedRoles {
  const start = scenario.nodes[scenario.start];
  const firstLine =
    start?.choices.find((c) => c.skill === "clear")?.text ??
    start?.choices[0]?.text ??
    "Мне нужно с тобой поговорить.";
  const theirGoal = scenario.counterpartGoal?.trim() || `Отстоять позицию стороны «${scenario.role}» и сохранить свои интересы.`;
  return {
    situation: `${scenario.context} РЕЖИМ «ПОМЕНЯТЬСЯ РОЛЯМИ»: пользователь играет сторону «${scenario.role}», а ты играешь человека, который начал этот разговор.`.slice(0, 2500),
    goal: theirGoal.slice(0, 500),
    role: "человек, который начал разговор (позиция пользователя из сценария)",
    counterpartGoal: scenario.goal.slice(0, 500),
    firstLine,
  };
}
