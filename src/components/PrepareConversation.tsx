import { useState } from "react";
import { X } from "lucide-react";
import { conversationSafety } from "../../shared/conversation-safety";
import { difficulties } from "../../shared/types";
import type { Difficulty, Scenario } from "../../shared/types";
import { makeCustomScenario } from "../domain/engine";
import { buildGuidedScenario, exercises } from "../domain/guided-practice";
import { difficultyLabels } from "../domain/labels";
import { useDialog } from "../lib/useDialog";

export function PrepareConversation({
  scenarios,
  onClose,
  onStart,
}: {
  scenarios: readonly Scenario[];
  onClose: () => void;
  onStart: (scenario: Scenario, difficulty: Difficulty, input: string) => void;
}) {
  const available = exercises.flatMap((item) => {
    const scenario = scenarios.find(({ id }) => id === item.id);
    return scenario ? [{ item, scenario }] : [];
  });
  const [selected, setSelected] = useState(available[0]?.item.id ?? "");
  const [situation, setSituation] = useState("");
  const [goal, setGoal] = useState(available[0]?.scenario.goal ?? "");
  const [role, setRole] = useState("");
  const [boundary, setBoundary] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [error, setError] = useState("");
  const dialog = useDialog(onClose);
  const chosen = available.find(({ item }) => item.id === selected);
  const ready = !!goal.trim() && (!!chosen || !!situation.trim());

  function start(suggested: boolean) {
    if (!ready) return;
    const check = conversationSafety([chosen?.scenario.context ?? situation, goal, role, boundary].join(" "));
    if (check.pause) {
      setError(check.message);
      return;
    }
    const base = chosen?.scenario ?? makeCustomScenario("Мой разговор", situation, goal, role || "Собеседник");
    const scenario = buildGuidedScenario(role.trim() ? { ...base, role: role.trim() } : base, goal.trim(), boundary.trim());
    onStart(scenario, difficulty, suggested ? chosen?.item.condition ?? `Хочу обсудить, как нам ${goal.trim().replace(/[.!?]+$/u, "")}.` : "");
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal preparation-modal" role="dialog" aria-modal="true" aria-labelledby="guided-title" ref={dialog}>
        <button type="button" className="icon-button modal-close" onClick={onClose} aria-label="Закрыть подготовку">
          <X size={20} />
        </button>
        <h2 id="guided-title">Подготовить разговор</h2>
        <form className="guided-form" onSubmit={(event) => { event.preventDefault(); start(false); }}>
          <label>
            Ситуация из каталога
            <select autoFocus value={selected} onChange={(event) => {
              const value = event.target.value;
              setSelected(value);
              setGoal(available.find(({ item }) => item.id === value)?.scenario.goal ?? "");
            }}>
              {available.map(({ item, scenario }) => <option key={item.id} value={item.id}>{item.group} · {scenario.title}</option>)}
              <option value="">Своя ситуация</option>
            </select>
          </label>
          {chosen ? <p>{chosen.scenario.context}</p> : (
            <label>О чём разговор?<textarea rows={3} value={situation} onChange={(event) => setSituation(event.target.value)} maxLength={1200} /></label>
          )}
          <label>Какого результата вы хотите?<textarea rows={2} value={goal} onChange={(event) => setGoal(event.target.value)} maxLength={450} /></label>
          <details>
            <summary>Собеседник, сложность и граница</summary>
            <label>Собеседник<input value={role} onChange={(event) => setRole(event.target.value)} maxLength={120} placeholder={chosen?.scenario.role ?? "Собеседник"} /></label>
            <label>Сложность<select value={difficulty} onChange={(event) => setDifficulty(event.target.value as Difficulty)}>
              {difficulties.map((level) => <option key={level} value={level}>{difficultyLabels[level]}</option>)}
            </select></label>
            <label>Моя граница<textarea rows={2} value={boundary} onChange={(event) => setBoundary(event.target.value)} maxLength={300} /></label>
          </details>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="button-row">
            <button type="submit" className="button primary" disabled={!ready}>Начать со своей фразы</button>
            <button type="button" className="button subtle" disabled={!ready} onClick={() => start(true)}>Подставить первую фразу</button>
          </div>
        </form>
      </section>
    </div>
  );
}
