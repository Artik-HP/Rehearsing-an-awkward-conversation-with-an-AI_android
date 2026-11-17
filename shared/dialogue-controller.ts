import { conversationWindow } from "./conversation-memory.js";
import {
  addMemory,
  classifyKind,
  classifyOwner,
  declaresSobriety,
  earlySummary,
  formatContextMemory,
  groundDialogueFacts,
  isAssumption,
  isHypothetical,
  recallQuotes,
  retrieveMemory,
  stems,
} from "./long-memory.js";
import type { ConversationLength, MemoryRecord, MemorySource } from "./long-memory.js";
import type { AIRequest, Difficulty, Message, PersonaId, SimState } from "./types.js";
import type { TrainingMode } from "./difficulty-controller.js";
import type { Tuning } from "./simulation.js";

export interface DialogueSettings {
  difficulty: Difficulty;
  trainingMode: TrainingMode;
  persona?: PersonaId;
  reverse: boolean;
  length: ConversationLength;
  initiative: "low" | "normal" | "high" | "adaptive";
  tuning: Tuning;
  hints: boolean;
  twists: boolean;
  breathe: boolean;
}

export interface DialogueCarry {
  records: MemoryRecord[];
  scene: number;
  days: number;
  /** Число реплик пользователя во всех завершённых встречах. */
  turnOffset?: number;
  state?: SimState;
  settings?: DialogueSettings;
  historyId?: string;
  meetings?: DialogueMeeting[];
}

export interface DialogueMeeting {
  scene: number;
  date: string;
  days: number;
  firstTurn: number;
  lastTurn: number;
  place?: string;
}

export function dialogueChronicle(meetings: readonly DialogueMeeting[], records: readonly MemoryRecord[]): string | undefined {
  if (!meetings.length) return undefined;
  return meetings.slice(-5).map((meeting) => {
    const events = records.filter((record) => record.turn >= meeting.firstTurn && record.turn <= meeting.lastTurn &&
      !record.revoked && record.status === "active" && record.source && ["event", "agreement", "promise", "refusal", "boundary"].includes(record.kind));
    const notes = events.slice(-2).map((record) => record.content.slice(0, 96)).join(" / ");
    return `Встреча ${meeting.scene}${meeting.place ? ` (${meeting.place})` : ""}${notes ? `: ${notes}` : ""}`;
  }).join(". ").slice(0, 600);
}

export interface DialoguePosition {
  historyId: string;
  branchId: string;
  scene: number;
}

function hiddenEvidence(records: readonly MemoryRecord[], speaker?: string) {
  const hidden = records.filter((record) => record.revoked || (record.audience && (!speaker || !record.audience.includes(speaker))));
  const ids = new Set(hidden.flatMap(({ source }) => source ? [source.messageId, source.corroboration?.messageId] : []));
  const phrases = hidden.flatMap((record) => [record.content, record.source?.quote, record.source?.corroboration?.quote])
    .filter((value): value is string => !!value && value.length >= 3)
    .map((value) => value.toLocaleLowerCase());
  const contains = (value: string) => {
    if (!phrases.length) return false;
    const text = value.toLocaleLowerCase();
    return phrases.some((phrase) => text.includes(phrase));
  };
  return { ids, contains };
}

export function visibleDialogueRecords(
  records: readonly MemoryRecord[],
  speaker?: string,
  historyId?: string,
): MemoryRecord[] {
  const hidden = hiddenEvidence(records, speaker);
  return records.filter((record) =>
    !record.revoked && !hidden.contains(record.content) &&
    (!record.audience || (!!speaker && record.audience.includes(speaker))) &&
    (!historyId || !record.source || record.source.historyId === historyId),
  );
}

export function cloudVisibleHistory(history: readonly Message[], records: readonly MemoryRecord[], speaker?: string): Message[] {
  const hidden = hiddenEvidence(records, speaker);
  return history.map((message) => {
    const redact = (message.id && hidden.ids.has(message.id)) || hidden.contains(message.content);
    const name = speaker && message.role === "assistant" && message.speaker ? `${message.speaker}: ` : "";
    return { ...message, content: name + (redact ? "[Фрагмент скрыт пользователем]" : message.content) };
  });
}

function calendarDetails(text: string): string[] {
  return text.toLowerCase().match(/\d+|понедельник|вторник|сред(?=[ауые])|четверг|пятниц|суббот|воскресень|(?<!\p{L})(?:сегодня|завтра|вчера|послезавтра|позавчера)(?!\p{L})/gu) ?? [];
}

const unitNumbers = ["ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать"];
const tens = ["двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
const numeral = new Map([...unitNumbers.map((word, n) => [word, n] as const), ...tens.map((word, n) => [word, (n + 2) * 10] as const)]);
const cardinal = `(?:${tens.join("|")})(?:\\s+(?:${unitNumbers.slice(1, 10).join("|")}))?|${unitNumbers.join("|")}|одну|две|\\d+`;
const durationPattern = new RegExp(`(?<![\\p{L}\\p{N}])(${cardinal})\\s+(час(?:а|ов)?|минут(?:у|ы)?|д(?:ень|ня|ней)|недел(?:ю|и|ь))(?!\\p{L})`, "giu");

function durations(text: string): string[] {
  return [...text.toLowerCase().matchAll(durationPattern)].flatMap((match) => {
    const [, number, unit] = match;
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    if (unit.startsWith("час") && (/(?:^|\s)(?:в|к|до)\s*$/iu.test(before) || /^\s+(?:вечера|ночи|утра|дня)(?!\p{L})/iu.test(after))) return [];
    const value = number === "одну" ? "1" : number === "две" ? "2" : spokenNumbers(number)[0] ?? number;
    return [`${unit.slice(0, 1)}:${value}`];
  });
}

function spokenNumbers(text: string): string[] {
  const words = text.toLowerCase().match(/[а-яё]+/gu) ?? [];
  return words.flatMap((word, index) => {
    const value = numeral.get(word);
    if (value === undefined) return [];
    const next = numeral.get(words[index + 1]);
    return value >= 20 && next && next < 10 ? [String(value + next)] : [String(value)];
  });
}

const directBoundaries: { pattern: RegExp; claim: string }[] = [
  { pattern: declaresSobriety, claim: "Пользователь не пьёт алкоголь" },
  { pattern: /^(?:признаюсь сразу:\s*)?я\s+(?:(?:очень|ужасно)\s+)?боюсь высоты(?=\s*(?:[.!…]|$|,\s*(?:даже|на крыш\p{L}* не поднимаюсь)))/iu, claim: "Пользователь боится высоты" },
  { pattern: /^(?:слушай,\s*)?давай пока без свиданий(?=\s*(?:[.!…]|$|,\s*ладно[?!]))/iu, claim: "Пользователь просит пока без свиданий" },
  { pattern: /^(?:кстати,\s*)?(?:у меня аллергия на (?:рыбу и морепродукты|морепродукты и рыбу)|я\s+(?:(?:совсем|вообще)\s+)?не ем (?:рыбу и морепродукты|морепродукты и рыбу)\s*[—–-]\s*у меня аллергия)(?=\s*(?:[.!…]|$))/iu, claim: "У пользователя аллергия на рыбу и морепродукты" },
];
const immediateApology = /^(?:ой[!,.]\s*)?я,?\s+(?:кажется,?\s+)?(?:задел[а]?|опрокинул[а]?|пролил[а]?|уронил[а]?|разбил[а]?)\s+[^.!?…]{2,55}[.!…]+\s*(?:прости(?:те)?|извини(?:те)?)(?!\p{L})/iu;
const weekday = "в (?:эту |этот |ближайш(?:ую|ий) )?(?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)\\s+";
const explicitAvailability = new RegExp(`^(?:кстати,\\s*)?(?:${weekday})?я\\s+(?:${weekday})?(?:свобод(?:ен|на)(?:\\(на\\))?|освобожусь|могу)\\s+(?:только\\s+)?(?:в|до|после|с)\\s+(?:[01]?\\d|2[0-3]):[0-5]\\d(?!\\d)`, "iu");
const jointOpening = /^(?:давай(?:те)?|предлагаю|согласен|согласна|договорились)(?!\p{L})/iu;
const jointReply = /^(?:договорились|согласен|согласна|подходит)(?!\p{L})/iu;
const jointConditional = /(?:^|[\s,])(?:если|но|может|попробуем|посмотрим|пока)(?!\p{L})/iu;
const attempt = /(?:^|[\s,])(?:попроб[оу]\p{L}*|постара\p{L}*)(?!\p{L})/iu;
const explicitPromise = /(?<!\p{L})(?:(?:по)?обеща\p{L}*|даю слово|гарантир\p{L}*)(?!\p{L})/iu;
const commitmentQualifiers = [
  attempt,
  /(?:^|[\s,])если(?!\p{L})/iu,
  /(?:^|[\s,])(?:пока не|не обеща\p{L}*|возможно|скорее всего)(?!\p{L})/iu,
];
const causation = /(?:^|[\s,])(?:из-за|потому что|по причине|поэтому)(?!\p{L})/iu;
const proposal = /(?<!\p{L})(?:давай(?:те)?|пойд[её]м|поедем|сходим|предлагаю|возьм[её]м|закажем|попробуем)(?!\p{L})/iu;
const incompatibleOptions = [
  { type: "height", option: /крыш|смотров|колесо обозрения/iu, boundary: /(?<!не )боится высоты|не поднимается на открытые крыши/iu, exception: /(?:без|в обход) (?:крыш|смотров|высот)|не (?:пойд[её]м|поднимемся) (?:на|к)/iu },
  { type: "alcohol", option: /(?<!\p{L})(?:бар(?:а|е|ом)?|коктейл(?:ь|я|и|ей)|вин[аоу]|пив[аоу])(?!\p{L})/iu, boundary: /не пь[её]т алкоголь/iu, exception: /без алкогол|безалкогол|не (?:пойд[её]м|закажем|возьм[её]м)/iu },
  { type: "seafood", option: /рыб[ауые]|морепродукт|кревет|суши/iu, boundary: /аллерг[^.!?…]{0,80}(?:рыб|морепродукт|кревет)/iu, exception: /без (?:рыб|морепродукт|кревет)|не (?:закажем|возьм[её]м)/iu },
] as const;
const excerpt = (line: string) => line.trim().slice(0, 160).replace(/[\uD800-\uDBFF]$/u, "");

export function prepareDialogueTurn(
  request: Omit<AIRequest, "messages">,
  history: readonly Message[],
  user: Message,
  records: readonly MemoryRecord[],
  turnOffset = 0,
  scope?: DialoguePosition,
): AIRequest {
  const speaker = request.context?.speaker;
  const hidden = hiddenEvidence(records, speaker);
  const inherited = new Set(history.map((message) => message.id));
  const visible = visibleDialogueRecords(records, speaker, scope?.historyId).filter(({ source }) =>
    !scope || !source || source.branchId === scope.branchId ||
    source.scene < scope.scene || inherited.has(source.messageId),
  );
  const safeHistory = cloudVisibleHistory(history, records, speaker);
  const next = [...safeHistory, user];
  const windowStart = next.length - 12;
  const selected = retrieveMemory(visible, `${user.content} ${safeHistory.at(-1)?.content ?? ""}`, 12, user.content);
  const ownLimits = selected.filter((record) => record.owner === "user" && record.status === "active");
  const userProposal = user.content.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, " ");
  const boundary = proposal.test(userProposal) && !isHypothetical(userProposal) ? incompatibleOptions.find(({ option, boundary, exception }) =>
    option.test(userProposal) && !exception.test(userProposal) && ownLimits.some((record) => boundary.test(record.content)),
  ) : undefined;
  const userWords = stems(user.content);
  const rememberedQuotes = selected.flatMap((record) => record.source && record.turn <= turnOffset &&
    !hidden.ids.has(record.source.messageId) && !hidden.contains(record.source.quote)
    ? [{ text: `[реплика ${record.turn}, ${record.source.author === "user" ? "пользователь" : "собеседник"}] «${record.source.quote}»`,
      relevance: [...stems(record.source.quote)].filter((word) => userWords.has(word)).length, turn: record.turn }]
    : []).sort((a, b) => b.relevance - a.relevance || b.turn - a.turn).slice(0, 2).map(({ text }) => text);
  const quotes = recallQuotes(next, windowStart, user.content, 2, turnOffset);
  return {
    ...request,
    messages: conversationWindow(next),
    context: {
      ...request.context,
      ...(request.context?.chronicle && hidden.contains(request.context.chronicle) ? { chronicle: undefined } : {}),
      memory: selected.map((record) => formatContextMemory(record, turnOffset)),
      ...(boundary ? { revisitUserBoundary: boundary.type } : {}),
      ...(windowStart > 0 ? { summary: earlySummary(next, windowStart, visible, 1400, turnOffset) } : {}),
      ...(quotes.length || rememberedQuotes.length ? { quotes: [...rememberedQuotes, ...quotes].slice(0, 3) } : {}),
    },
  };
}

export function rememberDialogueTurn(
  records: readonly MemoryRecord[],
  turn: number,
  user: Message,
  reply: Message,
  candidates: readonly string[],
  position: DialoguePosition,
) {
  const text = user.content.trim();
  const directFacts = new Set<string>();
  if (user.id && !isHypothetical(text)) {
    if (immediateApology.test(text)) directFacts.add(`Пользователь извинился: «${excerpt(text)}»`);
    else if (explicitAvailability.test(text)) directFacts.add(`Пользователь сообщил, когда свободен: «${excerpt(text)}»`);
    for (const { pattern, claim } of directBoundaries) if (pattern.test(text)) directFacts.add(claim);
  }
  const facts = new Set([...directFacts, ...groundDialogueFacts(candidates, user.content, reply.content)]);
  const revoked = new Set(records.filter((record) => record.revoked).map((record) => record.content.toLocaleLowerCase()));
  const sources = new Map<string, MemorySource>();
  const unconfirmed = new Set<string>();
  const accepted = [...facts].filter((fact) => {
    if (revoked.has(fact.toLocaleLowerCase())) return false;
    if (directFacts.has(fact) && user.id) {
      sources.set(fact, { ...position, messageId: user.id, author: user.role, quote: excerpt(text) });
      return true;
    }
    const owner = classifyOwner(fact);
    if (owner === "both" && user.id && reply.id && jointOpening.test(text) && jointReply.test(reply.content.trim()) &&
        !jointConditional.test(text) && !jointConditional.test(reply.content)) {
      const userWords = stems(text);
      const replyWords = stems(reply.content);
      const qualifiers = calendarDetails(fact);
      const shared = [...stems(fact)].filter((word) => userWords.has(word) && replyWords.has(word));
      if (shared.length >= 2 && qualifiers.every((value) => calendarDetails(text).includes(value) && calendarDetails(reply.content).includes(value))) {
        sources.set(fact, {
          ...position, messageId: user.id, author: user.role, quote: excerpt(text),
          corroboration: { messageId: reply.id, author: reply.role, quote: excerpt(reply.content) },
        });
        return true;
      }
    }
    const message = owner === "user" ? user : owner === "counterpart" ? reply : undefined;
    if (!message?.id) {
      unconfirmed.add(fact);
      return true;
    }
    const words = stems(fact);
    const kind = classifyKind(fact);
    // Не приписываем дате или числу происхождение из другой реплики.
    const qualifiers = calendarDetails(fact);
    const lengths = durations(fact);
    const clause = message.content.match(/[^.!?…]+[.!?…]*/gu)?.map((part) => part.trim()).find((part) => {
      const claim = part.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, " ");
      const quoteWords = stems(claim);
      const spokenDetails = [...calendarDetails(claim), ...spokenNumbers(claim)];
      if (causation.test(fact) && !causation.test(claim)) return false;
      if (kind === "promise" && explicitPromise.test(fact) && attempt.test(claim) && !explicitPromise.test(claim)) return false;
      if ((kind === "promise" || kind === "agreement") && commitmentQualifiers.some((pattern) => pattern.test(claim) && !pattern.test(fact))) return false;
      return !part.endsWith("?") && !isHypothetical(claim) && !isAssumption(claim) &&
        [...words].some((word) => quoteWords.has(word)) && qualifiers.every((value) => spokenDetails.includes(value)) &&
        lengths.every((length) => durations(claim).includes(length));
    });
    if (clause) sources.set(fact, {
      ...position,
      messageId: message.id,
      author: message.role,
      quote: excerpt(clause), speaker: message.speaker,
    });
    else unconfirmed.add(fact);
    // Пропускаем кандидата с новой датой/числом, если источник владельца её не содержит.
    return (!qualifiers.length && !lengths.length) || !!clause;
  });
  const nextRecords = addMemory(records, accepted, turn, sources, unconfirmed).map((record): MemoryRecord => {
    if (record.turn !== turn || record.commitment || record.revoked || !record.source) return record;
    if (record.kind === "agreement" && record.source.corroboration) return { ...record, commitment: "confirmed" };
    const quote = record.source.quote;
    if (commitmentQualifiers.some((pattern) => pattern.test(quote))) return { ...record, commitment: "conditional" };
    if (jointOpening.test(quote) && !jointReply.test(quote)) return { ...record, commitment: "proposal" };
    return record;
  });
  return { facts: accepted, records: nextRecords };
}
