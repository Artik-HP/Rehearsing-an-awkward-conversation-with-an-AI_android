import { useEffect, useId, useRef, useState } from "react";
import { helpById } from "../help/entries";

/**
 * 5.1 §9: универсальная подсказка ⓘ. Открывается нажатием/касанием или
 * клавишами Enter/Space, закрывается кнопкой, Escape или нажатием рядом.
 * Не исчезает сама. Текст — из реестра src/help/entries.ts.
 */
/** Переход к статье справки по умолчанию: раздел «Справка» прочитает фокус из sessionStorage. */
export function openGuide(guideId: string) {
  try {
    sessionStorage.setItem("help-focus", guideId);
  } catch {
    /* ignore */
  }
  location.hash = "help";
}
export function HelpTip({ id, onGuide = openGuide }: { id: string; onGuide?: (guideId: string) => void }) {
  const entry = helpById(id);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  if (!entry) return null;
  return (
    <span className="help-tip" ref={box}>
      <button
        type="button"
        className="help-tip-button"
        aria-label={`Подсказка: ${entry.title}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        ⓘ
      </button>
      {open && (
        <span id={panelId} role="dialog" aria-label={entry.title} className="help-tip-panel">
          <strong>{entry.title}</strong>
          <span>{entry.description}</span>
          {entry.example && (
            <span className="help-tip-example">Например: {entry.example}</span>
          )}
          <span className="help-tip-actions">
            {entry.relatedGuideId && onGuide && (
              <button type="button" className="text-button" onClick={() => onGuide(entry.relatedGuideId!)}>
                Подробнее в справке
              </button>
            )}
            <button type="button" className="text-button" onClick={() => setOpen(false)}>
              Закрыть
            </button>
          </span>
        </span>
      )}
    </span>
  );
}
