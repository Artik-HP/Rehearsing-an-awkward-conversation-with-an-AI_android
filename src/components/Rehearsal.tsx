import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Flag,
  Mic,
  Pencil,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Volume2,
  Zap,
} from "lucide-react";
import { levelOf, personaIds } from "../../shared/types";
import type { Branch, Choice, Difficulty, Message, PersonaId, Scenario, SimState } from "../../shared/types";
import { allowTwist, applyDelta, initialState, maxTurnsFor, personaById, personas } from "../../shared/simulation";
import { skillHints, skillLabels } from "../../shared/graph";
import type { CoachOutput, DialogueOutput, EvaluateOutput, SuggestOutput } from "../../shared/ai-schemas";
import { analyze, analyzeConversation } from "../domain/analysis";
import { startState, step } from "../domain/engine";
import type { EngineState } from "../domain/engine";
import { branchLabels, difficultyHints, difficultyLabels } from "../domain/labels";
import { doctorMemo, financePlan, negotiationPlan, questionAsked } from "../domain/modes";
import type { BossSetup, DoctorSetup, FinanceSetup } from "../domain/modes";
import { ai } from "../lib/ai";
import type { Preferences } from "../lib/preferences";
import { recognizeOnce, speak, speechSupport, stopRecognition, stopSpeaking } from "../lib/speech";
import type { SpeechSupport } from "../lib/speech";
import { storage } from "../lib/storage";
import type { Attempt, Branch as Timeline } from "../lib/storage";
import { AudioPanel } from "./AudioPanel";
import {
  CopyBlock,
  EvaluationView,
  MemoryPanel,
  OutcomesPanel,
  ReportView,
  SafetyNotice,
  StatePanel,
  needsSafety,
} from "./RehearsalParts";

export { difficultyLabels };
/** До 10 последних реплик и 8 000 символов уходят в облако; более ранний контекст — через память. */
export function cloudHistory(messages: Message[], question?: string) {
  const values = [
    ...messages.map(({ role, content }) => ({
      role,
      content: content.slice(0, 1800),
    })),
    ...(question ? [{ role: "user" as const, content: question }] : []),
  ];
  let size = 0;
  return values
    .slice(-10)
    .reverse()
    .filter((m) => {
      size += m.content.length;
      return size <= 8000;
    })
    .reverse();
}
export interface DoctorExtras {
  doctor?: DoctorSetup;
  boss?: BossSetup;
  finance?: FinanceSetup;
}
const isV2 = (s: Scenario) => s.version === 2;

export function Rehearsal({
  scenario,
  prefs,
  onBack,
  notify,
  initialAttempt,
  initialMode = "offline",
  initialBranch = "auto",
  initialDifficulty,
  resume,
  extras = {},
  onSaved,
}: {
  scenario: Scenario;
  prefs: Preferences;
  onBack: () => void;
  notify: (s: string) => void;
  initialAttempt?: Attempt;
  initialMode?: "offline" | "ai";
  initialBranch?: Branch;
  initialDifficulty?: Difficulty;
  /** Продолжить с трудного эпизода из истории. */
  resume?: Message[];
  extras?: DoctorExtras;
  onSaved: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [difficulty, setDifficulty] = useState<Difficulty>(
    initialAttempt?.difficulty ?? initialDifficulty ?? prefs.difficulty,
  );
  const [persona, setPersona] = useState<PersonaId | undefined>(
    (initialAttempt?.persona as PersonaId | undefined) ?? scenario.persona,
  );
  const [branch, setBranch] = useState<Branch>(initialBranch);
  const [mode, setMode] = useState<"offline" | "ai">(initialAttempt?.mode ?? initialMode);
  const [hints, setHints] = useState(prefs.hints);
  const [twists, setTwists] = useState(prefs.twists);
  const [breathe, setBreathe] = useState(prefs.pauseBeforeReply);
  const [pauseLeft, setPauseLeft] = useState(0);
  const opening = (sim: SimState): Message[] =>
    isV2(scenario)
      ? [{ role: "assistant", content: scenario.nodes[scenario.start].text, nodeId: scenario.start, state: sim }]
      : [];
  const [engine, setEngine] = useState<EngineState>(() =>
    rebuildEngine(scenario, resume ?? [], { difficulty, persona }),
  );
  const [messages, setMessages] = useState<Message[]>(
    () => initialAttempt?.messages ?? resume ?? opening(engine.sim),
  );
  const [text, setText] = useState("");
  const [finished, setFinished] = useState(!!initialAttempt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const [coachConsent, setCoachConsent] = useState(false);
  const [coach, setCoach] = useState<CoachOutput | string | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestOutput["options"] | null>(null);
  const [suggestConsent, setSuggestConsent] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluateOutput | null>(null);
  const [cost, setCost] = useState(initialAttempt?.cost ?? 0);
  const [memory, setMemory] = useState<string[]>(initialAttempt?.memory ?? scenario.memory ?? []);
  const [timelines, setTimelines] = useState<Timeline[]>(initialAttempt?.branches ?? []);
  const [twistCount, setTwistCount] = useState(0);
  const [aiEnded, setAiEnded] = useState(false);
  const [safety, setSafety] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [support, setSupport] = useState<SpeechSupport>({ tts: false, recognition: false });
  const [listening, setListening] = useState(false);
  const [saveStatus, setSaveStatus] = useState(initialAttempt ? "Результат из истории" : "");
  const started = useRef(Date.now());
  const bottom = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const request = useRef<AbortController | null>(null);
  const node = scenario.nodes[engine.nodeId] ?? scenario.nodes[scenario.start];
  const userTurns = messages.filter((m) => m.role === "user").length;
  const begun = userTurns > 0;
  const medical = scenario.safety === "medical";
  const questions = extras.doctor?.questions ?? [];

  useEffect(() => {
    mounted.current = true;
    void speechSupport().then((s) => mounted.current && setSupport(s));
    return () => {
      mounted.current = false;
      request.current?.abort();
      void stopSpeaking();
      void stopRecognition();
    };
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "nearest",
    });
  }, [messages, busy]);
  // Смена уровня или характера до первой реплики пересчитывает исходное состояние.
  useEffect(() => {
    if (begun || initialAttempt || resume) return;
    const fresh = startState(scenario, { difficulty, persona });
    setEngine(fresh);
    setMessages(opening(fresh.sim));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, persona]);

  const currentState = [...messages].reverse().find((m) => m.state)?.state ?? engine.sim;
  // Состояние ДО последней реплики пользователя: у реплики пользователя и ответа
  // собеседника одно и то же состояние, поэтому сравнивать соседние сообщения нельзя.
  const previousState = useMemo(() => {
    const lastUser = messages.map((m) => m.role).lastIndexOf("user");
    if (lastUser < 0) return undefined;
    return [...messages.slice(0, lastUser)].reverse().find((m) => m.state)?.state;
  }, [messages]);
  const lastOutcome = (list: Message[]) => {
    const last = [...list].reverse().find((m) => m.role === "assistant");
    return last?.nodeId ? scenario.nodes[last.nodeId]?.outcome : undefined;
  };

  /* ---------------- голос ---------------- */
  // Распознанный текст отправляется через состояние, а не из замыкания: к моменту,
  // когда пользователь договорил, разговор уже ушёл вперёд, и старое замыкание
  // отправило бы ответ относительно устаревшей истории.
  const [heardToSend, setHeardToSend] = useState<string | null>(null);
  const listeningRef = useRef(false);
  async function voiceReply(content: string, endOfTalk: boolean, force = false) {
    if ((!prefs.voiceReplies && !force) || !support.tts) return;
    try {
      await speak(content, prefs.speechRate);
    } catch {
      return;
    }
    if (!endOfTalk && (prefs.handsFree || force) && support.recognition && mounted.current) void listen();
  }
  async function listen() {
    if (listeningRef.current) {
      await stopRecognition();
      return;
    }
    setError("");
    listeningRef.current = true;
    setListening(true);
    try {
      const heard = (await recognizeOnce()).trim();
      if (!mounted.current || !heard) return;
      if (prefs.autoSend) setHeardToSend(heard);
      else setText((t) => (t ? `${t} ${heard}` : heard));
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Речь не распознана.");
    } finally {
      listeningRef.current = false;
      if (mounted.current) setListening(false);
    }
  }
  useEffect(() => {
    if (heardToSend === null) return;
    setHeardToSend(null);
    if (mode === "offline" || consent) void reply(heardToSend);
    else setText(heardToSend);
    // reply — функция текущего рендера, поэтому видит актуальную историю.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heardToSend]);
  useEffect(() => {
    if (pauseLeft <= 0) return;
    const timer = setTimeout(() => setPauseLeft((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [pauseLeft]);

  /* ---------------- сохранение ---------------- */
  function memoText(list: Message[]) {
    if (extras.doctor) return doctorMemo(extras.doctor, list, scenario, checked);
    if (extras.boss) return negotiationPlan(extras.boss, list, scenario);
    if (extras.finance) return financePlan(extras.finance, list, scenario);
    return undefined;
  }
  async function finish(nextMessages = messages) {
    setFinished(true);
    setError("");
    void stopSpeaking();
    if (prefs.privateMode) {
      setSaveStatus("Приватный режим: текст не сохранён.");
      return;
    }
    const attempt: Attempt = {
      id,
      scenario,
      messages: nextMessages,
      difficulty,
      mode,
      date: new Date().toISOString(),
      seconds: Math.round((Date.now() - started.current) / 1000),
      cost,
      outcome: lastOutcome(nextMessages),
      persona,
      branches: timelines,
      memory,
      memo: memoText(nextMessages),
    };
    try {
      await storage.saveAttempt(attempt);
      setSaveStatus("Результат сохранён на устройстве.");
      onSaved();
    } catch {
      setSaveStatus("Результат не сохранён: хранилище недоступно или заполнено.");
    }
  }

  /* ---------------- ход пользователя ---------------- */
  async function reply(value: string, choice?: Choice) {
    const trimmed = value.trim();
    if (!trimmed || busy || finished || pauseLeft > 0) return;
    setSuggestions(null);
    if (needsSafety(trimmed)) setSafety(true);
    setText("");
    setError("");
    if (mode === "offline") {
      const result = step(scenario, engine, { text: trimmed, choice }, {
        difficulty,
        branch,
        persona,
        twists,
      });
      const next: Message[] = [
        ...messages,
        { role: "user", content: trimmed, nodeId: engine.nodeId, state: result.sim, skill: result.skill },
        {
          role: "assistant",
          content: result.reply.text,
          nodeId: result.nodeId,
          state: result.sim,
          ...(result.reply.kind === "twist" ? { twist: "Неожиданный поворот" } : {}),
        },
      ];
      setEngine(result);
      setMessages(next);
      if (result.terminal) await finish(next);
      else {
        if (breathe) setPauseLeft(4);
        void voiceReply(result.reply.text, false);
      }
      return;
    }
    if (!consent) {
      setText(trimmed);
      setError("Подтвердите передачу текста этой репетиции в облако.");
      return;
    }
    const userMessage: Message = { role: "user", content: trimmed, nodeId: engine.nodeId, state: currentState };
    const next: Message[] = [...messages, userMessage];
    setMessages(next);
    setBusy(true);
    request.current = new AbortController();
    const level = levelOf(difficulty);
    const turn = userTurns + 1;
    const twistAllowed =
      twists &&
      allowTwist({
        level,
        turn,
        used: twistCount,
        lastWasTwist: !!messages.at(-1)?.twist,
        state: currentState,
        random: Math.random,
      });
    try {
      const result = await ai.send(
        {
          mode: "dialogue",
          consent: true,
          model: prefs.model || undefined,
          difficulty,
          style: prefs.coachStyle,
          situation: scenario.context,
          goal: scenario.goal,
          messages: cloudHistory(next),
          sessionId: id,
          context: {
            persona,
            role: scenario.role,
            counterpartGoal: scenario.counterpartGoal,
            hiddenInterests: scenario.hiddenInterests,
            memory: memory.slice(-12),
            state: currentState,
            twistAllowed,
            turn,
            maxTurns: maxTurnsFor(difficulty),
            medical,
            ...(scenario.setup ? { setup: Object.fromEntries(Object.entries(scenario.setup).slice(0, 14)) } : {}),
          },
        },
        request.current.signal,
      );
      if (!mounted.current) return;
      const data = result.data as DialogueOutput | undefined;
      const sim = data?.stateDelta ? applyDelta(currentState, data.stateDelta) : currentState;
      const twist = data?.twist ? `Поворот: ${data.twist.reason}` : undefined;
      if (twist) setTwistCount((n) => n + 1);
      if (data?.newFacts?.length)
        setMemory((m) => [...new Set([...m, ...data.newFacts])].slice(-12));
      if (data?.safety) setSafety(true);
      if (data?.end) setAiEnded(true);
      setMessages([
        ...next.slice(0, -1),
        { ...userMessage, state: sim },
        { role: "assistant", content: result.text, state: sim, ...(twist ? { twist } : {}) },
      ]);
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
      if (result.fallback) notify("Ответ модели не прошёл проверку структуры: показан текст без обновления модели собеседника.");
      if (breathe && !data?.end) setPauseLeft(4);
      void voiceReply(result.text, !!data?.end);
    } catch (err) {
      if (mounted.current) {
        setMessages(messages);
        setText(trimmed);
        setError(err instanceof Error ? err.message : "Не удалось получить ответ.");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  /* ---------------- вернуться к моменту ---------------- */
  function repeat(index: number) {
    const selected = messages[index];
    if (selected.role !== "user") return;
    if (initialAttempt) {
      notify("Для повтора из истории начните новую репетицию этого сценария.");
      return;
    }
    const snapshot: Timeline = {
      id: crypto.randomUUID(),
      label: `Вариант ${timelines.length + 1}`,
      fromIndex: index,
      messages,
      outcome: lastOutcome(messages),
      finalState: currentState,
      date: new Date().toISOString(),
    };
    setTimelines((t) => [...t, snapshot].slice(-5));
    const kept = messages.slice(0, index);
    setMessages(kept);
    setEngine(rebuildEngine(scenario, kept, { difficulty, persona }));
    setText(selected.content);
    setFinished(false);
    setCoach(null);
    setEvaluation(null);
    setAiEnded(false);
    setError("");
    notify("Эпизод открыт заново. Попробуйте другую формулировку — прошлый вариант сохранён для сравнения.");
  }

  /* ---------------- тренер и оценщик ---------------- */
  /* ---------------- ИИ-подсказки в моменте ---------------- */
  // Работает и в автономном режиме: ИИ предлагает формулировки, а реагирует
  // на выбранную фразу движок сценария. Отдельное согласие на передачу текста.
  async function askSuggestions() {
    if (!(mode === "ai" ? consent : suggestConsent)) {
      setError("Подтвердите передачу текста этой репетиции в облако для подсказок.");
      return;
    }
    setBusy(true);
    setError("");
    setSuggestions(null);
    request.current = new AbortController();
    try {
      const result = await ai.send(
        {
          mode: "suggest",
          consent: true,
          model: prefs.model || undefined,
          difficulty,
          style: prefs.coachStyle,
          situation: scenario.context,
          goal: scenario.goal,
          messages: cloudHistory(messages, "Предложи варианты моей следующей реплики."),
          sessionId: id,
          context: { role: scenario.role, persona, counterpartGoal: scenario.counterpartGoal, medical },
        },
        request.current.signal,
      );
      if (!mounted.current) return;
      const data = result.data as SuggestOutput | undefined;
      if (data?.options?.length) setSuggestions(data.options);
      else setError("ИИ не вернул варианты в нужном формате. Попробуйте ещё раз.");
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Подсказки недоступны.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function askAI(kind: "coach" | "evaluate") {
    setBusy(true);
    setError("");
    request.current = new AbortController();
    try {
      const result = await ai.send(
        {
          mode: kind,
          consent: true,
          model: prefs.model || undefined,
          difficulty,
          style: prefs.coachStyle,
          situation: scenario.context,
          goal: scenario.goal,
          messages: cloudHistory(
            messages,
            kind === "coach"
              ? "Разбери эту репетицию и предложи улучшения с примерами."
              : "Сделай подробный разбор этой репетиции по заданному формату.",
          ),
          sessionId: id,
          context: { role: scenario.role, medical },
        },
        request.current.signal,
      );
      if (!mounted.current) return;
      if (kind === "coach") setCoach((result.data as CoachOutput | undefined) ?? result.text);
      else if (result.data) setEvaluation(result.data as EvaluateOutput);
      else setError("Оценщик вернул ответ без нужной структуры. Попробуйте ещё раз.");
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : "Тренер недоступен.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const report = useMemo(
    () => (finished ? analyzeConversation(messages, scenario) : null),
    [finished, messages, scenario],
  );
  const metrics = finished ? analyze(messages, scenario.goal) : [];
  const memo = finished ? (memoText(messages) ?? initialAttempt?.memo) : undefined;
  const savePhrase = (value: string) =>
    void storage
      .saveFavorite(value)
      .then(() => notify("Фраза добавлена в «Мои фразы»."))
      .catch(() => notify("Не удалось сохранить фразу."));

  return (
    <div className="rehearsal-page">
      <button className="back-link" onClick={onBack}>
        <ArrowLeft size={17} />К сценариям
      </button>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{finished ? "РАЗБОР ПОПЫТКИ" : "БЕЗОПАСНОЕ МЕСТО ДЛЯ ПРАКТИКИ"}</span>
          <h1>{scenario.title}</h1>
        </div>
        <span className="pill">
          <span className={`difficulty-dot ${difficulty}`} />
          {difficultyLabels[difficulty]}
        </span>
      </div>
      {safety && (
        <SafetyNotice
          onStop={() => {
            setSafety(false);
            void finish();
          }}
          onClose={() => setSafety(false)}
        />
      )}
      <div className="rehearsal-layout">
        <div className="dialogue-column">
          <div className="context-card">
            <span className="section-label">Ваша ситуация</span>
            <p>{scenario.context}</p>
            <div className="goal">
              <Flag size={17} />
              <span>{scenario.goal}</span>
            </div>
            {medical && (
              <p className="medical-note">
                Учебная симуляция общения с врачом, а не медицинская консультация. Не меняйте
                лечение и дозировки без реального врача.
              </p>
            )}
          </div>
          {!begun && !finished && !initialAttempt && (
            <div className="practice-config">
              <label>
                Формат
                <select
                  aria-label="Формат"
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value as typeof mode);
                    setConsent(false);
                  }}
                >
                  <option value="offline">Автономный сценарий</option>
                  <option value="ai">Живая репетиция с ИИ</option>
                </select>
              </label>
              <label>
                Сложность
                <select
                  aria-label="Сложность"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                >
                  {Object.entries(difficultyLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <small>{difficultyHints[difficulty]}</small>
              </label>
              <label>
                Характер собеседника
                <select
                  aria-label="Характер собеседника"
                  value={persona ?? ""}
                  onChange={(e) => setPersona((e.target.value || undefined) as PersonaId | undefined)}
                >
                  {!scenario.persona && <option value="">Без заданного характера</option>}
                  {personaIds.map((pid) => (
                    <option key={pid} value={pid}>
                      {personaById(pid).label}
                      {pid === scenario.persona ? " (из сценария)" : ""}
                    </option>
                  ))}
                </select>
                <small>{personas.find((p) => p.id === persona)?.behavior}</small>
              </label>
              {mode === "offline" && (
                <label>
                  Реакция собеседника
                  <select
                    aria-label="Реакция собеседника"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value as Branch)}
                  >
                    {(isV2(scenario)
                      ? Object.keys(branchLabels)
                      : ["auto", "calm", "guilt", "pressure"]
                    ).map((value) => (
                      <option key={value} value={value}>
                        {branchLabels[value]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="checkbox">
                <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} />
                Готовые фразы-подсказки
              </label>
              <label className="checkbox">
                <input type="checkbox" checked={twists} onChange={(e) => setTwists(e.target.checked)} />
                Неожиданные повороты (уровни 3–5)
              </label>
              <label className="checkbox">
                <input type="checkbox" checked={breathe} onChange={(e) => setBreathe(e.target.checked)} />
                Пауза 4 секунды перед каждым ответом
              </label>
            </div>
          )}
          {mode === "ai" && !finished && (
            <div className="cloud-notice">
              <Cloud size={18} />
              <div>
                <strong>Облачная обработка текста</strong>
                <p>
                  До 10 последних реплик этой попытки, описание ситуации, цель, характер собеседника,
                  его условное состояние и память сценария будут переданы OpenRouter и провайдеру
                  модели. Аудио и голосовые записи остаются на устройстве.
                  {medical || /интим|близост|секс|psych|психиатр|веществ/i.test(scenario.title + scenario.context)
                    ? " Этот сценарий может содержать медицинские или интимные подробности — отправляйте только то, чем готовы поделиться."
                    : ""}
                </p>
                <label className="checkbox">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  Согласен отправлять текст этой репетиции
                </label>
                <button
                  className="text-button"
                  onClick={() => {
                    setMode("offline");
                    const fresh = startState(scenario, { difficulty, persona });
                    setEngine(fresh);
                    setMessages(opening(fresh.sim));
                    setConsent(false);
                    setError("");
                    notify("Автономный сценарий начнётся с первой реплики.");
                  }}
                >
                  Перейти в автономный режим
                </button>
              </div>
            </div>
          )}
          <section className="chat" aria-label="Диалог репетиции">
            <div className="chat-header">
              <div className="avatar">{scenario.role.slice(0, 1)}</div>
              <div>
                <strong>{scenario.role}</strong>
                <small>
                  {mode === "offline" ? "Встроенный сценарий · без сети" : "ИИ-собеседник · OpenRouter"}
                  {persona ? ` · ${personaById(persona).label.toLowerCase()}` : ""}
                </small>
              </div>
              <span className="status-dot" />
            </div>
            <div className="chat-body">
              <div className="chat-date">{finished ? "ЗАВЕРШЁННАЯ ПОПЫТКА" : "ВАША РЕПЕТИЦИЯ"}</div>
              {!begun && (
                <div className="opening-note">
                  {isV2(scenario)
                    ? "Собеседник начал разговор. Ответьте своими словами или выберите фразу ниже. Здесь можно пробовать и ошибаться."
                    : "Выберите первую фразу ниже или напишите свою. Здесь можно пробовать и ошибаться."}
                </div>
              )}
              {messages.map((message, index) => (
                <div key={`${index}-${message.content.slice(0, 12)}`} className={`message ${message.role}`}>
                  {message.twist && (
                    <span className="twist-badge">
                      <Zap size={12} /> {message.twist}
                    </span>
                  )}
                  <span>{message.content}</span>
                  {message.role === "user" && message.skill && hints && (
                    <small className="skill-tag" title={skillHints[message.skill]}>
                      {skillLabels[message.skill]}
                    </small>
                  )}
                  {message.role === "user" && (
                    <div className="message-actions">
                      <button aria-label={`Сохранить фразу ${index + 1}`} onClick={() => savePhrase(message.content)}>
                        <Star size={13} />
                      </button>
                      {!initialAttempt && (
                        <button
                          aria-label={`Повторить эпизод ${index + 1}`}
                          title="Вернуться к этому моменту и сказать по-другому"
                          disabled={busy}
                          onClick={() => repeat(index)}
                        >
                          <RefreshCw size={13} />
                        </button>
                      )}
                    </div>
                  )}
                  {message.role === "assistant" && support.tts && (
                    <div className="message-actions">
                      <button aria-label={`Озвучить реплику ${index + 1}`} onClick={() => void speak(message.content, prefs.speechRate).catch(() => undefined)}>
                        <Volume2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {busy && (
                <div role="status" className="typing">
                  Собеседник думает<span>•••</span>
                </div>
              )}
              {aiEnded && !finished && (
                <div className="opening-note">Собеседник завершил разговор. Можно подвести итог или продолжить.</div>
              )}
              <div ref={bottom} />
            </div>
            {!finished && (
              <div className="chat-input-area">
                {pauseLeft > 0 && (
                  <div className="breathe" role="status" aria-live="polite">
                    <span className="breathe-ring" aria-hidden="true" />
                    <div>
                      <strong>{pauseLeft % 2 === 0 ? "Вдох…" : "Выдох…"}</strong>
                      <small>Пауза перед ответом: {pauseLeft} с. Не обязательно отвечать сразу.</small>
                    </div>
                    <button className="text-button" onClick={() => setPauseLeft(0)}>
                      Пропустить
                    </button>
                  </div>
                )}
                {support.tts && support.recognition && !listening && messages.at(-1)?.role === "assistant" && (
                  <button
                    className="button subtle voice-start"
                    disabled={busy || pauseLeft > 0}
                    onClick={() => void voiceReply(messages.at(-1)!.content, false, true)}
                  >
                    <Volume2 size={16} /> Озвучить реплику и ответить голосом
                  </button>
                )}
                {mode === "offline" && hints && (
                  <div className="reply-choices" aria-label="Варианты ответа">
                    {node.choices.map((choice) => (
                      <div className="choice-row" key={choice.text}>
                        <button
                          onClick={() => void reply(choice.text, choice)}
                          disabled={busy || pauseLeft > 0}
                          title={skillHints[choice.skill]}
                        >
                          <span>{choice.text}</span>
                          <ArrowRight size={16} />
                        </button>
                        <button
                          className="icon-button"
                          aria-label={`Изменить фразу: ${choice.text.slice(0, 40)}`}
                          onClick={() => setText(choice.text)}
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {suggestions && (
                  <div className="reply-choices ai-suggestions" aria-label="Варианты от ИИ">
                    <small className="section-label">
                      <Sparkles size={13} /> Варианты от ИИ — выберите или измените
                    </small>
                    {suggestions.map((option) => (
                      <div className="choice-row" key={option.text}>
                        <button onClick={() => void reply(option.text)} disabled={busy || pauseLeft > 0} title={option.why}>
                          <span>
                            <b className="style-tag">{option.style}</b> {option.text}
                          </span>
                          <ArrowRight size={16} />
                        </button>
                        <button
                          className="icon-button"
                          aria-label={`Изменить вариант ИИ: ${option.text.slice(0, 40)}`}
                          onClick={() => setText(option.text)}
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="suggest-row">
                  {mode === "offline" && (
                    <label className="checkbox">
                      <input type="checkbox" checked={suggestConsent} onChange={(e) => setSuggestConsent(e.target.checked)} />
                      Разрешаю отправлять текст этой репетиции в OpenRouter для подсказок
                    </label>
                  )}
                  <button
                    className="button subtle"
                    disabled={busy || !begun && !messages.length || (mode === "ai" ? !consent : !suggestConsent)}
                    onClick={() => void askSuggestions()}
                  >
                    <Sparkles size={15} /> Варианты ответа от ИИ
                  </button>
                </div>
                {mode === "offline" && !hints && (
                  <p className="micro-copy">Режим без подсказок: ответьте полностью своими словами.</p>
                )}
                <form
                  className="message-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void reply(text);
                  }}
                >
                  <textarea
                    aria-label="Своя реплика"
                    value={text}
                    maxLength={1800}
                    rows={2}
                    placeholder={listening ? "Слушаю…" : "Или скажите по-своему…"}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void reply(text);
                      }
                    }}
                  />
                  {support.recognition && (
                    <button
                      type="button"
                      className={`icon-button ${listening ? "recording" : ""}`}
                      aria-label={listening ? "Остановить распознавание" : "Ответить голосом"}
                      onClick={() => void listen()}
                      disabled={busy}
                    >
                      {listening ? <Square size={17} /> : <Mic size={18} />}
                    </button>
                  )}
                  <button
                    className="icon-button send"
                    type="submit"
                    aria-label="Отправить реплику"
                    disabled={!text.trim() || busy || pauseLeft > 0 || (mode === "ai" && !consent)}
                  >
                    <Send size={19} />
                  </button>
                </form>
                <small className="input-note">
                  Enter — отправить · Shift + Enter — новая строка
                  {support.recognition ? " · голос распознаётся на устройстве" : ""}
                </small>
              </div>
            )}
          </section>
          {error && (
            <div className="error" role="alert">
              {error}
              {mode === "ai" && (
                <button
                  className="text-button"
                  onClick={() => {
                    setMode("offline");
                    const fresh = startState(scenario, { difficulty, persona });
                    setEngine(fresh);
                    setMessages(opening(fresh.sim));
                    setError("");
                  }}
                >
                  Продолжить автономно с первой реплики
                </button>
              )}
            </div>
          )}
          {!finished && begun && (
            <button className="button subtle" disabled={busy} onClick={() => void finish()}>
              <Check size={16} />
              Завершить и посмотреть разбор
            </button>
          )}
          {finished && report && (
            <section className="analysis">
              <div className="success-heading">
                <CheckCircle2 size={24} />
                <div>
                  <h2>Ещё один разговор стал понятнее</h2>
                  <p>{saveStatus}</p>
                </div>
              </div>
              <p className="muted">
                Разбор опирается на текст и на реакции виртуального собеседника. Он не измеряет
                вашу личность, интонацию или эмоции и не предсказывает поведение реального человека.
              </p>
              <ReportView report={report} onSavePhrase={savePhrase} />
              <OutcomesPanel
                branches={timelines}
                current={{ messages, outcome: lastOutcome(messages), state: currentState }}
              />
              {memo && (
                <CopyBlock
                  title={extras.doctor ? "Памятка на настоящий приём" : extras.finance ? "План финансового разговора" : "План реальных переговоров"}
                  text={memo}
                  onSave={() =>
                    void storage
                      .saveNote({
                        id: crypto.randomUUID(),
                        kind: extras.doctor ? "memo" : "plan",
                        title: scenario.title,
                        text: memo,
                        date: new Date().toISOString(),
                      })
                      .then(() => notify("Сохранено в заметки на устройстве."))
                      .catch(() => notify("Не удалось сохранить заметку."))
                  }
                />
              )}
              <details className="metrics-details">
                <summary>Подробные текстовые маркеры (8 параметров)</summary>
                <div className="metrics">
                  {metrics.map((metric) => (
                    <article key={metric.label}>
                      <div>
                        <h3>{metric.label}</h3>
                        <span className={`metric-tag ${metric.status}`}>
                          {metric.status === "observed"
                            ? "Найдено"
                            : metric.status === "unknown"
                              ? "Недостаточно данных"
                              : "Можно потренировать"}
                        </span>
                      </div>
                      <p>{metric.evidence}</p>
                      <small>{metric.improvement}</small>
                    </article>
                  ))}
                </div>
              </details>
              <div className="coach-card">
                <Sparkles size={23} />
                <h2>Посмотреть на разговор с тренером</h2>
                <p>
                  ИИ разберёт текст этой попытки: тренер даст короткие советы, оценщик — подробный
                  разбор с фактами и интерпретациями. Облачная обработка, возможна оплата по
                  тарифу модели.
                </p>
                <label className="checkbox">
                  <input type="checkbox" checked={coachConsent} onChange={(e) => setCoachConsent(e.target.checked)} />
                  Разрешаю передать текст этой попытки тренеру через OpenRouter
                </label>
                <div className="button-row">
                  <button
                    className="button primary"
                    disabled={!coachConsent || busy || !begun}
                    onClick={() => void askAI("coach")}
                  >
                    {busy ? "Ожидаем ответ…" : "Получить совет тренера"}
                    <Sparkles size={16} />
                  </button>
                  <button
                    className="button secondary"
                    disabled={!coachConsent || busy || !begun}
                    onClick={() => void askAI("evaluate")}
                  >
                    Подробный ИИ-разбор
                  </button>
                </div>
                {coach && typeof coach === "string" && <div className="ai-response">{coach}</div>}
                {coach && typeof coach !== "string" && (
                  <div className="ai-response">
                    <p>{coach.summary}</p>
                    <ul>
                      {coach.tips.map((t) => (
                        <li key={t.title}>
                          <strong>{t.title}.</strong> {t.why} <em>«{t.example}»</em>
                        </li>
                      ))}
                    </ul>
                    {coach.pauseAdvice && <p>{coach.pauseAdvice}</p>}
                  </div>
                )}
                {evaluation && <EvaluationView data={evaluation} />}
              </div>
              <button className="button primary" onClick={onBack}>
                Выбрать следующую репетицию
                <ArrowRight size={17} />
              </button>
            </section>
          )}
        </div>
        <aside className="practice-aside">
          {prefs.showState && (begun || finished) && <StatePanel state={currentState} previous={previousState} />}
          <MemoryPanel
            items={memory}
            onRemove={mode === "ai" && !finished ? (i) => setMemory((m) => m.filter((_, j) => j !== i)) : undefined}
          />
          {questions.length > 0 && (
            <div className="memory-panel">
              <div className="section-label">Мой список вопросов врачу</div>
              <ul>
                {questions.map((q) => {
                  const done = checked[q] ?? questionAsked(q, messages);
                  return (
                    <li key={q}>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={(e) => setChecked((c) => ({ ...c, [q]: e.target.checked }))}
                        />
                        {q}
                      </label>
                    </li>
                  );
                })}
              </ul>
              <small>Вопрос отмечается автоматически, если похожая формулировка прозвучала в вашей реплике.</small>
            </div>
          )}
          {!begun && !finished && (
            <div className="tip-card">
              <span className="eyebrow">ДЕРЖИТЕ В ФОКУСЕ</span>
              <h2>
                Спокойно.
                <br />
                Ясно.
                <br />
                <em>По-своему.</em>
              </h2>
              <p>
                Вам не нужно убеждать собеседника согласиться с вами. Достаточно понятно обозначить
                свою позицию. Договорённость, пауза и спокойное завершение без согласия — все
                допустимые исходы.
              </p>
              <div className="tip-number">01 / Пауза — тоже ответ</div>
            </div>
          )}
          <AudioPanel
            sessionId={id}
            title={scenario.title}
            privateMode={prefs.privateMode}
            quality={prefs.quality}
            notify={notify}
          />
          <p className="privacy-note">
            <ShieldCheck size={15} />
            {prefs.privateMode ? "Приватный режим включён" : "Данные хранятся на устройстве"}
          </p>
          {mode === "ai" && (
            <p className="micro-copy">
              Учтённая стоимость: ≈ ${cost.toFixed(5)}. Если провайдер не вернул стоимость, сумма может
              быть неполной.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Восстанавливает состояние движка по уже прозвучавшим репликам (возврат к моменту, продолжение из истории). */
function rebuildEngine(
  scenario: Scenario,
  kept: Message[],
  options: { difficulty: Difficulty; persona?: PersonaId },
): EngineState {
  const base = startState(scenario, options);
  if (!kept.length) return base;
  const lastAssistant = [...kept].reverse().find((m) => m.role === "assistant" && m.nodeId);
  const visits: Record<string, number> = {};
  for (const m of kept) if (m.role === "assistant" && m.nodeId) visits[m.nodeId] = (visits[m.nodeId] ?? 0) + 1;
  const nodeId =
    lastAssistant?.nodeId && scenario.nodes[lastAssistant.nodeId] && !scenario.nodes[lastAssistant.nodeId].terminal
      ? lastAssistant.nodeId
      : scenario.start;
  return {
    nodeId,
    sim: [...kept].reverse().find((m) => m.state)?.state ?? initialState(options.persona, options.difficulty),
    visits: Object.keys(visits).length ? visits : base.visits,
    turn: kept.filter((m) => m.role === "user").length,
  };
}
