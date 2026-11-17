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
}
export interface Branch {
  id: string;
  label: string;
  fromIndex: number;
  messages: Message[];
  outcome?: Outcome;
  finalState?: SimState;
  date: string;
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
interface RehearsalDB extends DBSchema {
  scenarioMemory: { key: string; value: ScenarioMemory };
  attempts: { key: string; value: Attempt };
  recordings: { key: string; value: Recording };
  favorites: { key: string; value: Favorite };
  scenarios: { key: string; value: Scenario };
  notes: { key: string; value: Note };
}
let database: ReturnType<typeof openDB<RehearsalDB>> | undefined;
const db = () =>
  (database ??= openDB<RehearsalDB>("rehearsal-local", 3, {
    // Versions 1 → 2 → 3 only add stores. Existing rows, IDs, and audio Blobs stay intact.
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
    },
    blocked() {
      if (typeof window !== "undefined")
        window.dispatchEvent(new Event("rehearsal-storage-blocked"));
    },
    blocking() {
      void database?.then((value) => value.close());
    },
  }));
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
  async saveAttempt(value: Attempt) {
    await (await db()).put("attempts", value);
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
    if (store === "scenarios") await store_.delete("scenarioMemory", id);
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
    const value = await db();
    const tx = value.transaction(
      [
        "attempts",
        "recordings",
        "favorites",
        "scenarios",
        "notes",
        "scenarioMemory",
      ],
      "readwrite",
    );
    for (const name of tx.objectStoreNames) await tx.objectStore(name).clear();
    await tx.done;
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
