import { openDB } from "idb";
import { isAndroid, native } from "./native";
import type { DBSchema } from "idb";
import type {
  Difficulty,
  Message,
  Outcome,
  Scenario,
  SimState,
} from "../../shared/types";
import type { TrainingMode } from "../../shared/difficulty-controller";
import type { DialogueCarry } from "../../shared/dialogue-controller";
import { normalizeMemory } from "../../shared/conversation-memory";
import { decodeDraft, LEGACY_DRAFT_KEY, loadLegacyDraft, packDraft } from "./draft";
import type { Draft, PackedDraft } from "./draft";

export interface Attempt {
  trainingMode?: TrainingMode;
  carry?: Omit<DialogueCarry, "records" | "state">;
  id: string;
  scenario: Scenario;
  messages: Message[];
  difficulty: Difficulty;
  mode: "offline" | "ai";
  date: string;
  startedAt?: string;
  seconds: number;
  cost: number;
  /* --- версия 2 (необязательные поля: старые попытки остаются валидными) --- */
  outcome?: Outcome;
  persona?: string;
  /** Альтернативные исходы: другие формулировки с того же момента. */
  branches?: Branch[];
  /** Память собеседника, накопленная в разговоре. */
  memory?: string[];
  /** Памятка врачу или план переговоров. */
  memo?: string;
  disputedHabits?: string[];
}
export interface Branch {
  id: string;
  label: string;
  fromIndex: number;
  messages: Message[];
  outcome?: Outcome;
  finalState?: SimState;
  date: string;
  end?: Draft["end"];
  input?: string;
}
export interface Note {
  id: string;
  kind: "doctor-questions" | "memo" | "plan" | "training";
  title: string;
  text: string;
  items?: string[];
  date: string;
}
export interface Recording {
  id: string;
  sessionId: string;
  scenarioTitle: string;
  blob: Blob;
  seconds: number;
  date: string;
  quality: string;
}
export interface Favorite {
  id: string;
  text: string;
  date: string;
}
export interface DraftSummary {
  id: string;
  scenarioId: string;
  title: string;
  mode: Draft["mode"];
  scene: number;
  turns: number;
  date: string;
}
interface DraftRow extends DraftSummary {
  data: PackedDraft;
}
function draftRow(draft: Draft & { id: string }): DraftRow {
  return {
    id: draft.id, scenarioId: draft.scenario.id, title: draft.scenario.title, mode: draft.mode,
    scene: draft.carry?.scene ?? 1, turns: draft.messages.filter((message) => message.role === "user").length,
    date: draft.date, data: packDraft(draft),
  };
}
type DraftIndex = [string, string, string, string, Draft["mode"], number, number];
interface RehearsalDB extends DBSchema {
  drafts: { key: string; value: DraftRow; indexes: { byDate: DraftIndex } };
  scenarioMemory: { key: string; value: ScenarioMemory };
  attempts: { key: string; value: Attempt };
  recordings: { key: string; value: Recording };
  favorites: { key: string; value: Favorite };
  scenarios: { key: string; value: Scenario };
  notes: { key: string; value: Note };
}
let database: ReturnType<typeof openDB<RehearsalDB>> | undefined;
const db = () =>
  (database ??= openDB<RehearsalDB>("rehearsal-local", 4, {
    // Every upgrade adds stores. Existing rows, identifiers and audio stay intact.
    upgrade(value) {
      for (const name of [
        "attempts",
        "recordings",
        "favorites",
        "scenarios",
        "notes",
        "scenarioMemory",
      ] as const)
        if (!value.objectStoreNames.contains(name))
          value.createObjectStore(name, { keyPath: "id" });
      if (!value.objectStoreNames.contains("drafts")) {
        value.createObjectStore("drafts", { keyPath: "id" }).createIndex(
          "byDate", ["date", "id", "scenarioId", "title", "mode", "scene", "turns"],
        );
      }
    },
    blocked() {
      if (typeof window !== "undefined")
        window.dispatchEvent(new Event("rehearsal-storage-blocked"));
    },
    blocking() {
      void database?.then((value) => value.close());
    },
  }));
let migration: Promise<void> | undefined;
function migrateLegacyDraft() {
  return migration ??= (async () => {
    const draft = loadLegacyDraft();
    if (!draft) return;
    const id = draft.id ?? "00000000-0000-4000-8000-000000000001";
    const value = await db();
    const row = draftRow({ ...draft, id, branchId: draft.branchId ?? id });
    const tx = value.transaction("drafts", "readwrite");
    try {
      if (!await tx.store.get(id)) await tx.store.add(row);
      await tx.done;
    } catch (error) {
      await tx.done.catch(() => undefined);
      throw error;
    }
    if (!decodeDraft((await value.get("drafts", id))?.data)) throw new Error("Не удалось проверить перенесённый черновик.");
    localStorage.removeItem(LEGACY_DRAFT_KEY);
  })().catch((error: unknown) => {
    migration = undefined;
    throw error;
  });
}
export interface ScenarioMemory {
  id: string;
  title: string;
  facts: string[];
  date: string;
  sensitive: boolean;
}
/** 4.0 §7: записи старше срока хранения. 0 дней — ничего не устаревает. */
export function expiredIds<T extends { id: string; date: string }>(items: readonly T[], days: number, now = Date.now()): string[] {
  if (!days) return [];
  const cutoff = now - days * 86_400_000;
  return items.filter((x) => Date.parse(x.date) < cutoff).map((x) => x.id);
}
export const storage = {
  async drafts(): Promise<DraftSummary[]> {
    await migrateLegacyDraft();
    const store = (await db()).transaction("drafts").store.index("byDate");
    const summaries: DraftSummary[] = [];
    for (let cursor = await store.openKeyCursor(undefined, "prev"); cursor; cursor = await cursor.continue()) {
      const [date, id, scenarioId, title, mode, scene, turns] = cursor.key;
      summaries.push({ date, id, scenarioId, title, mode, scene, turns });
    }
    return summaries;
  },
  async draft(id: string) {
    return decodeDraft((await (await db()).get("drafts", id))?.data);
  },
  async saveDraft(draft: Draft & { id: string }) {
    await (await db()).put("drafts", draftRow(draft));
  },
  async deleteDraft(id: string) {
    await (await db()).delete("drafts", id);
  },
  async scenarioMemories() {
    return await (await db()).getAll("scenarioMemory");
  },
  async scenarioMemory(id: string) {
    return await (await db()).get("scenarioMemory", id);
  },
  async saveScenarioMemory(value: ScenarioMemory) {
    await (
      await db()
    ).put("scenarioMemory", { ...value, facts: normalizeMemory(value.facts) });
  },
  async attempts() {
    return (await (await db()).getAll("attempts")).sort((a, b) =>
      b.date.localeCompare(a.date),
    );
  },
  async recordings() {
    return (await (await db()).getAll("recordings")).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
  },
  async favorites() {
    return (await (await db()).getAll("favorites")).sort((a, b) =>
      b.date.localeCompare(a.date),
    );
  },
  async scenarios() {
    return await (await db()).getAll("scenarios");
  },
  async disputeHabit(attemptId: string, habit: string, disputed: boolean) {
    const tx = (await db()).transaction("attempts", "readwrite");
    const attempt = await tx.store.get(attemptId);
    if (attempt) {
      const habits = new Set(attempt.disputedHabits);
      if (disputed) habits.add(habit);
      else habits.delete(habit);
      await tx.store.put({ ...attempt, disputedHabits: [...habits] });
    }
    await tx.done;
  },
  async finishAttempt(value: Attempt) {
    const tx = (await db()).transaction(["attempts", "drafts"], "readwrite");
    try {
      await tx.objectStore("attempts").put(value);
      await tx.objectStore("drafts").delete(value.id);
      await tx.done;
    } catch (error) {
      try { tx.abort(); } catch { /* Already inactive. */ }
      await tx.done.catch(() => undefined);
      throw error;
    }
  },
  async saveRecording(value: Recording) {
    await (await db()).put("recordings", value);
  },
  async saveFavorite(text: string) {
    if (!text.trim()) return;
    await (
      await db()
    ).put("favorites", {
      id: crypto.randomUUID(),
      text: text.trim(),
      date: new Date().toISOString(),
    });
  },
  async notes() {
    return (await (await db()).getAll("notes")).sort((a, b) =>
      b.date.localeCompare(a.date),
    );
  },
  async saveNote(value: Note) {
    await (await db()).put("notes", value);
  },
  async saveScenario(value: Scenario) {
    await (await db()).put("scenarios", value);
  },
  async remove(
    store:
      | "attempts"
      | "recordings"
      | "favorites"
      | "scenarios"
      | "notes"
      | "scenarioMemory",
    id: string,
  ) {
    const store_ = await db();
    await store_.delete(store, id);
    // 7.0 §28: удаление своего сценария удаляет и его сохранённую память.
    if (store === "scenarios") {
      await migrateLegacyDraft();
      const tx = store_.transaction(["scenarioMemory", "drafts"], "readwrite");
      await tx.objectStore("scenarioMemory").delete(id);
      const drafts = tx.objectStore("drafts");
      for (const draft of await drafts.getAll()) {
        if (draft.scenarioId === id) await drafts.delete(draft.id);
      }
      await tx.done;
    }
  },
  /** Удаляет попытки и записи старше срока; возвращает число удалённых. */
  async applyRetention(days: number) {
    if (!days) return 0;
    const store = await db();
    const attempts = expiredIds(await store.getAll("attempts"), days);
    const recordings = expiredIds(await store.getAll("recordings"), days);
    for (const id of attempts) await store.delete("attempts", id);
    for (const id of recordings) await store.delete("recordings", id);
    return attempts.length + recordings.length;
  },
  async clearRecordings() {
    await (await db()).clear("recordings");
  },
  async clear() {
    if (migration) await migration.catch(() => undefined);
    const value = await db();
    const tx = value.transaction(
      [
        "attempts",
        "recordings",
        "favorites",
        "scenarios",
        "notes",
        "scenarioMemory",
        "drafts",
      ],
      "readwrite",
    );
    for (const name of tx.objectStoreNames) await tx.objectStore(name).clear();
    await tx.done;
    localStorage.removeItem(LEGACY_DRAFT_KEY);
  },
};
export async function download(value: Blob, filename: string) {
  if (isAndroid) {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("Не удалось прочитать файл."));
      reader.readAsDataURL(value);
    });
    await native.exportFile({
      filename,
      mimeType: value.type || "application/octet-stream",
      base64,
    });
    return;
  }
  const url = URL.createObjectURL(value);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const readableDate = (date: string) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
export const duration = (seconds: number) =>
  `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0")}`;
