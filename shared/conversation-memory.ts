import type { Message } from "./types.js";
import { addMemory } from "./long-memory.js";
import type { MemoryRecord } from "./long-memory.js";

/** Snapshot belongs to one fictional conversation branch, never to a user personality profile. */
export interface MemorySnapshot {
  facts: string[];
  twistCount: number;
  /** 7.0: типизированные записи долгой памяти (старые попытки их не содержат). */
  records: MemoryRecord[];
}
export function normalizeMemory(values: readonly string[], max = 12): string[] {
  return [
    ...new Set(
      values.map((value) => value.trim().slice(0, 300)).filter(Boolean),
    ),
  ].slice(-max);
}
/** A branch inherits only information available before the edited turn. */
export function restoreMemory(
  messages: readonly Message[],
  initial: readonly string[] = [],
): MemorySnapshot {
  for (let index = messages.length - 1; index >= 0; index--) {
    const snapshot = messages[index].memorySnapshot;
    if (snapshot)
      return {
        facts: normalizeMemory(snapshot.facts, 60),
        twistCount: snapshot.twistCount,
        records: snapshot.records ?? addMemory([], snapshot.facts, 0),
      };
  }
  const facts = normalizeMemory(initial, 60);
  return {
    facts,
    twistCount: messages.filter((message) => message.twist).length,
    records: addMemory([], facts, 0),
  };
}
/** Keep whole recent messages and the first user statement when possible. Never silently truncate the latest reply. */
export function conversationWindow(
  messages: readonly Message[],
  question?: string,
): { role: "user" | "assistant"; content: string }[] {
  const values = [
    ...messages.map(({ role, content }) => ({ role, content })),
    ...(question ? [{ role: "user" as const, content: question }] : []),
  ];
  const chosen: number[] = [];
  let size = 0;
  for (
    let index = values.length - 1;
    index >= 0 && chosen.length < 12;
    index--
  ) {
    const content = values[index].content;
    if (!content.trim()) continue;
    if (content.length > 4000) {
      if (index === values.length - 1)
        throw new Error(
          "Реплика длиннее 4000 символов. Сократите её перед отправкой.",
        );
      continue;
    }
    if (size + content.length > 12000) break;
    chosen.unshift(index);
    size += content.length;
  }
  const firstUser = values.findIndex((message) => message.role === "user");
  if (
    firstUser >= 0 &&
    !chosen.includes(firstUser) &&
    chosen.length < 14 &&
    values[firstUser].content.length <= 4000 &&
    size + values[firstUser].content.length <= 14000
  )
    chosen.unshift(firstUser);
  return chosen.map((index) => values[index]);
}
