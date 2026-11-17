/**
 * 5.0 §14: черновик незавершённой репетиции — продолжение после закрытия
 * приложения. Хранится только на устройстве; не сохраняется в приватном
 * режиме и для чувствительных разговоров без отдельного согласия.
 */
import { z } from "zod";
import { difficultySchema, personaIds, scenarioSchema } from "../../shared/types";
import type { Difficulty, Message, Scenario } from "../../shared/types";
import { trainingModes } from "../../shared/difficulty-controller";
import { conversationLengths } from "../../shared/long-memory";
import type { DialogueCarry, DialogueSettings } from "../../shared/dialogue-controller";
import type { MemoryRecord } from "../../shared/long-memory";
import type { Branch } from "./storage";

export const LEGACY_DRAFT_KEY = "rehearsal-draft";
const level = z.enum(["low", "normal", "high"]);
const dialogueSettings = z.object({
  difficulty: difficultySchema,
  trainingMode: z.enum(trainingModes),
  persona: z.enum(personaIds).optional(),
  reverse: z.boolean(),
  length: z.enum(conversationLengths),
  initiative: z.enum(["low", "normal", "high", "adaptive"]),
  tuning: z.object({ objections: level, emotionality: level, twists: level }),
  hints: z.boolean(),
  twists: z.boolean(),
  breathe: z.boolean(),
});
export interface Draft {
  id?: string;
  branchId?: string;
  scenario: Scenario;
  messages: Message[];
  difficulty: Difficulty;
  mode: "offline" | "ai";
  date: string;
  startedAt?: string;
  carry?: DialogueCarry;
  settings?: DialogueSettings;
  branches?: Branch[];
  input?: string;
  cost?: number;
  end?: "complete" | "safety";
  sensitiveSaveConsent?: true;
}
type CompactMessage = Omit<Message, "memorySnapshot"> & {
  memorySnapshot?: { facts: number[]; twistCount: number; records?: number[] };
};
type CompactBranch = Omit<Branch, "messages"> & { messages: CompactMessage[] };
export interface PackedDraft extends Omit<Draft, "messages" | "branches"> {
  format: 2;
  messages: CompactMessage[];
  branches?: CompactBranch[];
  facts: string[];
  records: MemoryRecord[];
}
const recordKeys = new WeakMap<MemoryRecord, string>();
const packedMessages = new WeakMap<Draft["messages"], {
  branches: Draft["branches"];
  packed: Pick<PackedDraft, "messages" | "branches" | "facts" | "records">;
}>();
function pool<T>(key: (value: T) => string) {
  const values: T[] = [];
  const indices = new Map<string, number>();
  const index = (value: T): number => {
    const label = key(value);
    const known = indices.get(label);
    if (known !== undefined) return known;
    const next = values.push(value) - 1;
    indices.set(label, next);
    return next;
  };
  return { values, index };
}
export function packDraft(draft: Draft): PackedDraft {
  const { messages: rawMessages, branches: rawBranches, ...metadata } = draft;
  const known = packedMessages.get(rawMessages);
  if (known && known.branches === rawBranches) return { ...metadata, format: 2, ...known.packed };
  const facts = pool<string>((value) => value);
  const records = pool<MemoryRecord>((value) => {
    const known = recordKeys.get(value);
    if (known !== undefined) return known;
    const key = JSON.stringify(value);
    recordKeys.set(value, key);
    return key;
  });
  const pack = (messages: Message[]): CompactMessage[] => messages.map(({ memorySnapshot, ...message }) => memorySnapshot ? {
    ...message,
    memorySnapshot: {
      facts: memorySnapshot.facts.map(facts.index),
      twistCount: memorySnapshot.twistCount,
      records: memorySnapshot.records?.map(records.index),
    },
  } : message);
  const messages = pack(rawMessages);
  const branches = rawBranches?.map((branch) => ({ ...branch, messages: pack(branch.messages) }));
  const packed = { messages, branches, facts: facts.values, records: records.values };
  packedMessages.set(rawMessages, { branches: rawBranches, packed });
  return { ...metadata, format: 2, ...packed };
}
function unpackDraft({ format: _format, messages, branches, facts, records, ...draft }: PackedDraft): Draft {
  const expand = <T,>(indices: number[], values: T[]): T[] => indices.map((index) => {
    if (!Number.isSafeInteger(index) || index < 0 || index >= values.length) throw new Error("Неверная ссылка в черновике");
    return values[index];
  });
  const unpack = (source: CompactMessage[]): Message[] => source.map(({ memorySnapshot, ...message }) => memorySnapshot ? {
    ...message,
    memorySnapshot: {
      facts: expand(memorySnapshot.facts, facts),
      twistCount: memorySnapshot.twistCount,
      records: memorySnapshot.records ? expand(memorySnapshot.records, records) : undefined,
    },
  } : message);
  return { ...draft, messages: unpack(messages), branches: branches?.map((branch) => ({ ...branch, messages: unpack(branch.messages) })) };
}
export function shouldSaveDraft(opts: { privateMode: boolean; sensitive: boolean; sensitiveConsent: boolean; finished: boolean; userTurns: number; replay: boolean; hasInput?: boolean }): boolean {
  if (opts.privateMode || opts.finished || opts.replay || (opts.userTurns < 1 && !opts.hasInput)) return false;
  return !opts.sensitive || opts.sensitiveConsent;
}
export function decodeDraft(stored: any): Draft | undefined {
  try {
    if (!stored || !Array.isArray(stored.messages)) return undefined;
    const raw = stored.format === 2 ? unpackDraft(stored) : stored as Draft;
    const scenario = scenarioSchema.safeParse(raw.scenario);
    if (!scenario.success) return undefined;
    const pending = raw.mode === "ai" && raw.messages.at(-1)?.role === "user" ? raw.messages.at(-1) : undefined;
    const messages = pending ? raw.messages.slice(0, -1) : raw.messages;
    const input = typeof raw.input === "string" ? raw.input : pending?.content;
    if (!messages.length && !input) return undefined;
    const settings = dialogueSettings.safeParse(raw.settings).data;
    const carry = raw.carry ? { ...raw.carry, settings: dialogueSettings.safeParse(raw.carry.settings).data } : undefined;
    const end = raw.end === "complete" || raw.end === "safety" ? raw.end : undefined;
    const sensitiveSaveConsent = raw.sensitiveSaveConsent === true ? true : undefined;
    return { ...raw, messages, input, settings, carry, end, sensitiveSaveConsent, scenario: scenario.data };
  } catch {
    return undefined;
  }
}
export function loadLegacyDraft() {
  try {
    return decodeDraft(JSON.parse(localStorage.getItem(LEGACY_DRAFT_KEY) ?? "null"));
  } catch {
    return undefined;
  }
}
