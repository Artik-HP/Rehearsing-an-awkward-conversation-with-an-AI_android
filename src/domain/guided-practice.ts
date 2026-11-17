import type { Choice, Difficulty, Message, Scenario, Skill } from "../../shared/types";

interface Exercise {
  id: string;
  group: string;
  question: string;
  condition: string;
  priority: string;
  alternative: string;
  objection: string;
}

export const exercises: Exercise[] = [
  {
    id: "work-overload", group: "Работа",
    question: "Какая из двух задач сейчас важнее?",
    condition: "Могу взять новую задачу, если мы перенесём срок отчёта.",
    priority: "Новую задачу ждут сегодня. По отчёту важнее сохранить проверку, чем сдать его одновременно.",
    alternative: "Предлагаю сегодня сделать новую задачу и перенести отчёт до завтра.",
    objection: "У меня уже обещаны два результата. Объясните, какой срок предлагаете изменить.",
  },
  {
    id: "work-deadline-revision", group: "Работа",
    question: "Какую часть результата нужно показать в исходный срок?",
    condition: "Могу сохранить срок, если сначала покажу только проверенную часть.",
    priority: "К встрече нужен материал, по которому можно принять решение.",
    alternative: "Предлагаю показать проверенный результат на встрече, а остальное обсудить отдельно.",
    objection: "Я обещал показать результат. Что именно будет готово к встрече?",
  },
  {
    id: "partner-v3-cancelled-weekend", group: "Отношения",
    question: "Что из планов на выходные ты можешь подтвердить сейчас?",
    condition: "Могу поменять планы, если мы заранее выберем другое время вдвоём.",
    priority: "Мне трудно сейчас обещать весь день, но я могу защитить один отрезок времени.",
    alternative: "Предлагаю оставить воскресное утро для нас и заранее сообщить, если работа снова вмешается.",
    objection: "Мне трудно сразу пообещать целый день. Какой минимум для тебя важен?",
  },
  {
    id: "partner-v3-phone-dinner", group: "Отношения",
    question: "Когда тебе действительно нужно смотреть сообщения за ужином?",
    condition: "Давай договоримся об ужине без телефонов, если срочные звонки останутся исключением.",
    priority: "Иногда жду срочного сообщения. В остальное время готова убрать телефон.",
    alternative: "Давай уберём телефоны на первые двадцать минут ужина, кроме срочных звонков.",
    objection: "Меня тревожит, что совсем без телефона я пропущу что-то срочное. Как быть с этим?",
  },
  {
    id: "job-v3-no-diploma", group: "Собеседование",
    question: "Какой навык вы хотите проверить на примере моей работы?",
    condition: "Могу показать практический пример, если вы уточните требуемый навык.",
    priority: "Мне нужен пример, где понятен ваш личный вклад и итог работы.",
    alternative: "Предлагаю взять одну задачу и разобрать, что вы сделали и какой результат получили.",
    objection: "Общего рассказа об опыте мало. Есть задача, которую вы можете разобрать подробно?",
  },
  {
    id: "work-less-pay-offer", group: "Собеседование",
    question: "Какой объём работы и срок пересмотра условий вы можете предложить?",
    condition: "Готов обсудить ставку, если зафиксируем объём и дату пересмотра.",
    priority: "Ставка ограничена, но объём работы и дату повторного разговора можно обсуждать.",
    alternative: "Предлагаю сократить объём задач и через месяц отдельно обсудить условия.",
    objection: "Увеличить ставку сразу я не могу. Что можно изменить в объёме работы?",
  },
  {
    id: "refuse-favor", group: "Отказ",
    question: "Какая часть работы вам нужна в первую очередь?",
    condition: "Могу обсудить задачу, если мы заранее согласуем оплату.",
    priority: "Мне сейчас достаточно понять объём. Всю работу срочно заказывать не обязательно.",
    alternative: "Предлагаю отдельно согласовать цену за первый этап, а потом решить, идём ли дальше.",
    objection: "Я рассчитывал на помощь целиком. Какую часть вы можете обсудить?",
  },
  {
    id: "boundary-v8-reserve-weekend", group: "Отказ",
    question: "К какому времени тебе нужен окончательный ответ?",
    condition: "Смогу подтвердить выходные, если сначала сверю свои планы.",
    priority: "Мне важно получить ответ заранее, чтобы успеть найти замену.",
    alternative: "Предлагаю вернуться к вопросу завтра до полудня. До того я на тебя не рассчитываю.",
    objection: "Мне нужно планировать заранее. Когда ты сможешь ответить определённо?",
  },
  {
    id: "fin-v3-friend-owes", group: "Деньги",
    question: "Когда ты можешь внести первый платёж?",
    condition: "Готов обсудить выплаты частями, если мы назовём конкретную дату.",
    priority: "Сразу всю сумму собрать трудно. Могу обсудить первый платёж.",
    alternative: "Предлагаю в пятницу внести часть и в тот же день согласовать срок остатка.",
    objection: "Всю сумму сразу я не соберу. Какой конкретный первый шаг тебе подходит?",
  },
  {
    id: "fin-v3-sibling-loan", group: "Деньги",
    question: "Какую часть проблемы можно решить без нового займа?",
    condition: "Могу помочь поискать варианты, если мы обойдёмся без нового займа.",
    priority: "Мне нужно понять, какой платёж требует внимания первым.",
    alternative: "Предлагаю вместе разобрать сроки платежей. Новый заём в этот план не входит.",
    objection: "Я надеялся занять деньги. Что ты готов обсудить в пределах своей помощи?",
  },
];

const generic: Omit<Exercise, "id" | "group"> = {
  question: "Что для вас сейчас важнее всего?",
  condition: "Могу обсудить этот вариант, если сначала уточним условия.",
  priority: "Мне важно понять, какие условия вы считаете выполнимыми.",
  alternative: "Предлагаю выбрать один небольшой следующий шаг и решить, подходит ли он нам обоим.",
  objection: "Пока трудно согласиться. Какой конкретный шаг вы предлагаете?",
};

export function buildGuidedScenario(scenario: Scenario, goal: string, boundary = ""): Scenario {
  const exercise = exercises.find((item) => item.id === scenario.id) ?? generic;
  const choice = (text: string, next: string, skill: Skill): Choice => ({ text, next, skill });
  const startChoices = [
    choice(exercise.question, "priority", "question"),
    choice(exercise.condition, "clarify", "compromise"),
    choice("Мне нужно время. Давайте вернёмся к этому позже.", "pause", "pause"),
  ];
  const followUp = [
    choice(exercise.condition, "offer", "compromise"),
    choice(exercise.question, "priority", "question"),
    choice("Этот вариант мне не подходит.", "refused", "boundary"),
  ];
  return {
    ...scenario,
    goal,
    version: 2,
    v3: undefined,
    start: "opening",
    setup: { ...scenario.setup, guidedPractice: "1", ...(boundary ? { guidedBoundary: boundary } : {}) },
    nodes: {
      opening: { text: scenario.nodes[scenario.start].text, kind: "opening", choices: startChoices },
      priority: { text: exercise.priority, kind: "clarify", choices: followUp },
      clarify: { text: "Я услышал условие. Какой конкретный шаг вы предлагаете, если оно будет выполнено?", kind: "clarify", choices: followUp },
      objection: { text: exercise.objection, kind: "objection", choices: followUp },
      offer: {
        text: exercise.alternative, kind: "partial",
        choices: [
          choice("Да, согласен на этот вариант.", "accepted", "summary"),
          choice("Нет, этот вариант мне не подходит.", "refused", "boundary"),
          choice(exercise.question, "priority", "question"),
        ],
      },
      unclear: { text: "Можете уточнить, о чём вы просите или с чем не согласны?", kind: "doubt", choices: startChoices },
      accepted: { text: "Хорошо, подтверждаю вариант, который мы только что обсудили.", kind: "end", outcome: "agreement", terminal: true, choices: [] },
      refused: { text: "Понял, этот вариант не подходит. Остановимся без договорённости.", kind: "end", outcome: "no-deal", terminal: true, choices: [] },
      pause: { text: "Хорошо, сделаем паузу. Решение пока открыто.", kind: "end", outcome: "pause", terminal: true, choices: [] },
    },
  };
}

export function guidedIntent(text: string): "condition" | "question" | "refusal" | "accept" | "pause" | "offer" | "unknown" {
  const line = text.toLowerCase().trim().replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, "");
  if (/(?:сделаем|сделать|нужна|возьму) пауз|верн[её]мся.*позже|нужно время.*(?:подумать|верн)/iu.test(line)) return "pause";
  if (/(?:^|[\s,])(?:если|при условии|при условии что)(?=\s)/u.test(line)) return "condition";
  if (/^(?:нет(?=[,.!\s]|$)|не соглас|не готов|отказываюсь)|(?:^|[^\p{L}])не (?:могу|смогу|подходит|подойд[её]т)/u.test(line)) return "refusal";
  if (line.includes("?") || /^(?:какой|какая|какую|какое|что|как|почему|когда|уточните|подскажите)\s/u.test(line)) return "question";
  if (/^(?:да|соглас(?:ен|на|ны)|договорились|(?:мне )?подходит)(?=[,.!\s]|$)/u.test(line) && !/[,;]\s*но\s/u.test(line)) return "accept";
  if (/(?:^|[\s,])(?:могу|смогу|предлагаю|давай(?:те)?|готов(?:а)?)\s/u.test(line)) return "offer";
  return "unknown";
}

export function guidedChoice(nodeId: string, text: string, difficulty: Difficulty, turn: number, limit: number): Choice {
  const intent = guidedIntent(text);
  let next: string;
  let skill: Skill;
  switch (intent) {
    case "pause": next = "pause"; skill = "pause"; break;
    case "refusal": next = "refused"; skill = "boundary"; break;
    case "question": next = "priority"; skill = "question"; break;
    case "accept": next = nodeId === "offer" ? "accepted" : "unclear"; skill = "summary"; break;
    case "condition": next = nodeId === "opening" ? (["hard", "extreme"].includes(difficulty) ? "objection" : "clarify") : "offer"; skill = "compromise"; break;
    case "offer": next = "offer"; skill = "clear"; break;
    default: next = "unclear"; skill = "clear";
  }
  if (turn >= limit && !["accepted", "refused", "pause"].includes(next)) next = "pause";
  return { text, next, skill };
}

export function practiceEvidence(messages: readonly Message[]) {
  return messages.flatMap((message, index) => {
    const answer = messages[index + 1];
    if (message.role !== "user" || answer?.role !== "assistant") return [];
    const intent = guidedIntent(message.content);
    const label = {
      condition: "Вы обозначили условие", question: "Вы уточнили позицию", refusal: "Вы обозначили отказ",
      accept: "Вы выразили согласие", pause: "Вы попросили паузу", offer: "Вы предложили следующий шаг",
      unknown: "Собеседник ответил на вашу формулировку",
    }[intent];
    return [{ index, quote: message.content, answer: answer.content, intent, label }];
  });
}
