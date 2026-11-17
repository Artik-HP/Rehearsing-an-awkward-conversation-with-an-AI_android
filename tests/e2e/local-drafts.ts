import type { Page } from "@playwright/test";
import type { PackedDraft } from "../../src/lib/draft";

export function currentDraft(page: Page, patch?: { startedAt?: string; stripConsent?: boolean }): Promise<PackedDraft | undefined> {
  return page.evaluate(async (patch) => {
    const request = indexedDB.open("rehearsal-local");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      if (!db.objectStoreNames.contains("drafts")) return undefined;
      const tx = db.transaction("drafts", patch ? "readwrite" : "readonly");
      const completed = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      const store = tx.objectStore("drafts");
      const read = store.getAll();
      const rows = await new Promise<{ date: string; data: PackedDraft }[]>((resolve, reject) => {
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
      const row = rows.sort((a, b) => b.date.localeCompare(a.date))[0];
      if (row && patch) {
        if (patch.startedAt) row.data.startedAt = patch.startedAt;
        if (patch.stripConsent) delete row.data.sensitiveSaveConsent;
        store.put(row);
      }
      await completed;
      return row?.data;
    } finally {
      db.close();
    }
  }, patch);
}
