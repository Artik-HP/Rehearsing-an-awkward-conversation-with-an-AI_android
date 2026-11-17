import { useRef, useState } from "react";
import { storage } from "../lib/storage";
import { sensitiveContext } from "../../shared/conversation-safety";

export interface ReviewClaim {
  label: string;
  text: string;
  source?: { quote: string; index: number };
}
/** A user correction is kept alongside a model claim, never silently merged into it. */
export function ReviewReflection({
  claims,
  title,
  allowSave,
  notify,
  onSource,
}: {
  claims: ReviewClaim[];
  title: string;
  allowSave: boolean;
  notify: (text: string) => void;
  onSource?: (index: number) => void;
}) {
  const [selected, setSelected] = useState(0);
  const [reconsidered, setReconsidered] = useState<{ index: number; comment: string }>();
  type Reflection = {
    position: "disagree" | "context" | "agree";
    comment: string;
    consent: boolean;
    saved: boolean;
  };
  const [entries, setEntries] = useState<Record<number, Reflection>>({});
  const ids = useRef<Record<number, string>>({});
  const { position, comment, consent, saved } = entries[selected] ?? {
    position: "disagree",
    comment: "",
    consent: false,
    saved: false,
  };
  const change = (value: Partial<Reflection>) =>
    setEntries((previous) => ({
      ...previous,
      [selected]: {
        ...(previous[selected] ?? {position:'disagree',comment:'',consent:false,saved:false}),
        ...value,
      },
    }));
  const setPosition = (value: Reflection["position"]) =>
    change({ position: value });
  const setComment = (value: string) => change({ comment: value });
  const setConsent = (value: boolean) => change({ consent: value });
  const setSaved = (value: boolean) => change({ saved: value });
  const claim = claims[selected];
  const sensitive = sensitiveContext({
    title,
    context: `${claim?.text ?? ""} ${comment}`,
  });
  if (!claim) return null;
  async function save() {
    if (!allowSave || !comment.trim() || (sensitive && !consent)) return;
    const noteId = ids.current[selected] ?? crypto.randomUUID();
    ids.current[selected] = noteId;
    try {
      await storage.saveNote({
        id: noteId,
        kind: "memo",
        title: `Мой взгляд: ${title}`.slice(0, 200),
        date: new Date().toISOString(),
        text: [
          `Вывод ИИ (${claim.label}): ${claim.text}`,
          `Моя отметка: ${position === "disagree" ? "не согласен" : position === "context" ? "нужен контекст" : "согласен"}`,
          `Мой комментарий: ${comment.trim()}`,
        ].join("\n\n"),
      });
      setSaved(true);
      notify("Ваш комментарий сохранён в заметках.");
    } catch {
      notify("Комментарий не сохранён: хранилище недоступно.");
    }
  }
  return (
    <section className="reflection-panel">
      <h3>Разбор можно оспорить</h3>
      <p className="micro-copy">
        ИИ видит только переданный текст. Отметьте неточный вывод и добавьте
        свой контекст — исходный ответ останется видимым.
      </p>
      <label>
        Какой вывод хотите дополнить?
        <select
          aria-label="Вывод для комментария"
          value={selected}
          onChange={(event) => {
            setSelected(Number(event.target.value));
          }}
        >
          {claims.map((item, index) => (
            <option key={index} value={index}>
              {item.label}: {item.text.slice(0, 100)}
            </option>
          ))}
        </select>
      </label>
      <blockquote>{claim.text}</blockquote>
      <label>
        Моя отметка
        <select
          aria-label="Моя отметка о разборе"
          value={position}
          onChange={(event) => {
            setPosition(event.target.value as typeof position);
            setSaved(false);
          }}
        >
          <option value="disagree">Не согласен</option>
          <option value="context">Не хватает контекста</option>
          <option value="agree">Согласен</option>
        </select>
      </label>
      <label>
        Мой контекст
        <textarea
          aria-label="Мой комментарий к разбору"
          rows={3}
          maxLength={1200}
          value={comment}
          onChange={(event) => {
            setComment(event.target.value);
            setSaved(false);
          }}
          placeholder="Что модель упустила или поняла неверно?"
        />
      </label>
      {claim.source && (
        <>
          <button type="button" className="button subtle" disabled={!comment.trim()} onClick={() => setReconsidered({ index: selected, comment: comment.trim() })}>
            Пересмотреть по моему контексту
          </button>
          {reconsidered?.index === selected && reconsidered.comment === comment.trim() && (
            <section aria-label="Пересмотр вывода">
              <p>Источник: «{claim.source.quote}»</p>
              <p>Ваше уточнение: {reconsidered.comment}</p>
              <p>Сопоставьте исходный вывод с уточнением. Ваше объяснение относится к этой реплике.</p>
              {onSource && <button type="button" className="text-button" onClick={() => onSource(claim.source!.index)}>Открыть реплику</button>}
            </section>
          )}
        </>
      )}
      {allowSave && sensitive && (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          Разрешаю сохранить чувствительные подробности этого комментария на
          устройстве
        </label>
      )}
      <button
        className="button secondary"
        disabled={!allowSave || !comment.trim() || (sensitive && !consent)}
        onClick={() => void save()}
      >
        {saved ? "Комментарий сохранён" : "Сохранить мой комментарий"}
      </button>
      {!allowSave && (
        <p className="micro-copy">
          Комментарий остаётся на этом экране. Для этой попытки постоянное
          сохранение отключено.
        </p>
      )}
      <p className="micro-copy">
        Комментарий не отправляется в облако. Сохранённые комментарии доступны в
        «Прогресс → Мои заметки».
      </p>
    </section>
  );
}
