/**
 * 5.0 §19: локальная техническая диагностика. Хранит только тип события,
 * код и длительность — без текста разговоров, имён и сценариев.
 * Никуда не отправляется; пользователь может посмотреть и очистить.
 */
const KEY = "rehearsal-diagnostics";
const MAX = 200;
export type DiagnosticKind = "ai-ok" | "ai-error" | "ai-fallback" | "recording-error" | "storage-error";
export interface DiagnosticEvent {
  kind: DiagnosticKind;
  /** Короткий машинный код (например, «timeout», «422»), без пользовательского текста. */
  code?: string;
  ms?: number;
  at: string;
}
const safeCode = (code?: string) => (code ? code.replace(/[^\w.-]/g, "").slice(0, 32) : undefined);
export function recordDiagnostic(kind: DiagnosticKind, code?: string, ms?: number): void {
  try {
    const list: DiagnosticEvent[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    list.push({ kind, code: safeCode(code), ms: ms === undefined ? undefined : Math.round(ms), at: new Date().toISOString() });
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    /* диагностика не должна ломать приложение */
  }
}
export function readDiagnostics(): DiagnosticEvent[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
export function clearDiagnostics(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
export function summarize(list: readonly DiagnosticEvent[]) {
  const ok = list.filter((e) => e.kind === "ai-ok" && typeof e.ms === "number").map((e) => e.ms!) .sort((a, b) => a - b);
  const median = ok.length ? ok[Math.floor(ok.length / 2)] : undefined;
  const errors = list.filter((e) => e.kind !== "ai-ok").length;
  return { total: list.length, aiMedianMs: median, errors };
}
/** Код ошибки из сообщения: только цифры статуса или ключевое слово таймаута. */
export function errorCode(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.match(/\b[45]\d\d\b/)?.[0] ?? (/тайм|timeout/i.test(text) ? "timeout" : /сеть|network|fetch/i.test(text) ? "network" : "other");
}
