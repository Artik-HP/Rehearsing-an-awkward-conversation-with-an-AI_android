import { openDB } from "idb";
import { isAndroid, native } from "./native";
import type { DBSchema } from "idb";
import type { Difficulty, Message, Outcome, Scenario, SimState } from "../../shared/types";

export interface Attempt {
  id: string;
  scenario: Scenario;
  messages: Message[];
  difficulty: Difficulty;
  mode: "offline" | "ai";
  date: string;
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
  attempts: { key: string; value: Attempt };
  recordings: { key: string; value: Recording };
  favorites: { key: string; value: Favorite };
  scenarios: { key: string; value: Scenario };
  notes: { key: string; value: Note };
}
let database: ReturnType<typeof openDB<RehearsalDB>> | undefined;
const db = () =>
  (database ??= openDB<RehearsalDB>("rehearsal-local", 2, {
    // Обновление 1 → 2 только добавляет хранилище заметок: данные пользователя не трогаются.
    upgrade(value) {
      for (const name of [
        "attempts",
        "recordings",
        "favorites",
        "scenarios",
        "notes",
      ] as const)
        if (!value.objectStoreNames.contains(name))
          value.createObjectStore(name, { keyPath: "id" });
    },
  }));
export const storage = {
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
    store: "attempts" | "recordings" | "favorites" | "scenarios" | "notes",
    id: string,
  ) {
    await (await db()).delete(store, id);
  },
  async clearRecordings() {
    await (await db()).clear("recordings");
  },
  async clear() {
    const value = await db();
    const tx = value.transaction(
      ["attempts", "recordings", "favorites", "scenarios", "notes"],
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
