import { useEffect, useRef, useState } from "react";
import { X, Timer, Pause, Play } from "lucide-react";
import type { Scenario } from "../../shared/types";
import {
  conversationSafety,
  sensitiveContext,
} from "../../shared/conversation-safety";
import { makeCustomScenario } from "../domain/engine";
import {
  emptyPreparation,
  preparationOpening,
  preparationPlan,
  preparationSteps,
} from "../domain/preparation";
import type { Preparation } from "../domain/preparation";
import type { Preferences } from "../lib/preferences";
import { storage } from "../lib/storage";
import { useDialog } from "../lib/useDialog";

export function QuickPreparation({
  onClose,
  onStart,
  prefs,
  notify,
}: {
  onClose: () => void;
  onStart: (scenario: Scenario) => void;
  prefs: Preferences;
  notify: (text: string) => void;
}) {
  const [minutes, setMinutes] = useState<2 | 5 | 10>(5);
  const [remaining, setRemaining] = useState(300);
  const [running, setRunning] = useState(false);
  const [draft, setDraft] = useState({ ...emptyPreparation });
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [noteId] = useState(() => crypto.randomUUID());
  const endAt = useRef(0);
  const dialog = useDialog(onClose);
  const plan = preparationPlan(draft);
  const sensitive = sensitiveContext({ context: plan });
  const opening = preparationOpening(draft);
  const risk = conversationSafety(plan);
  const valid =
    draft.situation.trim().length >= 10 &&
    draft.goal.trim().length >= 5 &&
    draft.role.trim().length >= 2;
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000));
      setRemaining(left);
      if (!left) setRunning(false);
    };
    tick();
    const id = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running]);
  const update = (name: keyof Preparation, value: string) =>
    setDraft((previous) => ({ ...previous, [name]: value }));
  async function save() {
    if (prefs.privateMode || !valid || (sensitive && !consent)) return;
    try {
      await storage.saveNote({
        id: noteId,
        kind: "plan",
        title: `Подготовка: ${draft.role.trim()}`,
        text: plan,
        date: new Date().toISOString(),
      });
      notify("План сохранён в «Прогресс → Мои заметки».");
    } catch {
      setError("План не сохранён: хранилище недоступно.");
    }
  }
  function start() {
    if (!valid || risk.pause) return;
    const scenario = makeCustomScenario(
      `Разговор: ${draft.role.trim()}`,
      [
        draft.situation,
        `Наблюдение: ${draft.fact}`,
        `Граница: ${draft.boundary}`,
        `Вопрос: ${draft.question}`,
        `Пауза: ${draft.pause}`,
      ]
        .join("\n")
        .slice(0, 1500),
      draft.goal.trim(),
      draft.role.trim(),
    );
    const choice = scenario.nodes[scenario.start]?.choices[0];
    scenario.memory = draft.fact.trim()
      ? [`Пользователь сообщил: ${draft.fact.trim()}`]
      : [];
    scenario.setup = {
      boundary: draft.boundary,
      question: draft.question,
      pause: draft.pause,
    };
    if (choice && opening) choice.text = opening.slice(0, 500);
    if (
      sensitiveContext({ context: plan }) &&
      /врач|диагноз|лечени|медицин/i.test(plan)
    )
      scenario.safety = "medical";
    onStart(scenario);
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="modal preparation-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preparation-title"
        ref={dialog}
      >
        <button
          className="icon-button modal-close"
          aria-label="Закрыть подготовку"
          onClick={onClose}
        >
          <X size={20} />
        </button>
        <span className="eyebrow">РАЗГОВОР СКОРО</span>
        <h2 id="preparation-title">Подготовка за 2, 5 или 10 минут</h2>
        <p className="muted">
          Соберите опору для разговора. Таймер можно остановить; черновик
          остаётся на этом экране и не отправляется в облако.
        </p>
        <div className="preparation-timer">
          <label>
            Время подготовки
            <select
              aria-label="Время подготовки"
              value={minutes}
              onChange={(event) => {
                const value = Number(event.target.value) as 2 | 5 | 10;
                setMinutes(value);
                setRunning(false);
                setRemaining(value * 60);
              }}
            >
              {[2, 5, 10].map((value) => (
                <option key={value} value={value}>
                  {value} {value===2?'минуты':'минут'}
                </option>
              ))}
            </select>
          </label>
          <output aria-label="Осталось времени" role="timer" aria-live="off">
            {Math.floor(remaining / 60)}:
            {String(remaining % 60).padStart(2, "0")}
          </output>
          <button
            className="button secondary"
            onClick={() => {
              if (running) {
                setRemaining(
                  Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000)),
                );
                setRunning(false);
              } else {
                const seconds = remaining || minutes * 60;
                endAt.current = Date.now() + seconds * 1000;
                setRemaining(seconds);
                setRunning(true);
              }
            }}
          >
            {running ? <Pause size={16} /> : <Play size={16} />}{" "}
            {running ? "Пауза таймера" : "Запустить таймер"}
          </button>
        </div>
        {remaining === 0 && (
          <p role="status">
            Время подготовки вышло. Вы можете дописать план без ограничений.
          </p>
        )}
        <details>
          <summary>Шаги на {minutes} минут</summary>
          <ol>
            {preparationSteps[minutes].map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </details>
        <div className="preparation-fields">
          <label>
            С кем разговор
            <input
              aria-label="С кем разговор"
              maxLength={80}
              value={draft.role}
              onChange={(event) => update("role", event.target.value)}
              placeholder="Партнёр, коллега, врач…"
            />
          </label>
          <label>
            Что произошло
            <textarea
              aria-label="Ситуация для подготовки"
              maxLength={700}
              rows={2}
              value={draft.situation}
              onChange={(event) => update("situation", event.target.value)}
            />
          </label>
          <label>
            Один наблюдаемый факт
            <input
              aria-label="Наблюдаемый факт"
              maxLength={200}
              value={draft.fact}
              onChange={(event) => update("fact", event.target.value)}
              placeholder="Мы дважды перенесли встречу"
            />
          </label>
          <label>
            О чём хочу договориться
            <input
              aria-label="Цель подготовки"
              maxLength={300}
              value={draft.goal}
              onChange={(event) => update("goal", event.target.value)}
              placeholder="Выбрать один вечер на этой неделе"
            />
          </label>
          <label>
            Моя граница
            <input
              aria-label="Моя граница"
              maxLength={200}
              value={draft.boundary}
              onChange={(event) => update("boundary", event.target.value)}
            />
          </label>
          <label>
            Что хочу уточнить
            <input
              aria-label="Мой уточняющий вопрос"
              maxLength={200}
              value={draft.question}
              onChange={(event) => update("question", event.target.value)}
            />
          </label>
          <label>
            Фраза для паузы
            <input
              aria-label="Фраза для паузы"
              maxLength={200}
              value={draft.pause}
              onChange={(event) => update("pause", event.target.value)}
            />
          </label>
        </div>
        {opening && (
          <div className="preparation-opening">
            <h3>Моя первая фраза</h3>
            <p>{opening}</p>
            <small>
              Это черновик по вашим словам. Измените его, если он звучит не
              по-вашему.
            </small>
          </div>
        )}
        {risk.pause && (
          <p className="error" role="alert">
            {risk.message}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!prefs.privateMode && sensitive && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            Разрешаю сохранить чувствительные подробности этого плана на
            устройстве
          </label>
        )}
        <div className="button-row">
          <button
            className="button primary"
            disabled={!valid || risk.pause}
            onClick={start}
          >
            <Timer size={17} />
            Порепетировать по плану
          </button>
          <button
            className="button secondary"
            disabled={!valid || prefs.privateMode || (sensitive && !consent)}
            onClick={() => void save()}
          >
            Сохранить план
          </button>
          <button className="button subtle" disabled={!opening||prefs.privateMode||(sensitive&&!consent)} onClick={()=>void storage.saveFavorite(opening).then(()=>notify('Первая фраза добавлена в «Мои фразы».')).catch(()=>setError('Фразу не удалось сохранить.'))}>Сохранить первую фразу</button>
        </div>
        {prefs.privateMode && (
          <p className="micro-copy">
            Приватный режим: постоянное сохранение плана отключено.
          </p>
        )}
      </section>
    </div>
  );
}
