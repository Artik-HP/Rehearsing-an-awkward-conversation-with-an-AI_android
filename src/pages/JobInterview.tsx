import { useState } from "react";
import {
  educationOptions,
  employerOptions,
  experienceOptions,
  interviewScenario,
  interviewers,
  positions,
  techLevels,
  techTopics,
  wantOptions,
} from "../domain/interview";
import type { InterviewKind, InterviewSetup } from "../domain/interview";
import type { Scenario } from "../../shared/types";
import type { TrainingMode } from "../../shared/difficulty-controller";

/** MASTER PROMPT 6.0 §11, §14, §17–18: «Хочу устроиться на работу». */
export function JobInterview({ onStart }: { onStart: (s: Scenario, mode: TrainingMode) => void }) {
  const [s, setS] = useState<InterviewSetup>({
    position: "Backend Developer",
    positionOther: "",
    skills: "",
    experience: ["Личные проекты"],
    education: "Нет высшего образования",
    want: "Убедительно представить свои навыки",
    employer: "Скептичный",
    interviewer: "HR-рекрутер",
    kind: "standard",
    techLevel: "Junior",
    topics: [],
    diplomaRequired: false,
  });
  const [project, setProject] = useState({ name: "", did: "", tech: "", problem: "", link: "", proofs: "", limits: "" });
  const [error, setError] = useState("");
  const patch = (v: Partial<InterviewSetup>) => setS((x) => ({ ...x, ...v }));
  const toggle = (list: string[] = [], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const kinds: [InterviewKind, string, string][] = [
    ["standard", "Собеседование", "Обычное интервью с выбранной ролью"],
    ["strict", "Строгое собеседование", "Без подсказок, оценка в конце, вопросы меняются"],
    ["technical", "Техническое интервью", "Junior, Middle или практическое задание"],
    ["portfolio", "Докажи, что умеешь", "Защита своего проекта"],
  ];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">НАВЫКИ И ДОКАЗАТЕЛЬСТВА</span>
          <h1>Работа и собеседования</h1>
          <p>
            Тренируйтесь показывать реальные навыки — в том числе без диплома. Работодатель может отказать: тренажёр готовит
            к реальности, а не обещает успех. Выдумывать опыт или документы нельзя.
          </p>
        </div>
      </div>
      <section className="segmented mode-tabs" role="tablist" aria-label="Тип собеседования">
        {kinds.map(([id, label, hint]) => (
          <button key={id} role="tab" aria-selected={s.kind === id} className={s.kind === id ? "selected" : ""} title={hint} onClick={() => patch({ kind: id })}>
            {label}
          </button>
        ))}
      </section>
      <section className="surface mode-form">
        <div className="form-grid">
          <label>
            На какую должность?
            <select aria-label="На какую должность?" value={s.position} onChange={(e) => patch({ position: e.target.value })}>
              {positions.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          {s.position === "Другая профессия" && (
            <label>
              Должность
              <input maxLength={120} value={s.positionOther} onChange={(e) => patch({ positionOther: e.target.value })} />
            </label>
          )}
          <label>
            Кто проводит собеседование
            <select aria-label="Кто проводит собеседование" value={s.interviewer} onChange={(e) => patch({ interviewer: e.target.value })}>
              {Object.keys(interviewers).map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Что я умею?
          <textarea aria-label="Что я умею?" rows={3} maxLength={800} value={s.skills} onChange={(e) => patch({ skills: e.target.value })} placeholder="Например: JavaScript и Node.js, Telegram-боты, автоматизация Excel, сайты, работа с VPS" />
        </label>
        <fieldset className="tactics">
          <legend>Какой у меня опыт?</legend>
          {experienceOptions.map((x) => (
            <label key={x} className="checkbox">
              <input type="checkbox" checked={s.experience.includes(x)} onChange={() => patch({ experience: toggle(s.experience, x) })} />
              {x}
            </label>
          ))}
        </fieldset>
        <div className="form-grid">
          <label>
            Какое у меня образование?
            <select aria-label="Какое у меня образование?" value={s.education} onChange={(e) => patch({ education: e.target.value })}>
              {educationOptions.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Чего я хочу?
            <select aria-label="Чего я хочу?" value={s.want} onChange={(e) => patch({ want: e.target.value })}>
              {wantOptions.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Сложность работодателя
            <select aria-label="Сложность работодателя" value={s.employer} onChange={(e) => patch({ employer: e.target.value })}>
              {Object.keys(employerOptions).map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={!!s.diplomaRequired} onChange={(e) => patch({ diplomaRequired: e.target.checked })} />
          В вакансии диплом указан как обязательный
        </label>
        {s.kind === "technical" && (
          <>
            <label>
              Уровень
              <select aria-label="Уровень технического интервью" value={s.techLevel} onChange={(e) => patch({ techLevel: e.target.value as InterviewSetup["techLevel"] })}>
                {techLevels.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <fieldset className="tactics">
              <legend>Темы (необязательно — иначе выберутся случайно)</legend>
              {techTopics.map((x) => (
                <label key={x} className="checkbox">
                  <input type="checkbox" checked={!!s.topics?.includes(x)} onChange={() => patch({ topics: toggle(s.topics, x) })} />
                  {x}
                </label>
              ))}
            </fieldset>
            <small>Код в этом режиме не запускается: оценка ответов — предварительная.</small>
          </>
        )}
        {s.kind === "portfolio" && (
          <fieldset className="participant">
            <legend>Докажи, что ты умеешь</legend>
            {(
              [
                ["name", "Название проекта"],
                ["did", "Что сделали лично вы"],
                ["tech", "Технологии"],
                ["problem", "Какую проблему решили"],
                ["link", "Где посмотреть результат"],
                ["proofs", "Подтверждения"],
                ["limits", "Ограничения проекта"],
              ] as const
            ).map(([k, l]) => (
              <label key={k}>
                {l}
                <input maxLength={300} value={project[k]} onChange={(e) => setProject((p) => ({ ...p, [k]: e.target.value }))} />
              </label>
            ))}
            <small>Описывайте правдиво: тренажёр помогает сформулировать реальный опыт, а не приукрасить его.</small>
          </fieldset>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button
          className="button primary big"
          onClick={() => {
            const r = interviewScenario({ ...s, project: s.kind === "portfolio" ? project : undefined });
            if (!r.scenario) return setError(r.error ?? "Не удалось собрать собеседование.");
            setError("");
            onStart(r.scenario, s.kind === "strict" ? "expert" : "normal");
          }}
        >
          Начать собеседование
        </button>
      </section>
    </>
  );
}
