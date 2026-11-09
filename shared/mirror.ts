/**
 * «Честное зеркало» (MASTER PROMPT 3.0, §13): наблюдаемые коммуникативные
 * привычки пользователя в одной репетиции. Работает локально, без модели.
 *
 * Принципы: только реплики пользователя; каждое наблюдение — с цитатами и
 * объяснением, по какому признаку оно найдено; без диагнозов и оценок
 * личности; пользователь может оспорить вывод. Маркеры — эвристика по тексту,
 * они ошибаются (ирония, цитирование, контекст), и это прямо сказано.
 */
import type { Message } from "./types.js";

export interface MirrorExample {
  /** Индекс сообщения в попытке — для кнопки «Повторить этот момент». */
  index: number;
  quote: string;
}
export interface MirrorHabit {
  id: string;
  title: string;
  /** Что именно заметно в тексте, без оценки человека. */
  observation: string;
  /** Как найдено: признак, по которому отобраны примеры. */
  method: string;
  suggestion: string;
  examples: MirrorExample[];
}

interface Detector {
  id: string;
  title: string;
  method: string;
  suggestion: string;
  /** Минимум примеров, чтобы говорить о привычке, а не об одной фразе. */
  min: number;
  test: (text: string) => boolean;
  observation: (n: number) => string;
}

const n = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const detectors: Detector[] = [
  {
    id: "justifying",
    title: "Много оправданий",
    method: "Реплики с несколькими словами-смягчителями или извинениями: «просто», «ну», «извини», «я не хотел(а)», «наверное».",
    suggestion: "Попробуйте сказать главное одной фразой, без объяснения, почему вы имеете на это право.",
    min: 2,
    test: (t) => (n(t).match(/(^|\s)(просто|ну|извини|прости|наверное|как бы|я не хотел|я не хотела|я не хотел\(а\))(?=[\s,.!?…]|$)/g) ?? []).length >= 2,
    observation: (k) => `В ${k} репликах просьба или позиция окружена извинениями и смягчениями.`,
  },
  {
    id: "generalizing",
    title: "Категоричные обобщения",
    method: "Слова «всегда», «никогда», «вечно», «все», «никто», обращённые к собеседнику.",
    suggestion: "Замените обобщение конкретным случаем: когда, что произошло, как часто.",
    min: 1,
    test: (t) => /(^|\s)(ты|вы)\s+(\p{L}+\s+)?(всегда|никогда|вечно)(?=[\s,.!?…]|$)|(^|\s)(всегда|никогда|вечно)\s+(ты|вы)(?=[\s,.!?…]|$)/iu.test(n(t)),
    observation: (k) => `${k === 1 ? "Одна реплика" : `${k} реплики`} описывают поведение собеседника как постоянное («всегда», «никогда»).`,
  },
  {
    id: "repeated-blame",
    title: "Повторные обвинения",
    method: "Несколько реплик, начинающихся с «ты…» и содержащих оценку поступка (виноват, специально, опять, из-за тебя).",
    suggestion: "Говорите о своём опыте («мне было…») и о конкретной просьбе, а не о вине собеседника.",
    min: 2,
    test: (t) => /(из-за тебя|ты виноват|ты специально|ты опять|опять ты|по твоей вине)/.test(n(t)),
    observation: (k) => `${k} реплики возлагают вину на собеседника.`,
  },
  {
    id: "passive-aggression",
    title: "Пассивная агрессия",
    method: "Иронические формулы: «ну конечно», «спасибо, что хоть», «как всегда», «ну-ну», «очень приятно».",
    suggestion: "Скажите прямо, что вас задело, вместо иронии.",
    min: 1,
    test: (t) => /(ну конечно|спасибо, что хоть|как всегда|ну-ну|очень приятно,|ну да, конечно|какой сюрприз)/.test(n(t)),
    observation: () => "Недовольство выражено через иронию, а не прямо.",
  },
  {
    id: "devaluing",
    title: "Обесценивание чувств собеседника",
    method: "Фразы «не драматизируй», «это ерунда», «не придумывай», «не преувеличивай», «тебе кажется», «успокойся».",
    suggestion: "Признайте чувство собеседника, даже если не согласны с его выводом: «понимаю, что тебе обидно».",
    min: 1,
    test: (t) => /(не драматизируй|это ерунда|не придумывай|не преувеличивай|тебе кажется|успокойся|не истери|не выдумывай)/.test(n(t)),
    observation: () => "Переживание собеседника названо неважным или преувеличенным.",
  },
  {
    id: "unclear-request",
    title: "Неясная просьба",
    method: "Реплики с «может быть», «если не сложно», «как-нибудь», «не знаю» без конкретного действия или срока.",
    suggestion: "Назовите, что именно и когда вам нужно: «Мне нужно, чтобы…».",
    min: 2,
    test: (t) => /(может быть|если не сложно|если тебе не трудно|как-нибудь|не знаю)/.test(n(t)) && !/(\d|завтра|сегодня|в пятницу|в субботу|до |к вечеру|нужно, чтобы)/.test(n(t)),
    observation: (k) => `В ${k} репликах непонятно, чего конкретно вы просите.`,
  },
  {
    id: "giving-up",
    title: "Отказ от своей цели",
    method: "Реплики вида «ладно, забудь», «как хочешь», «неважно», «проехали».",
    suggestion: "Если хотите паузу — назовите время, когда вернётесь к теме, а не снимайте её.",
    min: 1,
    test: (t) => /(ладно, забудь|как хочешь|неважно|проехали|забей|да ладно, не важно)/.test(n(t)),
    observation: () => "Тема снята без договорённости — цель разговора осталась недостигнутой.",
  },
];

/** Привычки, найденные в репликах пользователя. Порядок — по числу примеров. */
export function mirrorHabits(messages: readonly Message[]): MirrorHabit[] {
  const found: MirrorHabit[] = [];
  for (const d of detectors) {
    const examples: MirrorExample[] = [];
    messages.forEach((m, index) => {
      if (m.role === "user" && d.test(m.content)) examples.push({ index, quote: m.content.slice(0, 220) });
    });
    if (examples.length >= d.min)
      found.push({
        id: d.id,
        title: d.title,
        observation: d.observation(examples.length),
        method: d.method,
        suggestion: d.suggestion,
        examples: examples.slice(0, 3),
      });
  }
  return found.sort((a, b) => b.examples.length - a.examples.length);
}

/** Поворотные моменты для блока «Почему разговор развивался так»: реплики с наибольшим изменением состояния собеседника. */
export function turningPoints(
  messages: readonly Message[],
  limit = 3,
): { index: number; quote: string; reply: string; trust: number; irritation: number }[] {
  const points: { index: number; quote: string; reply: string; trust: number; irritation: number; weight: number }[] = [];
  let previous = messages.find((m) => m.state)?.state;
  messages.forEach((m, index) => {
    if (m.role !== "user" || !m.state || !previous) {
      if (m.state) previous = m.state;
      return;
    }
    const trust = m.state.trust - previous.trust;
    const irritation = m.state.irritation - previous.irritation;
    const reply = messages[index + 1]?.role === "assistant" ? messages[index + 1].content : "";
    points.push({ index, quote: m.content.slice(0, 200), reply: reply.slice(0, 200), trust, irritation, weight: Math.abs(trust) + Math.abs(irritation) });
    previous = m.state;
  });
  return points
    .filter((p) => p.weight >= 6)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map(({ weight: _w, ...p }) => p);
}
