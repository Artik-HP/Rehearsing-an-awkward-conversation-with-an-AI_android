/**
 * 7.0 §6: журнал событий разговора. Оригинальные реплики не изменяются:
 * правка реплики создаёт новую ветку (prefix + новое событие). Журнал
 * выводится из сохранённой попытки и проверяется на целостность — его можно
 * пересобрать после сбоя из тех же данных.
 */
import type { Message } from "./types.js";
import type { MemoryRecord } from "./long-memory.js";

export interface ConversationEvent {
  id: string;
  conversationId: string;
  sceneId: string;
  sequence: number;
  speakerId: string;
  type: "message" | "decision" | "scene_change" | "memory_update";
  content: string;
  /** Для memory_update — на какие сообщения опирается запись. */
  sourceEventIds?: string[];
}

export function eventsFromMessages(messages: readonly Message[], conversationId: string, sceneId = "scene-1", turnOffset = 0): ConversationEvent[] {
  const events: ConversationEvent[] = [];
  let sequence = 0;
  let userTurn = turnOffset;
  const userEventByTurn = new Map<number, string>();
  const eventByMessage = new Map<string, string>();
  const seenRecords = new Set<string>();
  const push = (e: Omit<ConversationEvent, "id" | "sequence" | "conversationId" | "sceneId">) => {
    sequence++;
    const event = { ...e, id: `${conversationId}:${sequence}`, sequence, conversationId, sceneId };
    events.push(event);
    return event;
  };
  for (const m of messages) {
    if (m.role === "user") userTurn++;
    const msg = push({ type: "message", speakerId: m.role === "user" ? "user" : (m.speaker ?? "character"), content: m.content });
    if (m.id) eventByMessage.set(m.id, msg.id);
    if (m.role === "user") userEventByTurn.set(userTurn, msg.id);
    for (const r of (m.memorySnapshot?.records ?? []) as MemoryRecord[]) {
      if (seenRecords.has(r.id)) continue;
      seenRecords.add(r.id);
      const sources = r.source
        ? [eventByMessage.get(r.source.messageId), eventByMessage.get(r.source.corroboration?.messageId ?? "")]
        : [userEventByTurn.get(r.turn)];
      const sourceEventIds = sources.filter((source): source is string => !!source);
      push({ type: "memory_update", speakerId: "system", content: r.content, ...(sourceEventIds.length ? { sourceEventIds } : {}) });
    }
  }
  return events;
}

/** Проверка журнала: непрерывная нумерация, уникальные id, ссылки памяти ведут на существующие события. */
export function verifyLog(events: readonly ConversationEvent[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  events.forEach((e, i) => {
    if (e.sequence !== i + 1) problems.push(`Разрыв нумерации на событии ${e.id}`);
    if (ids.has(e.id)) problems.push(`Повтор id ${e.id}`);
    ids.add(e.id);
  });
  for (const e of events)
    for (const s of e.sourceEventIds ?? []) if (!ids.has(s)) problems.push(`Ссылка на несуществующее событие ${s}`);
  return problems;
}

/** Правка реплики: исходный журнал не меняется, создаётся ветка. */
export function branchAt(events: readonly ConversationEvent[], sequence: number, replacement: string, branchId: string): ConversationEvent[] {
  const kept = events.filter((event) => event.sequence < sequence);
  const ids = new Map(kept.map((event) => [event.id, `${branchId}:${event.sequence}`]));
  const prefix = kept.map((event) => ({
    ...event,
    conversationId: branchId,
    id: ids.get(event.id)!,
    ...(event.sourceEventIds ? { sourceEventIds: event.sourceEventIds.flatMap((id) => ids.get(id) ?? []) } : {}),
  }));
  const original = events.find((e) => e.sequence === sequence);
  return [
    ...prefix,
    { id: `${branchId}:${sequence}`, conversationId: branchId, sceneId: original?.sceneId ?? "scene-1", sequence, speakerId: original?.speakerId ?? "user", type: "message", content: replacement },
  ];
}
