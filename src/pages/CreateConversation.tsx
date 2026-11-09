import { useRef, useState } from "react";
import { Copy, Download, Pencil, Play, Trash2, Upload } from "lucide-react";
import { HelpTip } from "../components/HelpTip";
import { makeCustomScenario } from "../domain/engine";
import { download, storage } from "../lib/storage";
import { scenarioSchema } from "../../shared/types";
import type { Category, Difficulty, PersonaId, Scenario } from "../../shared/types";
import type { TrainingMode } from "../../shared/difficulty-controller";

/**
 * MASTER PROMPT 5.1 §2–3, §8, §16: «Создать свой разговор» за минуту.
 * Пять основных полей, свёрнутые дополнительные настройки, быстрые шаблоны
 * и «Мои разговоры». Готовность собеседника к романтике не означает согласия:
 * это явно передаётся ИИ в условиях сцены.
 */
export const whoOptions = [
  "Незнакомая девушка",
  "Знакомая девушка",
  "Девушка, которая мне нравится",
  "Девушка, с которой я встречаюсь",
  "Моя партнёрша",
  "Бывшая девушка",
  "Друг",
  "Родственник",
  "Врач",
  "Начальник",
  "Коллега",
  "Другой собеседник",
] as const;
export const goalOptions = [
  "Познакомиться",
  "Начать разговор",
  "Узнать человека лучше",
  "Предложить встретиться",
  "Выразить симпатию",
  "Обсудить отношения",
  "Попросить что-то",
  "Отказать",
  "Объяснить свои чувства",
  "Решить конфликт",
  "Обсудить интимный вопрос",
  "Другая цель",
] as const;
export const characterOptions: Record<string, PersonaId | "random"> = {
  Доброжелательный: "compromiser",
  Спокойный: "rational",
  Застенчивый: "shy",
  Общительный: "outgoing",
  Недоверчивый: "distrustful",
  Сдержанный: "reserved-partner",
  Упрямый: "stubborn",
  Эмоциональный: "emotional",
  "Смешанный характер": "kind-disagreeing",
  "Случайный характер": "random",
};
export const levelOptions: Record<string, { difficulty: Difficulty; mode: TrainingMode }> = {
  Лёгкая: { difficulty: "easy", mode: "easy" },
  Обычная: { difficulty: "medium", mode: "normal" },
  Сложная: { difficulty: "hard", mode: "hard" },
  "Очень сложная": { difficulty: "extreme", mode: "very-hard" },
  Адаптивная: { difficulty: "medium", mode: "adaptive" },
};
export interface ConversationForm {
  who: string;
  whoOther: string;
  situation: string;
  goal: string;
  goalOther: string;
  character: string;
  level: string;
  name: string;
  age: string;
  backstory: string;
  speech: string;
  flirt: "нет" | "лёгкий" | "заметный";
  forbidden: string;
  special: string;
}
const empty: ConversationForm = {
  who: "Девушка, которая мне нравится",
  whoOther: "",
  situation: "",
  goal: "Предложить встретиться",
  goalOther: "",
  character: "Доброжелательный",
  level: "Обычная",
  name: "",
  age: "",
  backstory: "",
  speech: "",
  flirt: "нет",
  forbidden: "",
  special: "",
};
export const templates: { label: string; patch: Partial<ConversationForm> }[] = [
  { label: "Хочу познакомиться с девушкой", patch: { who: "Незнакомая девушка", goal: "Познакомиться", situation: "Я часто вижу её в одной кофейне и хочу заговорить, но не знаю, как начать." } },
  { label: "Хочу пригласить на свидание", patch: { who: "Девушка, которая мне нравится", goal: "Предложить встретиться", situation: "Мы переписываемся около недели, общение лёгкое. Хочу пригласить её на кофе, но боюсь показаться навязчивым." } },
  { label: "Не знаю, что написать", patch: { who: "Знакомая девушка", goal: "Начать разговор", situation: "Мы познакомились на дне рождения друга и обменялись контактами. Прошло три дня, хочу написать первым." } },
  { label: "Хочу признаться в симпатии", patch: { who: "Знакомая девушка", goal: "Выразить симпатию", situation: "Мы давно дружим, и я понял, что она мне нравится больше, чем друг. Не хочу потерять дружбу." } },
  { label: "Хочу поговорить о близости", patch: { who: "Моя партнёрша", goal: "Обсудить интимный вопрос", situation: "Нам обоим за двадцать пять, мы вместе год. Хочу обсудить, что нам обоим важно в близости, бережно и без давления.", age: "27" } },
  { label: "Хочу обсудить проблему в отношениях", patch: { who: "Моя партнёрша", goal: "Решить конфликт", situation: "Мы постоянно ссоримся из-за того, кто сколько времени проводит с друзьями." } },
  { label: "Хочу помириться", patch: { who: "Девушка, с которой я встречаюсь", goal: "Решить конфликт", situation: "Мы поссорились три дня назад, я сказал лишнее. С тех пор почти не разговариваем." } },
  { label: "Хочу поговорить после расставания", patch: { who: "Бывшая девушка", goal: "Обсудить отношения", situation: "Мы расстались месяц назад. Нужно договориться о вещах и общем коте, и я не хочу снова ссориться." } },
  { label: "Хочу попросить врача", patch: { who: "Врач", goal: "Попросить что-то", situation: "Лечение не помогает уже месяц, хочу попросить пересмотреть план и направление к специалисту.", character: "Спокойный" } },
  { label: "Хочу поговорить с начальником", patch: { who: "Начальник", goal: "Попросить что-то", situation: "Я третий месяц выполняю обязанности ушедшего коллеги без доплаты и хочу обсудить пересмотр зарплаты.", character: "Сдержанный" } },
];
const romanticWho = /девушк|партнёрш/i;
const categoryFor = (who: string, goal: string): Category =>
  romanticWho.test(who) || goal === "Обсудить интимный вопрос"
    ? "Романтические отношения"
    : who === "Врач"
      ? "Врачи и медицина"
      : who === "Начальник" || who === "Коллега"
        ? "Работа и карьера"
        : who === "Друг"
          ? "Друзья и соседи"
          : who === "Родственник"
            ? "Семья и родственники"
            : "Просьбы, отказы и границы";
export const intimate = (f: ConversationForm) => f.goal === "Обсудить интимный вопрос" || f.flirt !== "нет" || /интим|секс|близост/i.test(f.situation);

/** Сценарий из формы. Возвращает ошибку, если форма не позволяет начать безопасно. */
export function buildConversation(f: ConversationForm, random = Math.random): { scenario?: Scenario; error?: string } {
  const who = f.who === "Другой собеседник" ? f.whoOther.trim() || "Собеседник" : f.who;
  const goal = f.goal === "Другая цель" ? f.goalOther.trim() : f.goal;
  if (f.situation.trim().length < 10) return { error: "Опишите ситуацию хотя бы одним предложением." };
  if (!goal) return { error: "Укажите, чего хотите добиться." };
  const age = Number(f.age);
  if (intimate(f) && f.age.trim() && (!Number.isFinite(age) || age < 18))
    return { error: "В интимных и романтических сценах с флиртом собеседник должен быть совершеннолетним (18+)." };
  const choice = characterOptions[f.character] ?? "kind-disagreeing";
  const pool = Object.values(characterOptions).filter((p): p is PersonaId => p !== "random");
  const persona = choice === "random" ? pool[Math.floor(random() * pool.length)] : choice;
  const realism = romanticWho.test(who)
    ? "Собеседница — самостоятельный человек со своими планами, интересами и границами. Интерес к пользователю не гарантирован: она может заинтересоваться, сомневаться, предложить только дружбу, отказать или закончить разговор. Её решения не зависят от «правильных фраз»."
    : "Собеседник — самостоятельный человек со своими интересами и границами; он может не согласиться, отказать или закончить разговор.";
  const adults = intimate(f) ? " Все участники совершеннолетние. Согласие обязательно, молчание не означает согласия, отказ уважается; без графического сексуального контента." : "";
  const context = [f.situation.trim(), f.special.trim() && `Особые условия: ${f.special.trim()}`, realism + adults].filter(Boolean).join(" ").slice(0, 2000);
  const scenario = makeCustomScenario(`${who}: ${goal}`.slice(0, 100), context, goal, who.slice(0, 120), persona);
  const setup: Record<string, string> = { mode: "my-conversation", who: who.slice(0, 200), goal: goal.slice(0, 300) };
  if (f.name.trim()) setup.name = f.name.trim().slice(0, 60);
  if (f.age.trim()) setup.age = f.age.trim().slice(0, 3);
  if (f.backstory.trim()) setup.backstory = f.backstory.trim().slice(0, 600);
  if (f.speech.trim()) setup.speech = f.speech.trim().slice(0, 300);
  if (f.flirt !== "нет") setup.flirt = f.flirt;
  if (f.forbidden.trim()) setup.forbidden = f.forbidden.trim().slice(0, 300);
  if (intimate(f)) setup.adultsOnly = "да";
  return {
    scenario: { ...scenario, category: categoryFor(who, goal), custom: true, tag: "Мой разговор", setup },
  };
}

export function CreateConversation({
  mine,
  onStart,
  onChanged,
  notify,
  onGuide,
}: {
  mine: Scenario[];
  onStart: (s: Scenario, level: { difficulty: Difficulty; mode: TrainingMode }) => void;
  onChanged: () => void;
  notify: (t: string) => void;
  onGuide: (id: string) => void;
}) {
  const [form, setForm] = useState<ConversationForm>(empty);
  const [save, setSave] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const patch = (v: Partial<ConversationForm>) => setForm((f) => ({ ...f, ...v }));
  const label = (text: string, help: string) => (
    <span className="label-row">
      {text} <HelpTip id={help} onGuide={onGuide} />
    </span>
  );
  async function begin() {
    const { scenario, error: problem } = buildConversation(form);
    if (!scenario) {
      setError(problem ?? "Не удалось собрать разговор.");
      return;
    }
    setError("");
    if (save) {
      await storage.saveScenario(scenario);
      onChanged();
    }
    onStart(scenario, levelOptions[form.level]);
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">ЛЮБАЯ СИТУАЦИЯ ЗА МИНУТУ</span>
          <h1>Создать свой разговор</h1>
          <p>Опишите своими словами — приложение соберёт собеседника и сцену. Дополнительные настройки необязательны.</p>
        </div>
      </div>
      <section className="template-cards" aria-label="Быстрые шаблоны">
        {templates.map((t) => (
          <button key={t.label} className="button subtle" onClick={() => setForm({ ...empty, ...t.patch })}>
            {t.label}
          </button>
        ))}
      </section>
      <section className="surface mode-form create-form">
        <label>
          {label("С кем разговариваю?", "who")}
          <select aria-label="С кем разговариваю?" value={form.who} onChange={(e) => patch({ who: e.target.value })}>
            {whoOptions.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        {form.who === "Другой собеседник" && (
          <input aria-label="Опишите собеседника" maxLength={120} value={form.whoOther} onChange={(e) => patch({ whoOther: e.target.value })} placeholder="Например: сосед по даче" />
        )}
        <label>
          {label("Какая ситуация?", "situation")}
          <textarea aria-label="Какая ситуация?" rows={4} maxLength={1200} value={form.situation} onChange={(e) => patch({ situation: e.target.value })} placeholder="Опиши своими словами, что происходит" />
        </label>
        <label>
          {label("Чего я хочу добиться?", "goal")}
          <select aria-label="Чего я хочу добиться?" value={form.goal} onChange={(e) => patch({ goal: e.target.value })}>
            {goalOptions.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        {form.goal === "Другая цель" && (
          <input aria-label="Своя цель" maxLength={300} value={form.goalOther} onChange={(e) => patch({ goalOther: e.target.value })} />
        )}
        <div className="form-grid">
          <label>
            {label("Какой собеседник?", "character")}
            <select aria-label="Какой собеседник?" value={form.character} onChange={(e) => patch({ character: e.target.value })}>
              {Object.keys(characterOptions).map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label>
            {label("Сложность", form.level === "Адаптивная" ? "adaptive" : "difficulty")}
            <select aria-label="Сложность разговора" value={form.level} onChange={(e) => patch({ level: e.target.value })}>
              {Object.keys(levelOptions).map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        </div>
        <details className="tuning">
          <summary>Дополнительные настройки</summary>
          <div className="form-grid">
            <label>
              Имя собеседника
              <input maxLength={60} value={form.name} onChange={(e) => patch({ name: e.target.value })} />
            </label>
            <label>
              {label("Возраст", "adults")}
              <input aria-label="Возраст собеседника" inputMode="numeric" maxLength={3} value={form.age} onChange={(e) => patch({ age: e.target.value.replace(/\D/g, "") })} placeholder="18+" />
            </label>
            <label>
              {label("Уровень флирта", "flirt")}
              <select aria-label="Уровень флирта" value={form.flirt} onChange={(e) => patch({ flirt: e.target.value as ConversationForm["flirt"] })}>
                <option>нет</option>
                <option>лёгкий</option>
                <option>заметный</option>
              </select>
            </label>
          </div>
          <label>
            Предыстория знакомства
            <input maxLength={600} value={form.backstory} onChange={(e) => patch({ backstory: e.target.value })} placeholder="Как и когда вы познакомились" />
          </label>
          <label>
            Манера речи
            <input maxLength={300} value={form.speech} onChange={(e) => patch({ speech: e.target.value })} placeholder="Например: коротко, с юмором" />
          </label>
          <label>
            Запретные темы
            <input maxLength={300} value={form.forbidden} onChange={(e) => patch({ forbidden: e.target.value })} />
          </label>
          <label>
            {label("Особые условия разговора", "special")}
            <textarea rows={3} maxLength={800} value={form.special} onChange={(e) => patch({ special: e.target.value })} placeholder="Девушка немного застенчивая, мы знакомы несколько дней. Не любит навязчивость." />
          </label>
          <small>Собеседник всегда может не согласиться, отказать или закончить разговор — это часть реалистичности.</small>
        </details>
        <label className="checkbox">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
          <span>
            Сохранить в «Мои разговоры» <HelpTip id="save-mine" onGuide={onGuide} />
          </span>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary big" onClick={() => void begin()}>
          Начать репетицию
        </button>
      </section>
      <MyConversations mine={mine} onStart={(s) => onStart(s, levelOptions.Обычная)} onChanged={onChanged} notify={notify} file={file} />
    </>
  );
}

/** 5.1 §16: «Мои разговоры» — хранятся локально. */
function MyConversations({
  mine,
  onStart,
  onChanged,
  notify,
  file,
}: {
  mine: Scenario[];
  onStart: (s: Scenario) => void;
  onChanged: () => void;
  notify: (t: string) => void;
  file: React.RefObject<HTMLInputElement | null>;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  async function importFile(f: File) {
    try {
      const parsed = scenarioSchema.safeParse(JSON.parse(await f.text()));
      if (!parsed.success) throw new Error();
      await storage.saveScenario({ ...parsed.data, id: `custom-${crypto.randomUUID()}`, custom: true });
      onChanged();
      notify("Разговор импортирован");
    } catch {
      notify("Файл не похож на сценарий приложения — импорт отменён");
    }
  }
  return (
    <section className="surface my-conversations">
      <h2>Мои разговоры</h2>
      <p className="muted">Хранятся только на этом устройстве.</p>
      <div className="row-actions">
        <button className="button subtle" onClick={() => file.current?.click()}>
          <Upload size={15} /> Импортировать
        </button>
        <input ref={file} type="file" accept="application/json,.json" hidden aria-label="Файл сценария" onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
      </div>
      {!mine.length && <p className="muted">Пока пусто. Отметьте «Сохранить в „Мои разговоры“» при создании.</p>}
      <ul className="episode-list">
        {mine.map((s) => (
          <li key={s.id}>
            <strong>{s.title}</strong>
            <small>{s.context.slice(0, 120)}</small>
            <div className="row-actions">
              <button className="button subtle" onClick={() => onStart(s)} aria-label={`Начать заново: ${s.title}`}>
                <Play size={14} /> Начать
              </button>
              <button
                className="button subtle"
                aria-label={`Переименовать: ${s.title}`}
                onClick={async () => {
                  const title = prompt("Новое название", s.title)?.trim();
                  if (title) {
                    await storage.saveScenario({ ...s, title: title.slice(0, 100) });
                    onChanged();
                  }
                }}
              >
                <Pencil size={14} /> Переименовать
              </button>
              <button
                className="button subtle"
                aria-label={`Дублировать: ${s.title}`}
                onClick={async () => {
                  await storage.saveScenario({ ...s, id: `custom-${crypto.randomUUID()}`, title: `${s.title} (копия)`.slice(0, 100) });
                  onChanged();
                }}
              >
                <Copy size={14} /> Копия
              </button>
              <button
                className="button subtle"
                aria-label={`Экспортировать: ${s.title}`}
                onClick={() => void download(new Blob([JSON.stringify(s, null, 2)], { type: "application/json" }), `${s.title.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40)}.json`)}
              >
                <Download size={14} /> Экспорт
              </button>
              {confirm === s.id ? (
                <>
                  <button
                    className="button subtle danger"
                    onClick={async () => {
                      await storage.remove("scenarios", s.id);
                      setConfirm(null);
                      onChanged();
                    }}
                  >
                    Да, удалить навсегда
                  </button>
                  <button className="button subtle" onClick={() => setConfirm(null)}>
                    Отмена
                  </button>
                </>
              ) : (
                <button className="button subtle" aria-label={`Удалить: ${s.title}`} onClick={() => setConfirm(s.id)}>
                  <Trash2 size={14} /> Удалить
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
