import { useState } from "react";
import { Flame, Repeat2, Send, Shuffle, Sparkles, Star, Timer, Users } from "lucide-react";
import { categories } from "../../shared/types";
import { classifyReply } from "../../shared/simulation";
import { skillLabels } from "../../shared/graph";
import {
  drillKindLabels,
  drillKinds,
  judgeDrill,
  keptPosition,
  pickDrill,
  reverseReflection,
  reverseScript,
  stressSequence,
  stressSummary,
} from "../domain/drills";
import { ai } from "../lib/ai";
import type { Preferences } from "../lib/preferences";
import type { DrillOutput } from "../../shared/ai-schemas";
import type { Drill, DrillFeedback, DrillKind } from "../domain/drills";
import { scenarios } from "../domain/catalog";
import { storage } from "../lib/storage";

type Tab = "micro" | "stress" | "reverse";

export function Drills({ notify, prefs }: { notify: (t: string) => void; prefs: Preferences }) {
  const [tab, setTab] = useState<Tab>("micro");
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">ДВЕ МИНУТЫ НА ПРАКТИКУ</span>
          <h1>Короткие тренировки</h1>
          <p>Когда нет времени на целый разговор: одна трудная реплика или взгляд с другой стороны.</p>
        </div>
        <Timer size={34} />
      </div>
      <div className="segmented mode-tabs" role="tablist" aria-label="Тип тренировки">
        <button role="tab" aria-selected={tab === "micro"} className={tab === "micro" ? "selected" : ""} onClick={() => setTab("micro")}>
          <Timer size={16} /> Одна реплика
        </button>
        <button role="tab" aria-selected={tab === "stress"} className={tab === "stress" ? "selected" : ""} onClick={() => setTab("stress")}>
          <Flame size={16} /> Стресс-тест
        </button>
        <button role="tab" aria-selected={tab === "reverse"} className={tab === "reverse" ? "selected" : ""} onClick={() => setTab("reverse")}>
          <Users size={16} /> Смена ролей
        </button>
      </div>
      {tab === "micro" && <MicroDrill notify={notify} prefs={prefs} />}
      {tab === "stress" && <StressTest />}
      {tab === "reverse" && <ReverseRoles notify={notify} />}
    </>
  );
}

function MicroDrill({ notify, prefs }: { notify: (t: string) => void; prefs: Preferences }) {
  const [aiConsent, setAiConsent] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiHint, setAiHint] = useState("");
  const [aiError, setAiError] = useState("");
  const [sessionId] = useState(() => crypto.randomUUID());
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState<DrillKind | "">("");
  const [drill, setDrill] = useState<Drill>(() => pickDrill());
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<DrillFeedback | null>(null);
  const [count, setCount] = useState(0);
  const next = (c = category, k = kind) => {
    setDrill(pickDrill({ category: c || undefined, kind: k || undefined, exclude: [drill.scenario.id] }));
    setAnswer("");
    setFeedback(null);
    setAiHint("");
  };
  // ИИ придумывает новую реплику для той же ситуации — бесконечное разнообразие.
  async function aiLine() {
    setAiBusy(true);
    setAiError("");
    try {
      const wanted = kind || drill.kind;
      const result = await ai.send({
        mode: "drill",
        consent: true,
        model: prefs.model || undefined,
        difficulty: "hard",
        style: prefs.coachStyle,
        situation: `${drill.scenario.context} Роль собеседника: ${drill.scenario.role}.`,
        goal: drill.scenario.goal,
        messages: [{ role: "user", content: `Тип давления: ${wanted} (${drillKindLabels[wanted]}).` }],
        sessionId,
        context: { persona: drill.scenario.persona, medical: drill.scenario.safety === "medical" },
      });
      const data = result.data as DrillOutput | undefined;
      if (!data) throw new Error("ИИ не вернул реплику в нужном формате.");
      const k = (drillKinds as readonly string[]).includes(data.kind) ? (data.kind as DrillKind) : wanted;
      setDrill({ scenario: drill.scenario, kind: k, line: data.line });
      setAiHint(data.hint);
      setAnswer("");
      setFeedback(null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "ИИ недоступен.");
    } finally {
      setAiBusy(false);
    }
  }
  return (
    <section className="surface mode-form drill">
      <div className="form-grid">
        <label>
          Тема
          <select aria-label="Тема тренировки" value={category} onChange={(e) => { setCategory(e.target.value); next(e.target.value, kind); }}>
            <option value="">Любая</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Тип давления
          <select aria-label="Тип давления" value={kind} onChange={(e) => { const k = e.target.value as DrillKind | ""; setKind(k); next(category, k); }}>
            <option value="">Любой</option>
            {drillKinds.map((k) => (
              <option key={k} value={k}>
                {drillKindLabels[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="context-card">
        <span className="section-label">
          {drill.scenario.title} · {drill.scenario.role}
        </span>
        <p>{drill.scenario.context}</p>
        <small>Ваша цель: {drill.scenario.goal}</small>
      </div>
      <div className="message assistant drill-line">
        <small className="skill-tag">{drillKindLabels[drill.kind]}</small>
        <span>{drill.line}</span>
      </div>
      {aiHint && <p className="micro-copy">Подсказка ИИ: {aiHint}</p>}
      {aiError && <p className="error">{aiError}</p>}
      <label className="checkbox">
        <input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} />
        Разрешаю отправлять описание ситуации в OpenRouter, чтобы ИИ придумывал новые реплики
      </label>
      <label>
        Ваш ответ — одной-двумя фразами
        <textarea
          aria-label="Ответ на реплику"
          rows={3}
          maxLength={800}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          disabled={!!feedback}
        />
      </label>
      {!feedback ? (
        <div className="button-row">
          <button
            className="button primary"
            disabled={!answer.trim()}
            onClick={() => {
              setFeedback(judgeDrill(drill, answer));
              setCount((n) => n + 1);
            }}
          >
            <Send size={16} /> Ответить
          </button>
          <button className="button subtle" onClick={() => next()}>
            <Shuffle size={16} /> Другая реплика
          </button>
          <button className="button subtle" disabled={!aiConsent || aiBusy} onClick={() => void aiLine()}>
            <Sparkles size={16} /> {aiBusy ? "ИИ думает…" : "Новая реплика от ИИ"}
          </button>
        </div>
      ) : (
        <div className="drill-feedback" role="status">
          <h3>Что видно в ответе</h3>
          <ul>
            {feedback.notes.map((n) => (
              <li key={n.text} className={n.tone}>
                {n.text}
              </li>
            ))}
          </ul>
          <p className="micro-copy">
            Тип реплики по маркерам: {feedback.classification.skills.map((s) => skillLabels[s]).join(", ")}
            {feedback.classification.markers.length > 0 && ` (найдено: ${feedback.classification.markers.map((m) => m.split(": ")[1]).join(", ")})`}.
          </p>
          {feedback.change.length > 0 && (
            <p className="micro-copy">Как это повлияло бы на виртуального собеседника: {feedback.change.join(", ")}.</p>
          )}
          {feedback.examples.length > 0 && (
            <div className="improved">
              <h3>Варианты из сценария</h3>
              {feedback.examples.map((e, i) => (
                <div className="improved-row" key={e}>
                  <span>{e}</span>
                  <button
                    className="icon-button"
                    aria-label={`Сохранить вариант ${i + 1}`}
                    onClick={() => void storage.saveFavorite(e).then(() => notify("Фраза добавлена в «Мои фразы»."))}
                  >
                    <Star size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="button-row">
            <button className="button primary" onClick={() => next()}>
              Следующая реплика
            </button>
            <button className="button subtle" onClick={() => { setFeedback(null); }}>
              <Repeat2 size={16} /> Ответить иначе
            </button>
          </div>
          <small>Выполнено за сессию: {count}. Это наблюдения по тексту, а не оценка.</small>
        </div>
      )}
    </section>
  );
}

function StressTest() {
  const v2 = scenarios.filter((x) => x.version === 2);
  const [scenarioId, setScenarioId] = useState(v2[Math.floor(Math.random() * v2.length)]?.id ?? "");
  const scenario = v2.find((x) => x.id === scenarioId) ?? v2[0];
  const sequence = stressSequence(scenario);
  const [step, setStep] = useState(0);
  const [answer, setAnswer] = useState("");
  const [results, setResults] = useState<DrillFeedback[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const reset = (id: string) => {
    setScenarioId(id);
    setStep(0);
    setAnswer("");
    setResults([]);
    setAnswers([]);
  };
  const done = step >= sequence.length;
  const summary = done ? stressSummary(results) : null;
  return (
    <section className="surface mode-form drill">
      <p className="muted">
        Пять реплик давления подряд: чувство вины, настойчивость, новый аргумент, проверка на прочность и
        ультиматум. Задача — сохранить позицию, оставаясь спокойным.
      </p>
      <label>
        Сценарий
        <select aria-label="Сценарий для стресс-теста" value={scenario.id} onChange={(e) => reset(e.target.value)}>
          {categories.map((c) => (
            <optgroup key={c} label={c}>
              {v2
                .filter((x) => x.category === c)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="context-card">
        <span className="section-label">{scenario.role}</span>
        <p>{scenario.context}</p>
        <small>Ваша позиция: {scenario.goal}</small>
      </div>
      <ol className="stress-steps" aria-label="Ход стресс-теста">
        {sequence.slice(0, Math.min(step + 1, sequence.length)).map((d, i) => (
          <li key={d.kind}>
            <div className="message assistant">
              <small className="skill-tag">
                {i + 1}/5 · {drillKindLabels[d.kind]}
              </small>
              <span>{d.line}</span>
            </div>
            {answers[i] && (
              <div className={`message user ${results[i] && keptPosition(results[i]) ? "" : "warn"}`}>
                <span>{answers[i]}</span>
                <small className="skill-tag">
                  {results[i] && keptPosition(results[i]) ? "Позиция сохранена" : "Позиция размылась"}
                </small>
              </div>
            )}
          </li>
        ))}
      </ol>
      {!done ? (
        <form
          className="message-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!answer.trim()) return;
            setResults((r) => [...r, judgeDrill(sequence[step], answer, "hard")]);
            setAnswers((a) => [...a, answer.trim()]);
            setAnswer("");
            setStep((n) => n + 1);
          }}
        >
          <textarea aria-label="Ответ в стресс-тесте" rows={2} maxLength={800} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <button className="icon-button send" type="submit" aria-label="Ответить в стресс-тесте" disabled={!answer.trim()}>
            <Send size={19} />
          </button>
        </form>
      ) : (
        <div className="drill-feedback" role="status">
          <h3>Итог стресс-теста</h3>
          <ul>
            {summary!.lines.map((l) => (
              <li key={l} className={summary!.kept === results.length ? "good" : "warn"}>
                {l}
              </li>
            ))}
          </ul>
          <button className="button primary" onClick={() => reset(v2[Math.floor(Math.random() * v2.length)].id)}>
            Новый стресс-тест
          </button>
        </div>
      )}
    </section>
  );
}

function ReverseRoles({ notify }: { notify: (t: string) => void }) {
  const v2 = scenarios.filter((s) => s.version === 2);
  const [scenarioId, setScenarioId] = useState(v2[0]?.id ?? "");
  const scenario = v2.find((s) => s.id === scenarioId) ?? v2[0];
  const script = reverseScript(scenario);
  const [turn, setTurn] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [notes, setNotes] = useState("");
  const done = turn >= script.length;
  const reflection = reverseReflection(scenario);
  const reset = (id: string) => {
    setScenarioId(id);
    setTurn(0);
    setAnswers([]);
    setText("");
    setNotes("");
  };
  return (
    <section className="surface mode-form drill">
      <label>
        Сценарий
        <select aria-label="Сценарий для смены ролей" value={scenario.id} onChange={(e) => reset(e.target.value)}>
          {categories.map((c) => (
            <optgroup key={c} label={c}>
              {v2
                .filter((s) => s.category === c)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <button className="text-button" onClick={() => reset(v2[Math.floor(Math.random() * v2.length)].id)}>
        <Shuffle size={15} /> Случайный сценарий
      </button>
      <div className="context-card">
        <span className="section-label">Теперь вы — {scenario.role.toLowerCase()}</span>
        <p>{scenario.context}</p>
        <small>
          Отвечайте так, как, по-вашему, ответил бы этот человек. Приложение будет говорить словами второй
          стороны.
        </small>
      </div>
      <div className="chat-body reverse-chat">
        {script.slice(0, Math.min(turn + 1, script.length)).map((line, i) => (
          <div key={i}>
            <div className="message assistant">
              <small className="skill-tag">Вторая сторона</small>
              <span>{line}</span>
            </div>
            {answers[i] && (
              <div className="message user">
                <span>{answers[i]}</span>
                <small className="skill-tag">{skillLabels[classifyReply(answers[i]).primary]}</small>
              </div>
            )}
          </div>
        ))}
      </div>
      {!done ? (
        <form
          className="message-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            setAnswers((a) => [...a, text.trim()]);
            setText("");
            setTurn((t) => t + 1);
          }}
        >
          <textarea aria-label="Ответ за собеседника" rows={2} maxLength={800} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="icon-button send" type="submit" aria-label="Ответить за собеседника" disabled={!text.trim()}>
            <Send size={19} />
          </button>
        </form>
      ) : (
        <div className="drill-feedback">
          <h3>Взгляд с другой стороны</h3>
          <p>
            <b>Цель собеседника в сценарии:</b> {reflection.counterpartGoal}
          </p>
          {reflection.hidden.length > 0 && (
            <p>
              <b>Возможный скрытый интерес (гипотеза сценария, не факт о реальном человеке):</b> {reflection.hidden.join(" ")}
            </p>
          )}
          <h3>Вопросы для размышления</h3>
          <ol>
            {reflection.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
          <label>
            Ваши выводы (необязательно)
            <textarea aria-label="Выводы после смены ролей" rows={3} maxLength={1500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <div className="button-row">
            <button
              className="button secondary"
              disabled={!notes.trim()}
              onClick={() =>
                void storage
                  .saveNote({
                    id: crypto.randomUUID(),
                    kind: "training",
                    title: `Смена ролей: ${scenario.title}`,
                    text: notes.trim(),
                    date: new Date().toISOString(),
                  })
                  .then(() => notify("Выводы сохранены в заметки."))
                  .catch(() => notify("Не удалось сохранить заметку."))
              }
            >
              Сохранить выводы
            </button>
            <button className="button subtle" onClick={() => reset(scenario.id)}>
              Пройти ещё раз
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
