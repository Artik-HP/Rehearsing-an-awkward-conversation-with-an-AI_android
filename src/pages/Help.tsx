import { useEffect, useState } from "react";
import { guide } from "../help/entries";
import { versionLabel } from "../lib/app-version";
import type { GuideId } from "../help/entries";

/** 5.1 §11, §13: справка и руководство внутри приложения с кнопкой «Объясни проще». */
export function Help({ focus, onOnboarding }: { focus?: string; onOnboarding: () => void }) {
  const [simple, setSimple] = useState<Partial<Record<GuideId, boolean>>>({});
  useEffect(() => {
    let target = focus;
    try {
      target ??= sessionStorage.getItem("help-focus") ?? undefined;
      sessionStorage.removeItem("help-focus");
    } catch {
      /* ignore */
    }
    if (target) document.getElementById(`guide-${target}`)?.scrollIntoView({ block: "start" });
  }, [focus]);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">ПОНЯТНО И БЕЗ ТЕРМИНОВ</span>
          <h1>Справка и руководство</h1>
          <p>Что нажимать, что произойдёт и что делать, если что-то не работает.</p>
          <p className="micro-copy">{versionLabel(true)}</p>
        </div>
      </div>
      <nav className="quick-links" aria-label="Разделы справки">
        {guide.map((g) => (
          <a key={g.id} className="button subtle" href={`#help`} onClick={(e) => { e.preventDefault(); document.getElementById(`guide-${g.id}`)?.scrollIntoView({ block: "start" }); }}>
            {g.title}
          </a>
        ))}
        <button className="button subtle" onClick={onOnboarding}>
          Пройти обучение заново
        </button>
      </nav>
      {guide.map((g) => (
        <section key={g.id} id={`guide-${g.id}`} className="surface guide-article">
          <h2>{g.title}</h2>
          <button
            className="text-button"
            aria-pressed={!!simple[g.id]}
            onClick={() => setSimple((s) => ({ ...s, [g.id]: !s[g.id] }))}
          >
            {simple[g.id] ? "Показать подробно" : "Объясни проще"}
          </button>
          {simple[g.id] ? (
            <p className="simple">{g.simple}</p>
          ) : (
            <div>
              {g.body.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}
        </section>
      ))}
    </>
  );
}
