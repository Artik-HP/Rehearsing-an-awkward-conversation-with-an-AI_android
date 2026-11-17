import { useState } from "react";
import {
  AlertTriangle,
  Brain,
  GitBranch,
  LifeBuoy,
  ListChecks,
  MessageSquareQuote,
  Star,
  X,
} from "lucide-react";
import type { Message, SimState } from "../../shared/types";
import { classifyReply, describeLevel } from "../../shared/simulation";
import { skillLabels } from "../../shared/graph";
import { mirrorHabits, turningPoints } from "../../shared/mirror";
import type { MirrorHabit } from "../../shared/mirror";
import { emotionalState, emotionLabels } from "../../shared/emotional-engine";
import type { CharacterEmotion } from "../../shared/emotional-engine";
import type { EvaluateOutput } from "../../shared/ai-schemas";
import { outcomeLabels } from "../domain/analysis";
import type { Report } from "../domain/analysis";
import type { Branch } from "../lib/storage";
import { conversationSafety } from "../../shared/conversation-safety";

/* ------------------------------------------------------------------ */
/* Безопасность                                                        */
/* ------------------------------------------------------------------ */

export const needsSafety = (text: string) => conversationSafety(text).pause;

export function SafetyNotice({
  onStop,
  onClose,
}: {
  onStop: () => void;
  onClose: () => void;
}) {
  return (
    <div className="safety-notice" role="alert">
      <LifeBuoy size={22} />
      <div>
        <strong>Похоже, речь может идти о реальной опасности</strong>
        <p>
          Обычная симуляция приостановлена. Если угроза, насилие или опасные
          симптомы реальны, обратитесь к местным экстренным службам или за
          срочной медицинской помощью. При возможности свяжитесь с человеком,
          который поможет обеспечить безопасность.
        </p>
        <div className="button-row">
          <button className="button primary" onClick={onStop}>
            Остановить симуляцию
          </button>
          <button className="button subtle" onClick={onClose}>
            Вернуться к редактированию текста
          </button>
        </div>
      </div>
      <button
        className="icon-button"
        aria-label="Скрыть предупреждение"
        onClick={onClose}
      >
        <X size={16} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Состояние собеседника                                                */
/* ------------------------------------------------------------------ */

export function StatePanel({
  state,
  previous,
  turn = 0,
}: {
  state: SimState;
  previous?: SimState;
  turn?: number;
}) {
  const current = emotionalState(state, turn);
  const prior = previous
    ? emotionalState(previous, Math.max(0, turn - 1))
    : undefined;
  return (
    <div className="state-panel">
      <div className="section-label">
        <Brain size={16} />
        Модель собеседника
      </div>
      <ul>
        {(Object.keys(emotionLabels) as (keyof CharacterEmotion)[]).map(
          (key) => {
            const delta = prior ? current[key] - prior[key] : 0;
            return (
              <li key={key}>
                <span>{emotionLabels[key]}</span>
                <span className="state-bar" aria-hidden="true">
                  <i style={{ width: `${current[key]}%` }} />
                </span>
                <b>
                  {describeLevel(current[key])}
                  {Math.abs(delta) >= 5 ? (delta > 0 ? " ↑" : " ↓") : ""}
                </b>
              </li>
            );
          },
        )}
      </ul>
      <small>
        Это условные параметры игровой модели, которые управляют поведением
        виртуального персонажа. Они не измеряют эмоции реальных людей и не
        являются диагностикой.
      </small>
    </div>
  );
}

export function MemoryPanel({
  items,
  status,
  onRemove,
  onEdit,
}: {
  items: string[];
  status?: ReadonlyMap<string, "active" | "assumption" | "disputed">;
  onRemove?: (index: number) => void;
  onEdit?: (index: number, text: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="memory-panel">
      <div className="section-label">
        <ListChecks size={16} />
        Память собеседника
      </div>
      <ul>
        {items.map((item, i) => (
          <li key={i}>
            {onEdit ? (
              <textarea
                aria-label={`Исправить пункт памяти ${i + 1}`}
                maxLength={300}
                rows={2}
                value={item}
                onChange={(event) => onEdit(i, event.target.value)}
              />
            ) : (
              <span>{item}</span>
            )}
            {status?.get(item) === "assumption" && <small>Не подтверждено</small>}
            {status?.get(item) === "disputed" && <small>Есть противоречие</small>}
            {onRemove && (
              <button
                className="icon-button"
                aria-label={`Удалить факт ${i + 1}`}
                onClick={() => onRemove(i)}
              >
                <X size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <small>
        Это заметки вымышленного персонажа, включая предположения ИИ. Они не
        являются установленными фактами о реальных людях. Их можно исправить или
        удалить.
      </small>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Один разговор — несколько исходов                                    */
/* ------------------------------------------------------------------ */

export function OutcomesPanel({
  branches,
  current,
}: {
  branches: Branch[];
  current: { messages: Message[]; outcome?: string; state?: SimState };
}) {
  if (!branches.length) return null;
  const rows = [
    ...branches.map((b) => ({
      label: b.label,
      from: b.fromIndex,
      messages: b.messages,
      outcome: b.outcome,
      state: b.finalState,
    })),
    {
      label: "Текущая попытка",
      from: branches.at(-1)!.fromIndex,
      messages: current.messages,
      outcome: current.outcome,
      state: current.state,
    },
  ];
  return (
    <section className="outcomes">
      <h2>
        <GitBranch size={20} /> Один разговор — несколько исходов
      </h2>
      <p className="muted">
        Сравнение показывает, как менялись реакции виртуального собеседника на
        разные формулировки. Это не прогноз поведения реального человека.
      </p>
      {/* 4.0 §12: карта ветвлений — развилки по номеру реплики пользователя. */}
      <div className="branch-map" aria-label="Карта ветвлений">
        <h3>Карта ветвлений</h3>
        <ol>
          {[...new Set(rows.map((r) => r.from))]
            .sort((x, y) => x - y)
            .map((from) => (
              <li key={from}>
                <span>
                  Развилка на реплике {rows[0].messages.slice(0, from + 1).filter((m) => m.role === "user").length}
                </span>
                <ul>
                  {rows
                    .filter((r) => r.from === from)
                    .map((r) => (
                      <li key={r.label}>
                        <strong>{r.label}:</strong> «{(r.messages[r.from]?.content ?? "—").slice(0, 60)}» →{" "}
                        {r.outcome ? outcomeLabels[r.outcome as keyof typeof outcomeLabels] : "не завершено"}
                      </li>
                    ))}
                </ul>
              </li>
            ))}
        </ol>
      </div>
      <div className="outcome-grid">
        {rows.map((row) => {
          const said = row.messages[row.from];
          const answer = row.messages[row.from + 1];
          return (
            <article key={row.label}>
              <h3>{row.label}</h3>
              <p>
                <small>Вы сказали</small>
                {said ? `«${said.content}»` : "—"}
              </p>
              {said && (
                <p>
                  <small>Стратегия по тексту</small>
                  {skillLabels[classifyReply(said.content).primary]}
                </p>
              )}
              <p>
                <small>Реакция</small>
                {answer ? `«${answer.content}»` : "—"}
              </p>
              <p>
                <small>Итог</small>
                {row.outcome
                  ? outcomeLabels[row.outcome as keyof typeof outcomeLabels]
                  : "не завершено"}
              </p>
              {row.state && (
                <p className="state-line">
                  Доверие: {describeLevel(row.state.trust)} · раздражение:{" "}
                  {describeLevel(row.state.irritation)} · готовность к
                  компромиссу: {describeLevel(row.state.openness)}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 3.0 §11: почему разговор развивался так                              */
/* ------------------------------------------------------------------ */

const signed = (v: number) => (v > 0 ? `+${v}` : String(v));
export function WhyView({ messages, onRepeat }: { messages: Message[]; onRepeat?: (index: number) => void }) {
  const points = turningPoints(messages);
  if (!points.length) return null;
  return (
    <section className="why-view">
      <h3>Почему разговор развивался так</h3>
      <p className="muted">
        Реплики, после которых условное состояние виртуального собеседника
        изменилось сильнее всего. Это объяснение модели симуляции, а не
        прогноз поведения реального человека.
      </p>
      <ol>
        {points.map((p) => (
          <li key={p.index}>
            <q>{p.quote}</q>
            {p.reply && <span> → «{p.reply}»</span>}
            <small>
              {" "}
              (доверие {signed(p.trust)}, раздражение {signed(p.irritation)})
            </small>
            {onRepeat && (
              <button className="button subtle" aria-label={`Повторить этот момент: ${p.quote.slice(0, 40)}`} onClick={() => onRepeat(p.index)}>
                Повторить этот момент
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 3.0 §13: «Честное зеркало»                                           */
/* ------------------------------------------------------------------ */

export function useMirror(messages: Message[]): MirrorHabit[] {
  return mirrorHabits(messages);
}
export function MirrorView({ habits, onRepeat }: { habits: MirrorHabit[]; onRepeat?: (index: number) => void }) {
  return (
    <section className="mirror-view">
      <h3>Честное зеркало</h3>
      <p className="muted">
        Наблюдения по вашим репликам в этой попытке — без диагнозов и оценок
        личности. Признаки ищутся по словам и могут ошибаться: ирония, цитата
        чужих слов, контекст. Ниже любой вывод можно оспорить.
      </p>
      {!habits.length && <p>Заметных привычек по этим признакам не найдено. Это не значит, что разговор был идеальным.</p>}
      {habits.map((h) => (
        <details key={h.id} className="note" open>
          <summary>{h.title}</summary>
          <p>{h.observation}</p>
          <ul className="episode-list">
            {h.examples.map((e) => (
              <li key={e.index}>
                <q>{e.quote}</q>
                {onRepeat && (
                  <button className="button subtle" aria-label={`Повторить с реплики: ${e.quote.slice(0, 40)}`} onClick={() => onRepeat(e.index)}>
                    Повторить этот момент
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p>
            <strong>Что попробовать:</strong> {h.suggestion}
          </p>
          <p className="muted">
            <strong>Как найдено:</strong> {h.method}
          </p>
        </details>
      ))}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Разбор                                                               */
/* ------------------------------------------------------------------ */

function QuoteList({
  title,
  items,
  tone,
}: {
  title: string;
  items: { quote: string; note: string }[];
  tone: string;
}) {
  if (!items.length) return null;
  return (
    <div className={`quote-list ${tone}`}>
      <h3>{title}</h3>
      <ul>
        {items.slice(0, 4).map((item, i) => (
          <li key={i}>
            <q>{item.quote}</q>
            <span>{item.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
export function ReportView({
  report,
  onSavePhrase,
}: {
  report: Report;
  onSavePhrase: (text: string) => void;
}) {
  return (
    <div className="report">
      <div className="report-goal">
        <div>
          <small>Что вы хотели получить</small>
          <p>{report.wanted}</p>
        </div>
        <div>
          <small>Чего удалось добиться в симуляции</small>
          <p>{report.achieved}</p>
        </div>
      </div>
      <div className="facts-split">
        <div>
          <h3>Наблюдаемые факты</h3>
          <ul>
            {report.facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Вероятные интерпретации</h3>
          <ul>
            {report.interpretations.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <small>
            Это предположения по тексту. Приложение не знает намерений реальных
            людей.
          </small>
        </div>
      </div>
      <QuoteList title="Что помогло" items={report.helped} tone="good" />
      <QuoteList
        title="Что могло усилить конфликт"
        items={report.risky}
        tone="warn"
      />
      <QuoteList
        title="Где появились оправдания"
        items={report.justifying}
        tone="warn"
      />
      <QuoteList
        title="Где была уступка"
        items={report.overConceding}
        tone="warn"
      />
      <QuoteList
        title="Где была лишняя жёсткость"
        items={report.harsh}
        tone="warn"
      />
      {report.misunderstandings.length > 0 && (
        <div className="quote-list">
          <h3>Где возникло непонимание</h3>
          <ul>
            {report.misunderstandings.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {report.reactions.length > 0 && (
        <details className="reactions">
          <summary>
            <MessageSquareQuote size={16} /> Как собеседник реагировал на
            ключевые реплики
          </summary>
          <ol>
            {report.reactions.map((r, i) => (
              <li key={i}>
                <q>{r.quote}</q> → <span>{r.reaction}</span>
                {r.change.length > 0 && <small> ({r.change.join(", ")})</small>}
              </li>
            ))}
          </ol>
        </details>
      )}
      <div className="improved">
        <h3>Три фразы, которые можно попробовать</h3>
        {report.improved.map((phrase, i) => (
          <div key={phrase} className="improved-row">
            <span>{phrase}</span>
            <button
              className="icon-button"
              aria-label={`Сохранить улучшенную фразу ${i + 1}`}
              onClick={() => onSavePhrase(phrase)}
            >
              <Star size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
export function EvaluationView({ data }: { data: EvaluateOutput }) {
  const block = (
    title: string,
    items: { quote: string; note: string }[],
    tone: string,
  ) => <QuoteList title={title} items={items} tone={tone} />;
  return (
    <div className="report ai-eval">
      <div className="report-goal">
        <div>
          <small>Цель</small>
          <p>{data.userWanted}</p>
        </div>
        <div>
          <small>Итог</small>
          <p>{data.achieved}</p>
        </div>
      </div>
      <div className="facts-split">
        <div>
          <h3>Факты</h3>
          <ul>
            {data.facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Интерпретации</h3>
          <ul>
            {data.interpretations.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      </div>
      {block("Помогло", data.helped, "good")}
      {block("Усиливало конфликт", data.escalated, "warn")}
      {block("Оправдания", data.justifying, "warn")}
      {block("Чрезмерные уступки", data.overConceding, "warn")}
      {block("Лишняя жёсткость", data.harsh, "warn")}
      {data.alternatives.length > 0 && (
        <div className="quote-list">
          <h3>Альтернативы</h3>
          <ul>
            {data.alternatives.map((a, i) => (
              <li key={i}>
                Вместо <q>{a.instead}</q> — <q>{a.better}</q>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="improved">
        <h3>Улучшенные фразы от ИИ</h3>
        {data.improvedPhrases.map((p) => (
          <div className="improved-row" key={p}>
            <span>{p}</span>
          </div>
        ))}
      </div>
      {data.limits && (
        <p className="micro-copy">
          <AlertTriangle size={14} /> {data.limits}
        </p>
      )}
    </div>
  );
}
export function CopyBlock({
  title,
  text,
  onSave,
}: {
  title: string;
  text: string;
  onSave?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="memo">
      <h2>{title}</h2>
      <pre>{text}</pre>
      <div className="button-row">
        <button
          className="button secondary"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(text)
              .then(() => setCopied(true))
              .catch(() => setCopied(false))
          }
        >
          {copied ? "Скопировано" : "Скопировать"}
        </button>
        {onSave && (
          <button className="button subtle" onClick={onSave}>
            Сохранить в заметки
          </button>
        )}
      </div>
    </section>
  );
}
