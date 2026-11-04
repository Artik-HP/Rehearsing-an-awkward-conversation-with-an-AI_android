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
import { stateKeys } from "../../shared/types";
import type { Message, SimState } from "../../shared/types";
import { describeLevel, stateLabels } from "../../shared/simulation";
import type { EvaluateOutput } from "../../shared/ai-schemas";
import { outcomeLabels } from "../domain/analysis";
import type { Report } from "../domain/analysis";
import type { Branch } from "../lib/storage";

/* ------------------------------------------------------------------ */
/* Безопасность                                                        */
/* ------------------------------------------------------------------ */

const crisis =
  /суицид|покончить с собой|не хочу (больше )?жить|убить себя|причинить себе вред|навредить себе|передозир|выпил[аи]? (все|много) таблет|самоповрежд|порезать себя|жить не хочется/i;
export const needsSafety = (text: string) => crisis.test(text);

export function SafetyNotice({ onStop, onClose }: { onStop: () => void; onClose: () => void }) {
  return (
    <div className="safety-notice" role="alert">
      <LifeBuoy size={22} />
      <div>
        <strong>Похоже, речь может идти о реальной опасности</strong>
        <p>
          Эта репетиция — тренажёр общения и не может помочь в кризисе. Если сейчас есть мысли о
          причинении себе вреда, сильная боль, признаки передозировки или опасные симптомы —
          позвоните в экстренные службы <b>112</b> или обратитесь за срочной медицинской помощью.
          Можно также поговорить с близким человеком или специалистом по психологической помощи.
        </p>
        <div className="button-row">
          <button className="button primary" onClick={onStop}>
            Остановить симуляцию
          </button>
          <button className="button subtle" onClick={onClose}>
            Это часть сценария, продолжить
          </button>
        </div>
      </div>
      <button className="icon-button" aria-label="Скрыть предупреждение" onClick={onClose}>
        <X size={16} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Состояние собеседника                                                */
/* ------------------------------------------------------------------ */

export function StatePanel({ state, previous }: { state: SimState; previous?: SimState }) {
  return (
    <div className="state-panel">
      <div className="section-label">
        <Brain size={16} />
        Модель собеседника
      </div>
      <ul>
        {stateKeys.map((key) => {
          const delta = previous ? state[key] - previous[key] : 0;
          return (
            <li key={key}>
              <span>{stateLabels[key]}</span>
              <span className="state-bar" aria-hidden="true">
                <i style={{ width: `${state[key]}%` }} />
              </span>
              <b>
                {describeLevel(state[key])}
                {Math.abs(delta) >= 5 ? (delta > 0 ? " ↑" : " ↓") : ""}
              </b>
            </li>
          );
        })}
      </ul>
      <small>
        Это условные параметры игровой модели, которые управляют поведением виртуального
        персонажа. Они не измеряют эмоции реальных людей и не являются диагностикой.
      </small>
    </div>
  );
}

export function MemoryPanel({
  items,
  onRemove,
}: {
  items: string[];
  onRemove?: (index: number) => void;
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
          <li key={`${i}-${item.slice(0, 10)}`}>
            <span>{item}</span>
            {onRemove && (
              <button className="icon-button" aria-label={`Удалить факт ${i + 1}`} onClick={() => onRemove(i)}>
                <X size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <small>Собеседник учитывает эти факты внутри сценария, чтобы не противоречить себе.</small>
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
    ...branches.map((b) => ({ label: b.label, from: b.fromIndex, messages: b.messages, outcome: b.outcome, state: b.finalState })),
    { label: "Текущая попытка", from: branches.at(-1)!.fromIndex, messages: current.messages, outcome: current.outcome, state: current.state },
  ];
  return (
    <section className="outcomes">
      <h2>
        <GitBranch size={20} /> Один разговор — несколько исходов
      </h2>
      <p className="muted">
        Сравнение показывает, как менялись реакции виртуального собеседника на разные
        формулировки. Это не прогноз поведения реального человека.
      </p>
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
              <p>
                <small>Реакция</small>
                {answer ? `«${answer.content}»` : "—"}
              </p>
              <p>
                <small>Итог</small>
                {row.outcome ? outcomeLabels[row.outcome as keyof typeof outcomeLabels] : "не завершено"}
              </p>
              {row.state && (
                <p className="state-line">
                  Доверие: {describeLevel(row.state.trust)} · раздражение: {describeLevel(row.state.irritation)} ·
                  готовность к компромиссу: {describeLevel(row.state.openness)}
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
/* Разбор                                                               */
/* ------------------------------------------------------------------ */

function QuoteList({ title, items, tone }: { title: string; items: { quote: string; note: string }[]; tone: string }) {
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
export function ReportView({ report, onSavePhrase }: { report: Report; onSavePhrase: (text: string) => void }) {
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
          <small>Это предположения по тексту. Приложение не знает намерений реальных людей.</small>
        </div>
      </div>
      <QuoteList title="Что помогло" items={report.helped} tone="good" />
      <QuoteList title="Что могло усилить конфликт" items={report.risky} tone="warn" />
      <QuoteList title="Где появились оправдания" items={report.justifying} tone="warn" />
      <QuoteList title="Где была уступка" items={report.overConceding} tone="warn" />
      <QuoteList title="Где была лишняя жёсткость" items={report.harsh} tone="warn" />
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
            <MessageSquareQuote size={16} /> Как собеседник реагировал на ключевые реплики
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
            <button className="icon-button" aria-label={`Сохранить улучшенную фразу ${i + 1}`} onClick={() => onSavePhrase(phrase)}>
              <Star size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
export function EvaluationView({ data }: { data: EvaluateOutput }) {
  const block = (title: string, items: { quote: string; note: string }[], tone: string) => (
    <QuoteList title={title} items={items} tone={tone} />
  );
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
          <ul>{data.facts.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
        <div>
          <h3>Интерпретации</h3>
          <ul>{data.interpretations.map((f) => <li key={f}>{f}</li>)}</ul>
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
export function CopyBlock({ title, text, onSave }: { title: string; text: string; onSave?: () => void }) {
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
