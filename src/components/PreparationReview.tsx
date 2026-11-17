import { useState } from "react";
import { sensitiveContext } from "../../shared/conversation-safety";
import type { Message, Scenario } from "../../shared/types";
import { practiceEvidence } from "../domain/guided-practice";
import { storage } from "../lib/storage";
import type { Branch } from "../lib/storage";

const fields = [
  ["opening", "Первая фраза"],
  ["question", "Что уточнить"],
  ["boundary", "Моя граница"],
  ["next", "Следующий шаг"],
] as const;

export function PreparationReview({
  scenario,
  messages,
  branch,
  privateMode,
  canRepeat,
  onRepeat,
  onQuote,
  onTransfer,
}: {
  scenario: Scenario;
  messages: readonly Message[];
  branch?: Branch;
  privateMode: boolean;
  canRepeat: boolean;
  onRepeat: (index: number) => void;
  onQuote: (index: number) => void;
  onTransfer?: (practicedCondition: boolean) => void;
}) {
  const [plan, setPlan] = useState({ opening: "", question: "", boundary: scenario.setup?.guidedBoundary ?? "", next: "" });
  const [noteId] = useState(() => crypto.randomUUID());
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<"editing" | "saving" | "saved" | "failed">("editing");
  const evidence = practiceEvidence(messages);
  const first = evidence.find((item) => item.intent !== "unknown") ?? evidence[0];
  const selection = [...new Map(evidence.map((item) => [item.intent, item])).values()].slice(0, 3);
  const text = fields.map(([id, label]) => plan[id].trim() && `${label}: ${plan[id].trim()}`).filter(Boolean).join("\n\n");
  const sensitive = sensitiveContext({ ...scenario, context: text });
  const happened = evidence.some((item) => item.intent === "condition");
  const previous = scenario.setup?.guidedTransfer;
  const before = branch && practiceEvidence(branch.messages.slice(branch.fromIndex)).at(0);
  const after = branch && practiceEvidence(messages.slice(branch.fromIndex)).at(0);

  async function save() {
    if (privateMode || !text || (sensitive && !consent) || state === "saving") return;
    setState("saving");
    try {
      await storage.saveNote({ id: noteId, kind: "plan", title: scenario.title, text, date: new Date().toISOString() });
      setState("saved");
    } catch {
      setState("failed");
    }
  }

  return (
    <section className="surface guided-review" aria-label="Подготовка к реальному разговору">
      <h3>Что произошло в разговоре</h3>
      {selection.length ? <ul>{selection.map((item) => (
        <li key={item.index}>
          <button type="button" className="text-button" onClick={() => onQuote(item.index)}>{item.label} · открыть реплику</button>
          <blockquote>«{item.quote}»</blockquote>
          <p>Ответ собеседника: «{item.answer}»</p>
        </li>
      ))}</ul> : <p>Для разбора нужна реплика и ответ собеседника.</p>}
      {before && after && (
        <p>{before.intent === after.intent
          ? "В обеих попытках вы использовали один и тот же приём. Ниже можно сравнить ответы собеседника."
          : `На развилке изменился приём. Первая попытка: ${before.label.toLowerCase()}. Повтор: ${after.label.toLowerCase()}.`}</p>
      )}
      {canRepeat && first && <button type="button" className="button subtle" onClick={() => onRepeat(first.index)}>Попробовать другую формулировку</button>}
      <h3>Памятка для реального разговора</h3>
      <div className="guided-form">
        {fields.map(([id, label]) => (
          <label key={id}>{label}<textarea rows={2} maxLength={500} value={plan[id]} disabled={state === "saving"} onChange={(event) => {
            setPlan({ ...plan, [id]: event.target.value });
            setState("editing");
          }} /></label>
        ))}
      </div>
      {first && <button type="button" className="text-button" disabled={state === "saving"} onClick={() => {
        setPlan({ ...plan, opening: first.quote.slice(0, 500) });
        setState("editing");
      }}>Взять свою реплику в памятку</button>}
      {sensitive && !privateMode && <label className="checkbox"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />Разрешаю сохранить чувствительные подробности памятки</label>}
      {!privateMode && (
        <button type="button" className="button primary" disabled={!text || state === "saving" || state === "saved" || (sensitive && !consent)} onClick={() => void save()}>
          Сохранить памятку
        </button>
      )}
      {state === "saved" && <p aria-live="polite">Памятка в разделе «Прогресс → Мои заметки».</p>}
      {state === "failed" && <p role="alert">Памятку не удалось сохранить. Можно повторить запись.</p>}
      {privateMode && <p>В приватном режиме памятка доступна до закрытия экрана.</p>}
      {previous && <p>Условие было обозначено в предыдущей тренировке: {previous === "yes" ? "да" : "нет"}. В этой: {happened ? "да" : "нет"}.</p>}
      {onTransfer && <button type="button" className="button subtle" disabled={state === "saving"} onClick={() => onTransfer(happened)}>Потренировать условное предложение в другой ситуации</button>}
    </section>
  );
}
