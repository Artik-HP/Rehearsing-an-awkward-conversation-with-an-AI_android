import { beforeEach, describe, expect, it } from "vitest";
import { alwaysFree, features, isAvailable } from "../../src/lib/features";
import { clearDiagnostics, errorCode, readDiagnostics, recordDiagnostic, summarize } from "../../src/lib/diagnostics";
import { shouldSaveDraft } from "../../src/lib/draft";

describe("5.0 §20: готовность к тарифам", () => {
  it("удаление, экспорт и приватный режим никогда не платные", () => {
    for (const f of alwaysFree) {
      expect(features[f]).toBe("free");
      expect(isAvailable(f, "free")).toBe(true);
    }
  });
  it("пока тарифы не включены, доступно всё", () => {
    for (const f of Object.keys(features) as (keyof typeof features)[]) expect(isAvailable(f)).toBe(true);
    expect(isAvailable("longConversation", "free")).toBe(false);
  });
});

describe("5.0 §19: локальная диагностика", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    clearDiagnostics();
  });
  it("хранит только тип, код и время — без пользовательского текста", () => {
    recordDiagnostic("ai-error", "Ошибка: «Мне нужно поговорить про долг» 503", 1234.6);
    const [e] = readDiagnostics();
    expect(Object.keys(e).sort()).toEqual(["at", "code", "kind", "ms"]);
    expect(e.code).not.toMatch(/[а-я]/i);
    expect(e.ms).toBe(1235);
  });
  it("код ошибки извлекается без текста", () => {
    expect(errorCode(new Error("Провайдер вернул 503"))).toBe("503");
    expect(errorCode(new Error("Таймаут ответа"))).toBe("timeout");
  });
  it("сводка считает медиану ответа и ошибки", () => {
    for (const ms of [1000, 3000, 2000]) recordDiagnostic("ai-ok", undefined, ms);
    recordDiagnostic("ai-error", "timeout");
    expect(summarize(readDiagnostics())).toMatchObject({ total: 4, aiMedianMs: 2000, errors: 1 });
  });
});

describe("5.0 §14: правила черновика", () => {
  const base = { privateMode: false, sensitive: false, sensitiveConsent: false, finished: false, userTurns: 1, replay: false };
  it("сохраняет обычный незавершённый разговор", () => expect(shouldSaveDraft(base)).toBe(true));
  it("не сохраняет в приватном режиме, после завершения, при просмотре истории и до первой реплики", () => {
    expect(shouldSaveDraft({ ...base, privateMode: true })).toBe(false);
    expect(shouldSaveDraft({ ...base, finished: true })).toBe(false);
    expect(shouldSaveDraft({ ...base, replay: true })).toBe(false);
    expect(shouldSaveDraft({ ...base, userTurns: 0 })).toBe(false);
  });
  it("чувствительный разговор — только с отдельным согласием", () => {
    expect(shouldSaveDraft({ ...base, sensitive: true })).toBe(false);
    expect(shouldSaveDraft({ ...base, sensitive: true, sensitiveConsent: true })).toBe(true);
  });
});
