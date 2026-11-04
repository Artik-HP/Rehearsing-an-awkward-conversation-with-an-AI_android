import { useEffect, useState } from "react";
import { storage } from "../lib/storage";
import type { ScenarioMemory } from "../lib/storage";
export function MemorySettings({
  enabled,
  onToggle,
  notify,
}: {
  enabled: boolean;
  onToggle: (value: boolean) => void;
  notify: (value: string) => void;
}) {
  const [items, setItems] = useState<ScenarioMemory[]>([]);
  const [error, setError] = useState("");
  const load = () =>
    void storage
      .scenarioMemories()
      .then(setItems)
      .catch(() => setError("Не удалось открыть память сценариев."));
  useEffect(() => {
    load();
    const clear = () => setItems([]);
    window.addEventListener("rehearsal-data-cleared", clear);
    return () => window.removeEventListener("rehearsal-data-cleared", clear);
  }, []);
  return (
    <section className="surface">
      <h2>Память сценариев</h2>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onToggle(event.target.checked)}
        />
        Разрешить память между тренировками одного сценария
      </label>
      <p className="micro-copy">
        По умолчанию выключена. Сохранение требует отдельного выбора в
        репетиции. Это заметки о вымышленном разговоре; скрытый профиль личности
        не создаётся.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {items.length === 0 ? (
        <p className="muted">Сохранённой памяти сценариев нет.</p>
      ) : (
        items.map((item) => (
          <article key={item.id} className="memory-panel">
            <h3>{item.title}</h3>
            <label>
              Заметки, по одной на строку
              <textarea
                rows={4}
                aria-label={`Память сценария ${item.title}`}
                value={item.facts.join("\n")}
                maxLength={3600}
                onChange={(event) =>
                  setItems((values) =>
                    values.map((value) =>
                      value.id === item.id
                        ? { ...value, facts: event.target.value.split("\n") }
                        : value,
                    ),
                  )
                }
              />
            </label>
            <div className="button-row">
              <button
                className="button secondary"
                onClick={() =>
                  void storage
                    .saveScenarioMemory({
                      ...item,
                      date: new Date().toISOString(),
                    })
                    .then(() => notify("Память исправлена."))
                    .catch(() => setError("Изменения не сохранены."))
                }
              >
                Сохранить исправления
              </button>
              <button
                className="button subtle danger"
                onClick={() =>
                  void storage
                    .remove("scenarioMemory", item.id)
                    .then(() => {
                      load();
                      notify("Память сценария удалена.");
                    })
                    .catch(() => setError("Не удалось удалить память."))
                }
              >
                Удалить память
              </button>
            </div>
          </article>
        ))
      )}
    </section>
  );
}
