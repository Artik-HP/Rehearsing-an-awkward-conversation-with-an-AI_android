import type { MemoryRecord } from "../../shared/long-memory";
import type { TrainingMode } from "../../shared/difficulty-controller";
import { useState } from "react";
import {
  Ban,
  BriefcaseBusiness,
  Lightbulb,
  Wallet,
  Users,
  HeartHandshake,
  Plus,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { buildScenario } from "../../shared/graph";
import type { Seed } from "../../shared/graph";
import { personaIds } from "../../shared/types";
import type { Branch, Difficulty, PersonaId, Scenario } from "../../shared/types";
import { personaById } from "../../shared/simulation";
import type { ScenarioOutput, ValidateOutput } from "../../shared/ai-schemas";
import { makeCustomScenario } from "../domain/engine";
import { difficultyLabels } from "../domain/labels";
import {
  bossScenario,
  bossSubjects,
  bossTactics,
  bossTypes,
  doctorReasons,
  doctorScenario,
  financeScenario,
  financeSubjects,
  levelForPushiness,
  refusalAskers,
  refusalScenario,
  levelForHardness,
  partnerGoals,
  partnerReactions,
  partnerScenario,
  partnerTypes,
  specialties,
  conflictStyles,
  multiScenario,
} from "../domain/modes";
import type { Participant } from "../../shared/multi-party";
import type { BossSetup, DoctorSetup, FinanceSetup, PartnerSetup, RefusalSetup } from "../domain/modes";
import { scenarios } from "../domain/engine";
import { categories } from "../../shared/types";
import type { IdeasOutput } from "../../shared/ai-schemas";
import { ai } from "../lib/ai";
import type { Preferences } from "../lib/preferences";
import { storage } from "../lib/storage";
import type { DoctorExtras } from "../components/Rehearsal";

export interface StartOptions {
  branch?: Branch;
  difficulty?: Difficulty;
  extras?: DoctorExtras;
  mode?: "offline" | "ai";
  /** 5.1: режим тренировки (например, адаптивный) из конструктора разговора. */
  trainingMode?: TrainingMode;
  /** 7.0: продолжение истории — память прошлой сцены. */
  carry?: { records: MemoryRecord[]; scene: number; days: number; turnOffset?: number };
}
type Tab = "partner" | "doctor" | "boss" | "finance" | "refusal" | "multi" | "custom";
const sensitive =
  /секс|интим|близост|измен|насили|диагноз|лечени|таблет|препарат|психиатр|депресс|вещест|алкогол|наркот|долг|кредит|беремен|болезн|суицид/i;

export function Modes({
  prefs,
  notify,
  onStart,
  initialTab = "partner",
}: {
  prefs: Preferences;
  notify: (t: string) => void;
  onStart: (scenario: Scenario, options: StartOptions) => void;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const tabs: [Tab, string, typeof HeartHandshake][] = [
    ["partner", "Партнёр", HeartHandshake],
    ["doctor", "Врач", Stethoscope],
    ["boss", "Начальник", BriefcaseBusiness],
    ["finance", "Деньги", Wallet],
    ["refusal", "Сказать нет", Ban],
    ["multi", "Несколько участников", Users],
    ["custom", "Свой разговор", WandSparkles],
  ];
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">ПОДГОТОВКА К КОНКРЕТНОМУ РАЗГОВОРУ</span>
          <h1>Режимы тренировки</h1>
          <p>Настройте собеседника, цель и обстоятельства — сценарий соберётся под вас.</p>
        </div>
      </div>
      <div className="segmented mode-tabs" role="tablist" aria-label="Режим">
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "selected" : ""}
            onClick={() => setTab(id)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      {tab === "partner" && <PartnerForm prefs={prefs} onStart={onStart} />}
      {tab === "doctor" && <DoctorForm prefs={prefs} onStart={onStart} notify={notify} />}
      {tab === "boss" && <BossForm prefs={prefs} onStart={onStart} />}
      {tab === "finance" && <FinanceForm prefs={prefs} onStart={onStart} />}
      {tab === "refusal" && <RefusalForm onStart={onStart} />}
      {tab === "multi" && <MultiForm onStart={onStart} />}
      {tab === "custom" && <CustomBuilder prefs={prefs} onStart={onStart} notify={notify} />}
    </>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
function LevelSelect({ value, onChange }: { value: Difficulty; onChange: (d: Difficulty) => void }) {
  return (
    <label>
      Уровень сложности
      <select aria-label="Уровень сложности" value={value} onChange={(e) => onChange(e.target.value as Difficulty)}>
        {Object.entries(difficultyLabels).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

/* ------------------------------------------------------------------ */

function PartnerForm({ prefs, onStart }: { prefs: Preferences; onStart: (s: Scenario, o: StartOptions) => void }) {
  const [setup, setSetup] = useState<PartnerSetup>({
    type: "Ссора",
    reaction: "Обижается",
    goal: partnerGoals[0],
    details: "",
  });
  const [difficulty, setDifficulty] = useState<Difficulty>(prefs.difficulty);
  const patch = (v: Partial<PartnerSetup>) => setSetup((s) => ({ ...s, ...v }));
  return (
    <section className="surface mode-form">
      <h2>Тяжёлый разговор с партнёром</h2>
      <p className="muted">
        Цель — тренировать здоровую коммуникацию, а не заставить виртуального партнёра согласиться.
        Разговор может закончиться без счастливого финала, и это тоже допустимый исход.
      </p>
      <div className="form-grid">
        <Select label="Тип разговора" value={setup.type} options={Object.keys(partnerTypes)} onChange={(v) => patch({ type: v as PartnerSetup["type"] })} />
        <Select label="Реакция партнёра" value={setup.reaction} options={Object.keys(partnerReactions)} onChange={(v) => patch({ reaction: v })} />
        <Select label="Ваша цель" value={setup.goal} options={partnerGoals} onChange={(v) => patch({ goal: v })} />
        <LevelSelect value={difficulty} onChange={setDifficulty} />
      </div>
      <details className="tuning" open>
        <summary>Симулятор конфликта: опишите ситуацию подробнее (необязательно)</summary>
        <label>
          Причина ссоры
          <input maxLength={300} value={setup.cause ?? ""} onChange={(e) => patch({ cause: e.target.value })} placeholder="Например: я снова задержался на работе и не предупредил" />
        </label>
        <label>
          Моя точка зрения
          <input maxLength={300} value={setup.myView ?? ""} onChange={(e) => patch({ myView: e.target.value })} placeholder="Как вы видите ситуацию" />
        </label>
        <label>
          Что известно о позиции партнёра
          <input maxLength={300} value={setup.theirView ?? ""} onChange={(e) => patch({ theirView: e.target.value })} placeholder="Что партнёр говорил сам — не догадки" />
        </label>
        <label>
          Что произошло до этого
          <textarea rows={2} maxLength={600} value={setup.before ?? ""} onChange={(e) => patch({ before: e.target.value })} placeholder="Прошлые ссоры, обещания, договорённости — каждое отдельным предложением" />
        </label>
        <label>
          Чего я опасаюсь в этом разговоре
          <input maxLength={300} value={setup.fears ?? ""} onChange={(e) => patch({ fears: e.target.value })} placeholder="Например: что снова поссоримся" />
        </label>
        <Select label="Какой стиль общения тренирую" value={setup.style ?? "Не выбран"} options={["Не выбран", ...Object.keys(conflictStyles)]} onChange={(v) => patch({ style: (v === "Не выбран" ? undefined : v) as PartnerSetup["style"] })} />
        <small>
          Виртуальный партнёр строится по вашему описанию. Его реакции — несколько
          возможных вариантов, а не прогноз поведения конкретного человека.
        </small>
      </details>
      <label>
        Ваши обстоятельства (необязательно)
        <textarea
          rows={3}
          maxLength={600}
          value={setup.details}
          onChange={(e) => patch({ details: e.target.value })}
          placeholder="Коротко: что произошло. Не указывайте имена и личные данные."
        />
      </label>
      <button
        className="button primary"
        onClick={() => {
          const { scenario, branch } = partnerScenario(setup);
          onStart(scenario, { branch, difficulty });
        }}
      >
        Начать репетицию
      </button>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function DoctorForm({
  prefs,
  onStart,
  notify,
}: {
  prefs: Preferences;
  onStart: (s: Scenario, o: StartOptions) => void;
  notify: (t: string) => void;
}) {
  const [setup, setSetup] = useState<DoctorSetup>({
    specialty: "Терапевт",
    reason: "Непонятный диагноз",
    complaint: "",
    wants: "",
    questions: [],
    hardness: 3,
  });
  const [question, setQuestion] = useState("");
  const patch = (v: Partial<DoctorSetup>) => setSetup((s) => ({ ...s, ...v }));
  const add = () => {
    const q = question.trim();
    if (!q) return;
    patch({ questions: [...setup.questions, q].slice(0, 12) });
    setQuestion("");
  };
  void prefs;
  return (
    <section className="surface mode-form">
      <h2>Разговор с врачом</h2>
      <p className="medical-note">
        Тренажёр учит ясно описывать симптомы, задавать вопросы и уточнять риски. Это не медицинская
        консультация: виртуальный врач не ставит диагнозы и не меняет лечение.
      </p>
      <div className="form-grid">
        <Select label="Специальность врача" value={setup.specialty} options={specialties} onChange={(v) => patch({ specialty: v })} />
        <Select label="Причина обращения" value={setup.reason} options={Object.keys(doctorReasons)} onChange={(v) => patch({ reason: v })} />
      </div>
      <label>
        Основная жалоба
        <textarea rows={2} maxLength={600} value={setup.complaint} onChange={(e) => patch({ complaint: e.target.value })} placeholder="Что беспокоит, с какого времени, как часто" />
      </label>
      <label>
        Симптомы и сколько они длятся
        <textarea rows={2} maxLength={600} value={setup.symptoms ?? ""} onChange={(e) => patch({ symptoms: e.target.value })} placeholder="Например: головная боль по утрам около трёх недель, хуже после работы" />
      </label>
      <label>
        Что вас беспокоит или пугает
        <input maxLength={400} value={setup.concerns ?? ""} onChange={(e) => patch({ concerns: e.target.value })} placeholder="Например: боюсь, что это серьёзно, или что не воспримут всерьёз" />
      </label>
      <label>
        Что хотите получить от консультации
        <input maxLength={400} value={setup.wants} onChange={(e) => patch({ wants: e.target.value })} placeholder="Например: понять диагноз и следующие шаги" />
      </label>
      <label>
        Насколько трудно говорить на эту тему: {setup.hardness} из 5
        <input type="range" min={1} max={5} value={setup.hardness} aria-label="Насколько трудно говорить" onChange={(e) => patch({ hardness: Number(e.target.value) })} />
        <small>Чем труднее, тем мягче начнёт виртуальный врач.</small>
      </label>
      <div className="question-list">
        <h3>Мой список вопросов врачу</h3>
        <p className="micro-copy">Что боитесь забыть спросить? Вопросы отметятся, когда прозвучат в репетиции.</p>
        <div className="inline-add">
          <input
            aria-label="Новый вопрос врачу"
            value={question}
            maxLength={200}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
            placeholder="Например: какие побочные эффекты встречаются чаще всего?"
          />
          <button className="icon-button" aria-label="Добавить вопрос" onClick={add}>
            <Plus size={17} />
          </button>
        </div>
        <ul>
          {setup.questions.map((q, i) => (
            <li key={`${i}-${q}`}>
              {q}
              <button className="icon-button" aria-label={`Удалить вопрос ${i + 1}`} onClick={() => patch({ questions: setup.questions.filter((_, j) => j !== i) })}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
        {setup.questions.length > 0 && (
          <button
            className="text-button"
            onClick={() =>
              void storage
                .saveNote({
                  id: crypto.randomUUID(),
                  kind: "doctor-questions",
                  title: `Вопросы: ${setup.specialty}`,
                  text: setup.questions.join("\n"),
                  items: setup.questions,
                  date: new Date().toISOString(),
                })
                .then(() => notify("Список вопросов сохранён на устройстве."))
                .catch(() => notify("Не удалось сохранить список."))
            }
          >
            Сохранить список вопросов
          </button>
        )}
      </div>
      <button
        className="button primary"
        onClick={() => onStart(doctorScenario(setup), { difficulty: levelForHardness(setup.hardness), extras: { doctor: setup } })}
      >
        Начать репетицию приёма
      </button>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function BossForm({ prefs, onStart }: { prefs: Preferences; onStart: (s: Scenario, o: StartOptions) => void }) {
  const [setup, setSetup] = useState<BossSetup>({
    position: "",
    bossType: "Строгий",
    subject: "Повышение зарплаты",
    achievements: "",
    desired: "",
    minimum: "",
    concessions: "",
    risks: "",
    tactics: ["Нет бюджета", "Откладывает решение"],
  });
  const [difficulty, setDifficulty] = useState<Difficulty>(prefs.difficulty === "easy" ? "hard" : prefs.difficulty);
  const patch = (v: Partial<BossSetup>) => setSetup((s) => ({ ...s, ...v }));
  const field = (key: keyof BossSetup, label: string, placeholder: string) => (
    <label>
      {label}
      <input maxLength={300} value={(setup[key] as string | undefined) ?? ""} onChange={(e) => patch({ [key]: e.target.value })} placeholder={placeholder} />
    </label>
  );
  return (
    <section className="surface mode-form">
      <h2>Переговоры с начальником</h2>
      <div className="form-grid">
        {field("position", "Ваша должность", "Например: старший аналитик")}
        <Select label="Тип руководителя" value={setup.bossType} options={Object.keys(bossTypes)} onChange={(v) => patch({ bossType: v })} />
        <Select label="Предмет переговоров" value={setup.subject} options={Object.keys(bossSubjects)} onChange={(v) => patch({ subject: v })} />
        <LevelSelect value={difficulty} onChange={setDifficulty} />
      </div>
      {field("achievements", "Достижения и аргументы", "Цифры, проекты, факты")}
      {field("desired", "Желаемый результат", "Например: +15% к окладу")}
      {field("minimum", "Минимально приемлемый результат", "Например: +8% и пересмотр через полгода")}
      {field("evidence", "Доказательства", "Цифры, письма, отзывы, ссылки на результаты")}
      {field("concessions", "Возможные уступки", "Что вы готовы предложить взамен")}
      {field("alternative", "Альтернатива, если не договоритесь", "Например: искать другую работу, просить пересмотра через полгода")}
      {field("risks", "Ограничения и риски", "Что может пойти не так")}
      <fieldset className="tactics">
        <legend>Как будет вести себя руководитель</legend>
        {Object.keys(bossTactics).map((t) => (
          <label className="checkbox" key={t}>
            <input
              type="checkbox"
              checked={setup.tactics.includes(t)}
              onChange={(e) => patch({ tactics: e.target.checked ? [...setup.tactics, t] : setup.tactics.filter((x) => x !== t) })}
            />
            {t}
          </label>
        ))}
      </fieldset>
      <button className="button primary" onClick={() => onStart(bossScenario(setup), { difficulty, extras: { boss: setup } })}>
        Начать переговоры
      </button>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function FinanceForm({ prefs, onStart }: { prefs: Preferences; onStart: (s: Scenario, o: StartOptions) => void }) {
  const [setup, setSetup] = useState<FinanceSetup>({
    subject: "Вернуть долг",
    amount: "",
    deadline: "",
    desired: "",
    minimum: "",
    facts: "",
  });
  const [difficulty, setDifficulty] = useState<Difficulty>(prefs.difficulty);
  const patch = (v: Partial<FinanceSetup>) => setSetup((x) => ({ ...x, ...v }));
  const field = (key: keyof FinanceSetup, label: string, placeholder: string) => (
    <label>
      {label}
      <input maxLength={300} value={setup[key]} onChange={(e) => patch({ [key]: e.target.value })} placeholder={placeholder} />
    </label>
  );
  return (
    <section className="surface mode-form">
      <h2>Финансовый разговор</h2>
      <p className="muted">
        Деньги — одна из самых неудобных тем. Назовите сумму, срок и свой минимум — репетиция поможет
        говорить о них спокойно и без оправданий. Свой бюджет раскрывать не обязательно.
      </p>
      <div className="form-grid">
        <Select label="О чём разговор" value={setup.subject} options={Object.keys(financeSubjects)} onChange={(v) => patch({ subject: v })} />
        <LevelSelect value={difficulty} onChange={setDifficulty} />
        {field("amount", "Сумма", "Например: 40 000 ₽")}
        {field("deadline", "Срок", "Например: до 1 декабря")}
      </div>
      {field("desired", "Чего вы хотите добиться", "Например: вернуть всю сумму до конца месяца")}
      {field("minimum", "Минимально приемлемо", "Например: тремя платежами до февраля")}
      {field("facts", "Факты и договорённости", "Например: перевод был 12 марта, есть переписка")}
      <button className="button primary" onClick={() => onStart(financeScenario(setup), { difficulty, extras: { finance: setup } })}>
        Начать финансовый разговор
      </button>
    </section>
  );
}

function MultiForm({ onStart }: { onStart: (s: Scenario, o: StartOptions) => void }) {
  const [situation, setSituation] = useState("");
  const [goal, setGoal] = useState("");
  const [people, setPeople] = useState<Participant[]>([
    { name: "Мама", role: "мать", goal: "" },
    { name: "Папа", role: "отец", goal: "" },
  ]);
  const patch = (i: number, v: Partial<Participant>) =>
    setPeople((list) => list.map((p, k) => (k === i ? { ...p, ...v } : p)));
  const ready = people.filter((p) => p.name.trim()).length >= 2 && situation.trim().length > 5;
  return (
    <section className="surface mode-form">
      <h2>Разговор с несколькими участниками</h2>
      <p className="muted">
        Семейный совет, совещание, приём с родственником. Отвечает тот, к кому вы обращаетесь по имени
        или роли; иначе — по очереди. Участники знают только сказанное вслух. Нужен облачный ИИ.
      </p>
      <label>
        Ситуация
        <textarea rows={3} maxLength={1200} value={situation} onChange={(e) => setSituation(e.target.value)} placeholder="Например: родители хотят, чтобы мы все праздники проводили у них" />
      </label>
      <label>
        Чего вы хотите добиться
        <input maxLength={400} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Например: договориться чередовать праздники" />
      </label>
      {people.map((p, i) => (
        <fieldset key={i} className="participant">
          <legend>Участник {i + 1}</legend>
          <div className="form-grid">
            <label>
              Имя
              <input maxLength={40} value={p.name} onChange={(e) => patch(i, { name: e.target.value })} />
            </label>
            <label>
              Роль
              <input maxLength={80} value={p.role} onChange={(e) => patch(i, { role: e.target.value })} />
            </label>
          </div>
          <label>
            Чего хочет этот участник
            <input maxLength={300} value={p.goal} onChange={(e) => patch(i, { goal: e.target.value })} placeholder="Его позиция в этом разговоре" />
          </label>
        </fieldset>
      ))}
      {people.length < 3 && (
        <button className="button subtle" onClick={() => setPeople((l) => [...l, { name: "", role: "", goal: "" }])}>
          Добавить участника
        </button>
      )}
      <button
        className="button primary"
        disabled={!ready}
        onClick={() => onStart(multiScenario({ situation, goal, participants: people }), { mode: "ai" })}
      >
        Начать репетицию
      </button>
    </section>
  );
}

function RefusalForm({ onStart }: { onStart: (s: Scenario, o: StartOptions) => void }) {
  const [setup, setSetup] = useState<RefusalSetup>({
    asker: "Друг или подруга",
    request: "",
    pushiness: 3,
    alternative: "",
    privateReasons: false,
  });
  const patch = (v: Partial<RefusalSetup>) => setSetup((x) => ({ ...x, ...v }));
  return (
    <section className="surface mode-form">
      <h2>Сказать «нет»</h2>
      <p className="muted">
        Опишите свою реальную просьбу, которой хочется отказать, — приложение соберёт разговор именно о
        ней. Работает без интернета.
      </p>
      <div className="form-grid">
        <Select label="Кто просит" value={setup.asker} options={Object.keys(refusalAskers)} onChange={(v) => patch({ asker: v })} />
      </div>
      <label>
        Что вас просят сделать
        <input
          aria-label="Что вас просят сделать"
          maxLength={160}
          value={setup.request}
          onChange={(e) => patch({ request: e.target.value })}
          placeholder="В неопределённой форме: одолжить машину на выходные"
        />
      </label>
      <label>
        Насколько настойчив собеседник: {setup.pushiness} из 5
        <input
          type="range"
          min={1}
          max={5}
          value={setup.pushiness}
          aria-label="Настойчивость собеседника"
          onChange={(e) => patch({ pushiness: Number(e.target.value) })}
        />
      </label>
      <label>
        Что можете предложить взамен (необязательно)
        <input
          maxLength={160}
          value={setup.alternative}
          onChange={(e) => patch({ alternative: e.target.value })}
          placeholder="Например: подвезти до вокзала в субботу утром"
        />
      </label>
      <label className="checkbox">
        <input type="checkbox" checked={setup.privateReasons} onChange={(e) => patch({ privateReasons: e.target.checked })} />
        Не хочу объяснять личные причины
      </label>
      <button
        className="button primary"
        disabled={setup.request.trim().length < 3}
        onClick={() => onStart(refusalScenario(setup), { difficulty: levelForPushiness(setup.pushiness) })}
      >
        Начать тренировку отказа
      </button>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function CustomBuilder({
  prefs,
  onStart,
  notify,
}: {
  prefs: Preferences;
  onStart: (s: Scenario, o: StartOptions) => void;
  notify: (t: string) => void;
}) {
  const [description, setDescription] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<(ScenarioOutput & { id: string }) | null>(null);
  const [validation, setValidation] = useState<ValidateOutput | null>(null);
  const isSensitive = sensitive.test(description);
  const [sessionId] = useState(() => crypto.randomUUID());
  const built = (() => {
    if (!draft) return null;
    try {
      const { contradictions: _c, assumptions: _a, ...rest } = draft;
      void _c;
      void _a;
      return { scenario: { ...buildScenario(rest as Seed), custom: true, tag: "Мой сценарий" } as Scenario, error: "" };
    } catch {
      return { scenario: null, error: "Проверьте поля: каждая реплика должна быть заполнена (от 2 символов)." };
    }
  })();
  async function generate() {
    setBusy(true);
    setError("");
    setValidation(null);
    try {
      const result = await ai.send({
        mode: "scenario",
        consent: true,
        model: prefs.model || undefined,
        difficulty: prefs.difficulty,
        style: prefs.coachStyle,
        situation: "Пользователь описывает предстоящий сложный разговор своими словами.",
        goal: "Создать учебный сценарий для репетиции.",
        messages: [{ role: "user", content: description.trim().slice(0, 2000) }],
        sessionId,
      });
      setDraft({ ...(result.data as ScenarioOutput), id: `custom-${crypto.randomUUID()}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать сценарий.");
    } finally {
      setBusy(false);
    }
  }
  async function validate() {
    if (!built?.scenario) return;
    setBusy(true);
    setError("");
    try {
      const s = built.scenario;
      const compact = [
        `Название: ${s.title}`,
        `Роль: ${s.role}`,
        `Контекст: ${s.context}`,
        `Цель: ${s.goal}`,
        ...["start", "calm", "guilt", "pressure", "hidden", "objection", "memory", "twist", "partial"].map(
          (id) => `${id}: ${s.nodes[id]?.text ?? ""}`,
        ),
      ].join("\n");
      const result = await ai.send({
        mode: "validate",
        consent: true,
        model: prefs.model || undefined,
        difficulty: prefs.difficulty,
        style: prefs.coachStyle,
        situation: "Проверка учебного сценария перед репетицией.",
        goal: "Найти нереалистичные, небезопасные или противоречивые места.",
        messages: [{ role: "user", content: compact.slice(0, 4000) }],
        sessionId,
      });
      setValidation(result.data as ValidateOutput);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Проверка недоступна.");
    } finally {
      setBusy(false);
    }
  }
  const edit = (key: keyof ScenarioOutput, label: string, area = false) =>
    draft && (
      <label key={key}>
        {label}
        {area ? (
          <textarea rows={2} value={draft[key] as string} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
        ) : (
          <input value={draft[key] as string} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
        )}
      </label>
    );
  return (
    <section className="surface mode-form">
      <h2>Собственный сложный разговор</h2>
      <p className="muted">
        Опишите ситуацию обычными словами. ИИ выделит участников, цель и противоречия, а приложение
        построит проверенное дерево диалога. Всё, чего нет в описании, будет помечено как допущение —
        характер и мотивы реального человека не выдаются за факты.
      </p>
      <IdeasAndVariations prefs={prefs} consent={consent} sessionId={sessionId} onPick={(text) => setDescription(text)} />
      <label>
        Что за разговор вам предстоит?
        <textarea
          rows={5}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Например: хочу сказать соседу по квартире, что больше не готов один оплачивать интернет…"
        />
      </label>
      <div className={`cloud-notice ${isSensitive ? "sensitive" : ""}`}>
        <ShieldCheck size={18} />
        <div>
          <p>
            Описание будет отправлено OpenRouter и провайдеру модели. Не указывайте имена, адреса и
            контакты.
            {isSensitive && (
              <strong>
                {" "}
                В тексте есть медицинские, интимные или финансовые подробности. Отправляйте их, только
                если это действительно нужно для тренировки.
              </strong>
            )}
          </p>
          <label className="checkbox">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            Согласен отправить описание для создания сценария
          </label>
        </div>
      </div>
      <div className="button-row">
        <button className="button primary" disabled={!consent || busy || description.trim().length < 20} onClick={() => void generate()}>
          <Sparkles size={16} />
          {busy ? "Создаём…" : "Создать сценарий с ИИ"}
        </button>
        <OfflineCustom onStart={onStart} notify={notify} />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {draft && (
        <div className="draft">
          <h3>Черновик сценария — можно отредактировать</h3>
          {draft.assumptions.length > 0 && (
            <div className="quote-list warn">
              <h3>Допущения ИИ (не факты)</h3>
              <ul>{draft.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          )}
          {draft.contradictions.length > 0 && (
            <div className="quote-list">
              <h3>Основные противоречия</h3>
              <ul>{draft.contradictions.map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          )}
          <div className="form-grid">
            {edit("title", "Название")}
            {edit("role", "Собеседник")}
            <label>
              Характер собеседника
              <select value={draft.persona} onChange={(e) => setDraft({ ...draft, persona: e.target.value as PersonaId })}>
                {personaIds.map((p) => (
                  <option key={p} value={p}>
                    {personaById(p).label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {edit("context", "Ситуация", true)}
          {edit("goal", "Ваша цель")}
          {edit("opening", "Первая реплика собеседника", true)}
          {edit("guilt", "Давление чувством вины", true)}
          {edit("pressure", "Настойчивое давление", true)}
          {edit("objection", "Новый аргумент", true)}
          {edit("firm", "Ваша твёрдая формулировка", true)}
          {edit("compromise", "Ваш компромисс", true)}
          {built?.error && <p className="error">{built.error}</p>}
          {built?.scenario && (
            <p className="micro-copy">
              <ShieldCheck size={14} /> Структура проверена: {Object.keys(built.scenario.nodes).length} реплик, у каждой
              ветки есть путь к завершению.
            </p>
          )}
          {validation && (
            <div className={`quote-list ${validation.ok ? "good" : "warn"}`}>
              <h3>{validation.ok ? "ИИ-проверка: замечаний нет" : "ИИ-проверка: есть замечания"}</h3>
              <ul>
                {validation.issues.map((i) => (
                  <li key={i.text}>
                    <b>{i.severity === "error" ? "Ошибка" : i.severity === "warning" ? "Внимание" : "Заметка"}:</b> {i.text}
                  </li>
                ))}
                {validation.suggestions.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="button-row">
            <button className="button secondary" disabled={!built?.scenario || busy || !consent} onClick={() => void validate()}>
              Проверить сценарий ИИ
            </button>
            <button
              className="button primary"
              disabled={!built?.scenario}
              onClick={() => {
                const scenario = built!.scenario!;
                void storage
                  .saveScenario(scenario)
                  .then(() => {
                    notify("Сценарий сохранён в каталоге.");
                    onStart(scenario, {});
                  })
                  .catch(() => notify("Не удалось сохранить сценарий."));
              }}
            >
              Сохранить и начать
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
function OfflineCustom({ onStart, notify }: { onStart: (s: Scenario, o: StartOptions) => void; notify: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ title: "", role: "Собеседник", goal: "", context: "" });
  if (!open)
    return (
      <button className="button subtle" onClick={() => setOpen(true)}>
        Создать без ИИ
      </button>
    );
  return (
    <div className="draft">
      {(["title", "role", "goal", "context"] as const).map((k) => (
        <label key={k}>
          {{ title: "Название", role: "Кто собеседник", goal: "Ваша цель", context: "Что происходит" }[k]}
          <input value={v[k]} maxLength={k === "context" ? 1000 : 120} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </label>
      ))}
      <button
        className="button primary"
        disabled={!v.title.trim() || !v.goal.trim() || !v.context.trim()}
        onClick={() => {
          try {
            const scenario = makeCustomScenario(v.title, v.context, v.goal, v.role);
            void storage.saveScenario(scenario).then(() => {
              notify("Сценарий сохранён в каталоге.");
              onStart(scenario, {});
            });
          } catch {
            notify("Проверьте поля сценария.");
          }
        }}
      >
        Сохранить и начать
      </button>
    </div>
  );
}

const variations = [
  "Другие обстоятельства: та же тема, но другая ситуация и участники",
  "Сложнее: собеседник настойчивее и с неожиданным аргументом",
  "Мягче: доброжелательный собеседник, который просто не согласен",
  "Другой характер собеседника",
  "Неожиданный поворот уже в первой реплике",
  "Поменять роли: я — та сторона, которая просит",
];
function IdeasAndVariations({
  prefs,
  consent,
  sessionId,
  onPick,
}: {
  prefs: Preferences;
  consent: boolean;
  sessionId: string;
  onPick: (description: string) => void;
}) {
  const [category, setCategory] = useState<string>(categories[0]);
  const [theme, setTheme] = useState("");
  const [ideas, setIdeas] = useState<IdeasOutput["ideas"]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const v2 = scenarios.filter((x) => x.version === 2);
  const [baseId, setBaseId] = useState(v2[0]?.id ?? "");
  const [variation, setVariation] = useState(variations[0]);
  const base = v2.find((x) => x.id === baseId);
  async function loadIdeas() {
    setBusy(true);
    setError("");
    try {
      const result = await ai.send({
        mode: "ideas",
        consent: true,
        model: prefs.model || undefined,
        difficulty: prefs.difficulty,
        style: prefs.coachStyle,
        situation: "Пользователь ищет новые ситуации для тренировки сложных разговоров.",
        goal: "Предложить разнообразные реалистичные ситуации.",
        messages: [{ role: "user", content: `Категория: ${category}.${theme.trim() ? ` Тема: ${theme.trim().slice(0, 300)}` : ""}` }],
        sessionId,
      });
      setIdeas((result.data as IdeasOutput | undefined)?.ideas ?? []);
      if (!result.data) setError("ИИ не вернул идеи в нужном формате.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось получить идеи.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="draft ideas">
      <summary>
        <Lightbulb size={16} /> Нет идеи? ИИ предложит ситуации или вариацию готового сценария
      </summary>
      <div className="form-grid">
        <label>
          Категория
          <select aria-label="Категория идей" value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Тема (необязательно)
          <input value={theme} maxLength={300} onChange={(e) => setTheme(e.target.value)} placeholder="Например: деньги и родители" />
        </label>
      </div>
      <button className="button subtle" disabled={!consent || busy} onClick={() => void loadIdeas()}>
        <Sparkles size={15} /> {busy ? "Придумываем…" : "Предложить 5 ситуаций"}
      </button>
      {!consent && <small>Сначала отметьте согласие на отправку ниже.</small>}
      {error && <p className="error">{error}</p>}
      {ideas.length > 0 && (
        <ul className="idea-list">
          {ideas.map((idea) => (
            <li key={idea.title}>
              <button className="text-button" onClick={() => onPick(`${idea.title}. ${idea.description}`)}>
                <b>{idea.title}</b>
              </button>
              <small>
                {idea.category} · {idea.description}
              </small>
            </li>
          ))}
        </ul>
      )}
      <h3>Вариация готового сценария</h3>
      <div className="form-grid">
        <label>
          Сценарий
          <select aria-label="Сценарий для вариации" value={baseId} onChange={(e) => setBaseId(e.target.value)}>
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
        <label>
          Что изменить
          <select aria-label="Тип вариации" value={variation} onChange={(e) => setVariation(e.target.value)}>
            {variations.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <button
        className="button subtle"
        disabled={!base}
        onClick={() =>
          base &&
          onPick(
            `Создай вариацию сценария «${base.title}». Исходная ситуация: ${base.context} Цель пользователя: ${base.goal} Что изменить: ${variation}.`.slice(0, 2000),
          )
        }
      >
        Подставить описание вариации
      </button>
    </details>
  );
}
