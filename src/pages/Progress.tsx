import { useEffect, useMemo, useState } from "react";
import { BarChart3, Dumbbell, NotebookPen, RotateCcw, Trash2, TrendingUp } from "lucide-react";
import { categories, difficulties } from "../../shared/types";
import type { Difficulty, Message, PersonaId, Scenario, Skill } from "../../shared/types";
import { skillLabels } from "../../shared/graph";
import { classifyReply } from "../../shared/simulation";
import { outcomeLabels } from "../domain/analysis";
import { scenarios } from "../domain/catalog";
import { difficultyLabels } from "../domain/labels";
import { readableDate, storage } from "../lib/storage";
import type { Attempt, Note } from "../lib/storage";
import { personalRecommendations } from "../domain/recommendations";
import { HelpTip } from "../components/HelpTip";

export const focuses: Record<string, { hint: string; match: (s: Scenario) => boolean }> = {
  "Ясный отказ и границы": { hint: "Сказать «нет» коротко и без оправданий.", match: (s) => s.category === "Просьбы, отказы и границы" },
  "Устойчивость к давлению": {
    hint: "Сохранять позицию, когда давят чувством вины или настойчивостью.",
    match: (s) => (["persistent", "guilt-tripper", "demanding-client"] as (PersonaId | undefined)[]).includes(s.persona),
  },
  "Эмпатия без уступок": {
    hint: "Признавать чувства собеседника и не отказываться от своей просьбы.",
    match: (s) => s.category === "Романтические отношения" || s.category === "Семья и родственники",
  },
  "Вопросы и уточнения": { hint: "Задавать конкретные вопросы и добиваться понятных ответов.", match: (s) => s.category === "Врачи и медицина" },
  "Переговоры и компромисс": {
    hint: "Обосновывать просьбу и искать вариант для обеих сторон.",
    match: (s) => s.category === "Работа и карьера" || s.category === "Бизнес и фриланс",
  },
  "Прямые просьбы": {
    hint: "Говорить, что именно и к какому сроку вам нужно.",
    match: (s) => (s.skillsFocus ?? []).includes("clear") || s.category === "Работа и карьера",
  },
  "Спокойствие в конфликте": {
    hint: "Снижать накал и вовремя брать паузу.",
    match: (s) => (["emotional", "passive-aggressive", "touchy", "jealous-partner"] as (PersonaId | undefined)[]).includes(s.persona),
  },
};
/** Пять коротких тренировок: новые сценарии по навыку и постепенный рост уровня. */
export function trainingPlan(focus: string, attempts: Attempt[], all: Scenario[] = scenarios) {
  const done = new Set(attempts.map((a) => a.scenario.id));
  const pool = all.filter(focuses[focus]?.match ?? (() => true));
  const fresh = [...pool.filter((s) => !done.has(s.id)), ...pool.filter((s) => done.has(s.id))];
  return fresh.slice(0, 5).map((scenario, i) => ({ scenario, difficulty: difficulties[i] as Difficulty }));
}
interface Episode {
  attempt: Attempt;
  index: number;
  quote: string;
  reason: string;
}
export function hardEpisodes(attempts: Attempt[]): Episode[] {
  const list: Episode[] = [];
  for (const attempt of attempts)
    attempt.messages.forEach((m: Message, i) => {
      const next = attempt.messages[i + 1];
      if (m.role !== "user" || !next) return;
      const reason =
        next.nodeId === "escalate"
          ? "собеседник вспылил"
          : next.nodeId === "concede" || next.nodeId === "conceded"
            ? "ответ был воспринят как уступка"
            : next.nodeId === "withdraw"
              ? "собеседник замкнулся"
              : "";
      if (reason) list.push({ attempt, index: i, quote: m.content, reason });
    });
  return list.slice(0, 12);
}

export function Progress({
  attempts,
  onNavigate,
  onStart,
  onResume,
  notify,
  personalized = true,
  onPersonalized,
}: {
  attempts: Attempt[];
  onNavigate: (page: "favorites" | "builder" | "recordings" | "drills" | "history") => void;
  onStart: (s: Scenario, d: Difficulty) => void;
  onResume: (attempt: Attempt, index: number) => void;
  notify: (t: string) => void;
  /** 4.0 §15: персональные рекомендации включены. */
  personalized?: boolean;
  onPersonalized?: (value: boolean) => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [focus, setFocus] = useState(Object.keys(focuses)[0]);
  const [compare, setCompare] = useState("");
  const loadNotes = () => void storage.notes().then(setNotes).catch(() => setNotes([]));
  useEffect(loadNotes, []);
  const stats = useMemo(() => {
    const byCategory = Object.fromEntries(categories.map((c) => [c, 0])) as Record<string, number>;
    const byOutcome: Record<string, number> = {};
    const skills: Partial<Record<Skill, number>> = {};
    const weeks = Array.from({ length: 8 }, () => 0);
    const now = Date.now();
    for (const a of attempts) {
      byCategory[a.scenario.category] = (byCategory[a.scenario.category] ?? 0) + 1;
      if (a.outcome) byOutcome[a.outcome] = (byOutcome[a.outcome] ?? 0) + 1;
      const week = Math.floor((now - new Date(a.date).getTime()) / (7 * 86400000));
      if (week >= 0 && week < 8) weeks[7 - week]++;
      for (const m of a.messages)
        if (m.role === "user") {
          const s = m.skill ?? classifyReply(m.content).primary;
          skills[s] = (skills[s] ?? 0) + 1;
        }
    }
    return { byCategory, byOutcome, skills, weeks };
  }, [attempts]);
  const episodes = useMemo(() => hardEpisodes(attempts), [attempts]);
  const repeated = useMemo(() => {
    const map = new Map<string, Attempt[]>();
    for (const a of attempts) map.set(a.scenario.id, [...(map.get(a.scenario.id) ?? []), a]);
    return [...map.entries()].filter(([, list]) => list.length > 1);
  }, [attempts]);
  const plan = trainingPlan(focus, attempts);
  const recommendations = useMemo(
    () => (personalized ? personalRecommendations(attempts) : []),
    [attempts, personalized],
  );
  const max = Math.max(1, ...stats.weeks);
  const comparison = repeated.find(([id]) => id === compare)?.[1] ?? repeated[0]?.[1] ?? [];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">ПРАКТИКА, А НЕ ЭКЗАМЕН</span>
          <h1>Мой прогресс</h1>
          <p>Что вы уже тренировали и что можно попробовать дальше. Здесь нет оценок личности.</p>
        </div>
        <TrendingUp size={34} />
      </div>
      <nav className="quick-links" aria-label="Быстрые ссылки">
        <button className="button subtle" onClick={() => onNavigate("drills")}>
          Короткие тренировки
        </button>
        <button className="button subtle" onClick={() => onNavigate("favorites")}>
          Мои фразы
        </button>
        <button className="button subtle" onClick={() => onNavigate("builder")}>
          Конструктор фраз
        </button>
        <button className="button subtle" onClick={() => onNavigate("recordings")}>
          Голосовые записи
        </button>
      </nav>
      <section className="surface recommendations">
        <h2>Рекомендации по вашим попыткам</h2>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={personalized}
            onChange={(e) => onPersonalized?.(e.target.checked)}
          />
          Показывать персональные рекомендации <HelpTip id="personalized" />
        </label>
        {personalized && !recommendations.length && (
          <p className="muted">
            Пока нет повторяющихся трудностей: рекомендация появляется, только если
            одна и та же привычка встретилась хотя бы в двух попытках.
          </p>
        )}
        {recommendations.map((r) => (
          <article key={r.focus} className="note">
            <strong>{r.focus}</strong>
            <p>
              Почему: «{r.habit}» встретилось в {r.seen} из последних {r.of} попыток.
              Например: «{r.example}»
            </p>
            <button className="button subtle" onClick={() => setFocus(r.focus)}>
              Подобрать тренировки по этому навыку
            </button>
          </article>
        ))}
        <small>
          Рекомендации считаются заново из сохранённых попыток на устройстве и не
          хранятся как профиль. Это наблюдения по тексту, а не оценка личности.
        </small>
      </section>
      <div className="progress-grid">
        <section className="surface">
          <h2>
            <BarChart3 size={20} /> Завершённые разговоры: {attempts.length}
          </h2>
          <div className="week-bars" aria-label="Репетиции по неделям">
            {stats.weeks.map((n, i) => (
              <span key={i} title={`${n}`} style={{ height: `${(n / max) * 100}%` }}>
                <b>{n || ""}</b>
              </span>
            ))}
          </div>
          <small>Последние 8 недель, слева направо.</small>
          <ul className="stat-list">
            {Object.entries(stats.byCategory).map(([c, n]) => (
              <li key={c}>
                <span>{c}</span>
                <b>{n}</b>
              </li>
            ))}
          </ul>
          {Object.keys(stats.byOutcome).length > 0 && (
            <>
              <h3>Исходы</h3>
              <ul className="stat-list">
                {Object.entries(stats.byOutcome).map(([o, n]) => (
                  <li key={o}>
                    <span>{outcomeLabels[o as keyof typeof outcomeLabels]}</span>
                    <b>{n}</b>
                  </li>
                ))}
              </ul>
              <small>Любой исход — материал для практики. Отсутствие соглашения не считается провалом.</small>
            </>
          )}
        </section>
        <section className="surface">
          <h2>Что вы чаще использовали</h2>
          <ul className="stat-list">
            {Object.entries(stats.skills)
              .sort((a, b) => b[1] - a[1])
              .map(([s, n]) => (
                <li key={s}>
                  <span>{skillLabels[s as Skill]}</span>
                  <b>{n}</b>
                </li>
              ))}
          </ul>
          {!Object.keys(stats.skills).length && <p className="muted">Появится после первых репетиций.</p>}
          <small>Подсчёт по текстовым маркерам реплик. Это описание практики, а не рейтинг.</small>
        </section>
        <section className="surface">
          <h2>
            <Dumbbell size={20} /> План коротких тренировок
          </h2>
          <label>
            Навык
            <select aria-label="Навык для тренировки" value={focus} onChange={(e) => setFocus(e.target.value)}>
              {Object.keys(focuses).map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <p className="muted">{focuses[focus].hint}</p>
          <ol className="plan-list">
            {plan.map(({ scenario, difficulty }) => (
              <li key={scenario.id}>
                <button className="text-button" onClick={() => onStart(scenario, difficulty)}>
                  {scenario.title}
                </button>
                <small>{difficultyLabels[difficulty]}</small>
              </li>
            ))}
          </ol>
          <button
            className="button subtle"
            onClick={() =>
              void storage
                .saveNote({
                  id: crypto.randomUUID(),
                  kind: "training",
                  title: `План: ${focus}`,
                  text: plan.map((p, i) => `${i + 1}. ${p.scenario.title} — ${difficultyLabels[p.difficulty]}`).join("\n"),
                  date: new Date().toISOString(),
                })
                .then(() => {
                  notify("План сохранён в заметки.");
                  loadNotes();
                })
                .catch(() => notify("Не удалось сохранить план."))
            }
          >
            Сохранить план
          </button>
        </section>
        <section className="surface">
          <h2>
            <RotateCcw size={20} /> Трудные эпизоды
          </h2>
          {!episodes.length && <p className="muted">Моменты, где разговор накалялся или вы уступали, появятся здесь.</p>}
          <ul className="episode-list">
            {episodes.map((e) => (
              <li key={`${e.attempt.id}-${e.index}`}>
                <small>
                  {e.attempt.scenario.title} · {e.reason}
                </small>
                <q>{e.quote}</q>
                <button className="text-button" onClick={() => onResume(e.attempt, e.index)}>
                  Повторить с этого места
                </button>
              </li>
            ))}
          </ul>
        </section>
        {repeated.length > 0 && (
          <section className="surface wide">
            <h2>Сравнение собственных попыток</h2>
            <label>
              Сценарий
              <select aria-label="Сценарий для сравнения" value={compare || repeated[0][0]} onChange={(e) => setCompare(e.target.value)}>
                {repeated.map(([id, list]) => (
                  <option key={id} value={id}>
                    {list[0].scenario.title} ({list.length})
                  </option>
                ))}
              </select>
            </label>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Уровень</th>
                    <th>Реплик</th>
                    <th>Исход</th>
                    <th>Первая фраза</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((a) => (
                    <tr key={a.id}>
                      <td>{readableDate(a.date)}</td>
                      <td>{difficultyLabels[a.difficulty] ?? a.difficulty}</td>
                      <td>{a.messages.filter((m) => m.role === "user").length}</td>
                      <td>{a.outcome ? outcomeLabels[a.outcome] : "—"}</td>
                      <td>{a.messages.find((m) => m.role === "user")?.content.slice(0, 80) ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <section className="surface wide">
          <h2>
            <NotebookPen size={20} /> Заметки: памятки, планы, вопросы
          </h2>
          {!notes.length && <p className="muted">Памятки врачу и планы переговоров сохраняются здесь — только на устройстве.</p>}
          {notes.map((n) => (
            <details key={n.id} className="note">
              <summary>
                {n.title} <small>· {readableDate(n.date)}</small>
              </summary>
              <pre>{n.text}</pre>
              <button
                className="text-button danger"
                onClick={() => void storage.remove("notes", n.id).then(loadNotes).catch(() => notify("Не удалось удалить заметку."))}
              >
                <Trash2 size={14} /> Удалить
              </button>
            </details>
          ))}
        </section>
      </div>
    </>
  );
}
