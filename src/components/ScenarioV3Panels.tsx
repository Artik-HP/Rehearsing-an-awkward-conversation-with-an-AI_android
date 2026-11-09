import { RotateCcw } from "lucide-react";
import { v3Extras } from "../../shared/scenario-v3";
import type { Message, Scenario, Skill } from "../../shared/types";

/**
 * Панели сценария V3. До разговора показывается только то, что знает
 * пользователь: предыстория, свои цели и границы, видимая цель собеседника.
 * Скрытые интересы и чувствительные темы раскрываются лишь в разборе.
 */
export function V3Context({ scenario }: { scenario: Scenario }) {
  const x = v3Extras(scenario);
  if (!x) return null;
  return (
    <details className="v3-context">
      {/* Отношения уже входят в «Вашу ситуацию», история — в «Память собеседника». */}
      <summary>Роли, границы и что для вас важно</summary>
      <div className="v3-roles">
        <div>
          <span className="section-label">{x.roles.user.role}</span>
          <ul className="plan-list">
            {x.roles.user.keyPoints.map((p) => (
              <li key={p}>{p}</li>
            ))}
            {x.roles.user.limits.map((p) => (
              <li key={p}>
                <strong>Граница:</strong> {p}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <span className="section-label">{x.roles.counterpart.role}</span>
          <p>{x.roles.counterpart.goal}</p>
        </div>
      </div>
      {x.core && (
        <p>
          <strong>Основной конфликт:</strong> {x.core.conflict}
        </p>
      )}
      <p className="muted">
        <strong>Что вы, вероятно, чувствуете:</strong> {x.emotionalContext.user}{" "}
        <strong>Что на кону:</strong> {x.emotionalContext.stakes}
      </p>
    </details>
  );
}

export function V3Debrief({
  scenario,
  messages,
  onRetrain,
}: {
  scenario: Scenario;
  messages: Message[];
  onRetrain?: (resume: Message[]) => void;
}) {
  const x = v3Extras(scenario);
  if (!x) return null;
  const last = [...messages].reverse().find((m) => m.role === "assistant" && m.nodeId);
  const ending = x.outcomes.find((o) => o.node === last?.nodeId);
  const used = new Set(messages.flatMap((m) => (m.role === "user" && m.skill ? [m.skill as Skill] : [])));
  // Ошибки, к которым вели выбранные типы реплик, — сверху; остальные ниже как справка.
  const mistakes = [...x.mistakes].sort((a, b) => Number(!!b.skill && used.has(b.skill)) - Number(!!a.skill && used.has(a.skill)));
  const visited = new Set(messages.flatMap((m) => (m.role === "assistant" && m.nodeId ? [m.nodeId] : [])));
  return (
    <section className="v3-debrief">
      {ending && (
        <div className="note">
          <span className="section-label">Исход: {ending.title}</span>
          <p>{ending.meaning}</p>
          <p className="muted">Следующий шаг: {ending.nextStep}</p>
        </div>
      )}
      {x.core && (
        <div className="note">
          <span className="section-label">По каким признакам оценить свой разговор</span>
          <ul className="plan-list">
            {x.core.criteria.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="muted">
            Возможные завершения: {x.core.endConditions.join("; ")}. Любое из них — допустимый исход.
          </p>
        </div>
      )}
      <details className="note">
        <summary>Что было скрыто у собеседника</summary>
        <ul className="plan-list">
          {x.roles.counterpart.hiddenInterests.map((h) => (
            <li key={h}>{h}</li>
          ))}
          {x.roles.counterpart.sensitivities.map((h) => (
            <li key={h}>
              <strong>Чувствительно:</strong> {h}
            </li>
          ))}
        </ul>
        <p className="muted">Это задано автором сценария и не описывает реального человека.</p>
      </details>
      <details className="note" open>
        <summary>Типичные ошибки в такой ситуации</summary>
        <ul className="episode-list">
          {mistakes.map((m) => (
            <li key={m.id}>
              <strong>
                {m.title}
                {m.skill && used.has(m.skill) ? " · встречалось в этой попытке" : ""}
              </strong>
              <small>Например: «{m.example}»</small>
              <span>{m.why}</span>
              <span>Вместо этого: «{m.instead}»</span>
            </li>
          ))}
        </ul>
      </details>
      <div className="note">
        <span className="section-label">Повторная тренировка</span>
        <p>{x.retraining.focus}</p>
        <ul className="plan-list">
          {x.retraining.drills.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
        {onRetrain && (
          <div className="v3-retrain">
            {x.retraining.repeatFrom
              .filter((id) => scenario.nodes[id])
              .map((id) => (
                <button
                  key={id}
                  className="button subtle"
                  aria-label={`Повторить с момента: ${scenario.nodes[id].text}`}
                  onClick={() => onRetrain([{ role: "assistant", content: scenario.nodes[id].text, nodeId: id }])}
                >
                  <RotateCcw size={14} />
                  {visited.has(id) ? "Ещё раз: " : "Попробовать: "}«{scenario.nodes[id].text}»
                </button>
              ))}
          </div>
        )}
      </div>
    </section>
  );
}
