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
import { V3Context, V3Debrief } from "./ScenarioV3Panels";
import { HelpTip } from "./HelpTip";
import { readReply } from "../../shared/reply-reading";
import { reverseRoles } from "../../shared/role-reversal";
import { nextSpeaker, unpackParticipants } from "../../shared/multi-party";
import { clearDraft, saveDraft, shouldSaveDraft } from "../lib/draft";
import { errorCode, recordDiagnostic } from "../lib/diagnostics";
import type { Level3, Tuning } from "../../shared/simulation";
import type {
  Branch,
  Choice,
  Difficulty,
  Message,
  PersonaId,
  Scenario,
  SimState,
} from "../../shared/types";
import {
  defaultTuning,
  allowTwist,
  applyDelta,
  initialState,
  personaById,
  personas,
} from "../../shared/simulation";
import { skillHints, skillLabels } from "../../shared/graph";
import type {
  CoachOutput,
  DialogueOutput,
  EvaluateOutput,
  PerspectiveOutput,
  SuggestOutput,
} from "../../shared/ai-schemas";
import { analyze, analyzeConversation } from "../domain/analysis";
import { startState, step } from "../domain/engine";
import type { EngineState } from "../domain/engine";
import { branchLabels, difficultyLabels } from "../domain/labels";
import {
  adaptiveDifficulty,
  modeFromDifficulty,
  trainingModes,
  trainingProfiles,
} from "../../shared/difficulty-controller";
import type { TrainingMode } from "../../shared/difficulty-controller";
import { characterFor } from "../../shared/character-engine";
import {
  doctorMemo,
  financePlan,
  negotiationPlan,
  questionAsked,
} from "../domain/modes";
import type { BossSetup, DoctorSetup, FinanceSetup } from "../domain/modes";
import { ai } from "../lib/ai";
import type { Preferences } from "../lib/preferences";
import {
  recognizeOnce,
  speak,
  speechSupport,
  stopRecognition,
  stopSpeaking,
} from "../lib/speech";
import type { SpeechSupport } from "../lib/speech";
import { storage } from "../lib/storage";
import {
  conversationWindow,
  normalizeMemory,
  restoreMemory,
} from "../../shared/conversation-memory";
import {
  addMemory,
  conversationLengthInfo,
  conversationLengths,
  earlySummary,
  formatMemory,
  groundDialogueFacts,
  retrieveMemory,
  syncRecords,
  sceneSituation,
  recallQuotes,
} from "../../shared/long-memory";
import type { ConversationLength, MemoryRecord } from "../../shared/long-memory";
import {
  conversationSafety,
  sensitiveContext,
} from "../../shared/conversation-safety";
import type { Attempt, Branch as Timeline } from "../lib/storage";
import { AudioPanel } from "./AudioPanel";
import { PerspectiveView } from "./PerspectiveView";
import { ReviewReflection } from "./ReviewReflection";
import {
  CopyBlock,
  EvaluationView,
  MemoryPanel,
  MirrorView,
  OutcomesPanel,
  WhyView,
  useMirror,
  ReportView,
  SafetyNotice,
  StatePanel,
} from "./RehearsalParts";

export { difficultyLabels };
/** Целые недавние сообщения и первая позиция пользователя, не более 14 сообщений / 14 000 символов. */
export const cloudHistory = conversationWindow;
export interface DoctorExtras {
  doctor?: DoctorSetup;
  boss?: BossSetup;
  finance?: FinanceSetup;
}
const isV2 = (s: Scenario) => s.version === 2;
export const SESSION_BUDGET_USD = 0.1;

export function Rehearsal({
  scenario,
  prefs,
  onBack,
  notify,
  initialAttempt,
  initialMode = "offline",
  initialBranch = "auto",
  initialDifficulty,
  initialTrainingMode,
  resume,
  extras = {},
  onSaved,
  onRetrain,
  carry,
  onNextScene,
}: {
  scenario: Scenario;
  prefs: Preferences;
  onBack: () => void;
  notify: (s: string) => void;
  initialAttempt?: Attempt;
  initialMode?: "offline" | "ai";
  initialBranch?: Branch;
  initialDifficulty?: Difficulty;
  initialTrainingMode?: TrainingMode;
  /** Продолжить с трудного эпизода из истории. */
  resume?: Message[];
  extras?: DoctorExtras;
  onSaved: () => void;
  /** Повторная тренировка V3: начать новую попытку с трудного момента. */
  onRetrain?: (resume: Message[]) => void;
  /** 7.0 §10/§19: продолжение истории — память и номер сцены из прошлой встречи. */
  /** turnOffset — сколько реплик пользователя было в прошлых встречах: нумерация памяти сквозная. */
  carry?: { records: MemoryRecord[]; scene: number; days: number; turnOffset?: number };
  onNextScene?: (carry: { records: MemoryRecord[]; scene: number; days: number; turnOffset?: number }) => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [trainingMode, setTrainingMode] = useState<TrainingMode>(
    initialAttempt?.trainingMode ??
      initialTrainingMode ??
      (initialDifficulty
        ? modeFromDifficulty(initialDifficulty)
        : prefs.trainingMode),
  );
  const profile = trainingProfiles[trainingMode];
  const [difficulty, setDifficulty] = useState<Difficulty>(
    initialAttempt?.difficulty ?? initialDifficulty ?? profile.difficulty,
  );
  const [persona, setPersona] = useState<PersonaId | undefined>(
    (initialAttempt?.persona as PersonaId | undefined) ?? scenario.persona,
  );
  const [branch, setBranch] = useState<Branch>(initialBranch);
  const [mode, setMode] = useState<"offline" | "ai">(
    initialAttempt?.mode ?? initialMode,
  );
  const [hints, setHints] = useState(
    trainingMode === "tutorial" ? true : profile.hints && prefs.hints,
  );
  const [twists, setTwists] = useState(profile.twists && prefs.twists);
  const [breathe, setBreathe] = useState(prefs.pauseBeforeReply);
  const [pauseLeft, setPauseLeft] = useState(0);
  const participants = unpackParticipants(scenario.setup);
  const opening = (sim: SimState): Message[] =>
    isV2(scenario)
      ? [
          {
            role: "assistant",
            content: scenario.nodes[scenario.start].text,
            nodeId: scenario.start,
            state: sim,
            ...(participants.length ? { speaker: participants[0].name } : {}),
          },
        ]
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
  const [suggestions, setSuggestions] = useState<
    SuggestOutput["options"] | null
  >(null);
  const [suggestConsent, setSuggestConsent] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluateOutput | null>(null);
  const [perspective, setPerspective] = useState<PerspectiveOutput | null>(
    null,
  );
  const [cost, setCost] = useState(initialAttempt?.cost ?? 0);
  const [memory, setMemory] = useState<string[]>(
    () =>
      initialAttempt?.memory ??
      restoreMemory(resume ?? [], scenario.memory).facts,
  );
  /** 7.0: типизированная долгая память; memory — её редактируемое текстовое представление. */
  const [records, setRecords] = useState<MemoryRecord[]>(() =>
    initialAttempt
      ? addMemory([], initialAttempt.memory ?? [], 0)
      : carry
        ? carry.records
        : restoreMemory(resume ?? [], scenario.memory).records,
  );
  const [length, setLength] = useState<ConversationLength>("open");
  const [tuning, setTuning] = useState<Tuning>(defaultTuning);
  /** 4.0 §11: ИИ играет пользователя, пользователь — собеседника. */
  const [reverse, setReverse] = useState(false);
  const [initiative, setInitiative] = useState<"low" | "normal" | "high" | "adaptive">("normal");
  const [search, setSearch] = useState("");
  const [nextDays, setNextDays] = useState(3);
  /** 7.0 §25: бюджет одной репетиции; после порога нужно явное подтверждение. */
  const [budgetOk, setBudgetOk] = useState(false);
  /** 5.1 §15: индекс реплики собеседника, которую разбирают. */
  const [reading, setReading] = useState<number | null>(null);
  const reversed = useMemo(() => reverseRoles(scenario), [scenario]);
  const [rememberScenario, setRememberScenario] = useState(false);
  const [timelines, setTimelines] = useState<Timeline[]>(
    initialAttempt?.branches ?? [],
  );
  const [twistCount, setTwistCount] = useState(
    () => restoreMemory(resume ?? [], scenario.memory).twistCount,
  );
  const [aiEnded, setAiEnded] = useState(false);
  const [safety, setSafety] = useState(false);
  const [sensitiveSaveConsent, setSensitiveSaveConsent] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [support, setSupport] = useState<SpeechSupport>({
    tts: false,
    recognition: false,
  });
  const [listening, setListening] = useState(false);
  const [saveStatus, setSaveStatus] = useState(
    initialAttempt ? "Результат из истории" : "",
  );
  const started = useRef(Date.now());
  const bottom = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const activeConversation = useRef(!initialAttempt);
  const voiceEpoch = useRef(0);
  const request = useRef<AbortController | null>(null);
  const node = scenario.nodes[engine.nodeId] ?? scenario.nodes[scenario.start];
  const userTurns = messages.filter((m) => m.role === "user").length;
  /** 7.0: реплики прошлых встреч — чтобы «ход 5» второй встречи не путался с «ходом 5» первой. */
  const turnOffset = carry?.turnOffset ?? 0;
  const mirror = useMirror(finished ? messages : []);
  const begun = userTurns > 0;
  const currentTurnRef = useRef(userTurns);
  currentTurnRef.current = userTurns;
  const medical = scenario.safety === "medical";
  const sensitive = sensitiveContext({
    ...scenario,
    context: `${scenario.context} ${messages.map((message) => message.content).join(" ")} ${timelines
      .flatMap((branch) => branch.messages)
      .map((message) => message.content)
      .join(" ")} ${memory.join(" ")} ${text}`,
  });
  const questions = extras.doctor?.questions ?? [];
  useEffect(() => {
    if (
      !prefs.scenarioMemoryEnabled ||
      prefs.privateMode ||
      initialAttempt ||
      resume
    )
      return;
    void storage
      .scenarioMemory(scenario.id)
      .then((saved) => {
        if (saved && mounted.current && currentTurnRef.current === 0) {
          const facts = normalizeMemory([
            ...(scenario.memory ?? []),
            ...saved.facts,
          ]);
          setMemory(facts);
          const restoredRecords = addMemory([], facts, 0);
          setRecords(restoredRecords);
          setMessages((previous) =>
            previous.map((message, index) =>
              index === 0
                ? {
                    ...message,
                    memorySnapshot: { facts, twistCount: 0, records: restoredRecords },
                  }
                : message,
            ),
          );
        }
      })
      .catch(() =>
        notify(
          "Сохранённая память недоступна; новая репетиция продолжится без неё.",
        ),
      );
  }, []);

  useEffect(() => {
    mounted.current = true;
    void speechSupport().then((s) => mounted.current && setSupport(s));
    return () => {
      mounted.current = false;
      voiceEpoch.current++;
      request.current?.abort();
      void stopSpeaking();
      void stopRecognition();
    };
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "nearest",
    });
  }, [messages.length, busy]);
  // 5.0 §14: черновик незавершённой репетиции для продолжения после закрытия.
  useEffect(() => {
    if (finished) {
      clearDraft();
      return;
    }
    if (
      shouldSaveDraft({
        privateMode: prefs.privateMode,
        sensitive,
        sensitiveConsent: sensitiveSaveConsent,
        finished,
        userTurns,
        replay: !!initialAttempt,
      })
    )
      saveDraft({ scenario, messages, difficulty, mode, date: new Date().toISOString() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, finished]);
  // Смена уровня или характера до первой реплики пересчитывает исходное состояние.
  useEffect(() => {
    if (begun || initialAttempt || resume) return;
    const fresh = startState(scenario, { difficulty, persona });
    setEngine(fresh);
    setMessages(opening(fresh.sim));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, persona]);

  const currentState =
    [...messages].reverse().find((m) => m.state)?.state ?? engine.sim;
  // Состояние ДО последней реплики пользователя: у реплики пользователя и ответа
  // собеседника одно и то же состояние, поэтому сравнивать соседние сообщения нельзя.
  const previousState = useMemo(() => {
    const lastUser = messages.map((m) => m.role).lastIndexOf("user");
    if (lastUser < 0) return undefined;
    return [...messages.slice(0, lastUser)].reverse().find((m) => m.state)
      ?.state;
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
  async function voiceReply(
    content: string,
    endOfTalk: boolean,
    force = false,
  ) {
    if ((!prefs.voiceReplies && !force) || !support.tts) return;
    const epoch = voiceEpoch.current;
    try {
      await speak(content, prefs.speechRate);
    } catch {
      return;
    }
    if (
      !endOfTalk &&
      (prefs.handsFree || force) &&
      support.recognition &&
      mounted.current &&
      epoch === voiceEpoch.current &&
      activeConversation.current
    )
      void listen();
  }
  async function listen() {
    if (!activeConversation.current) return;
    const epoch = voiceEpoch.current;
    if (listeningRef.current) {
      await stopRecognition();
      return;
    }
    setError("");
    listeningRef.current = true;
    setListening(true);
    try {
      const heard = (await recognizeOnce()).trim();
      if (
        !mounted.current ||
        !activeConversation.current ||
        epoch !== voiceEpoch.current ||
        !heard
      )
        return;
      if (prefs.autoSend) setHeardToSend(heard);
      else setText((t) => (t ? `${t} ${heard}` : heard));
    } catch (err) {
      if (mounted.current)
        setError(err instanceof Error ? err.message : "Речь не распознана.");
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
    if (extras.doctor)
      return doctorMemo(extras.doctor, list, scenario, checked);
    if (extras.boss) return negotiationPlan(extras.boss, list, scenario);
    if (extras.finance) return financePlan(extras.finance, list, scenario);
    return undefined;
  }
  async function finish(nextMessages = messages) {
    voiceEpoch.current++;
    activeConversation.current = false;
    setFinished(true);
    setError("");
    void stopSpeaking();
    void stopRecognition();
    if (prefs.privateMode) {
      setSaveStatus("Приватный режим: текст не сохранён.");
      return;
    }
    const sensitiveAttempt = sensitiveContext({
      ...scenario,
      context: `${scenario.context} ${nextMessages.map((message) => message.content).join(" ")} ${timelines
        .flatMap((branch) => branch.messages)
        .map((message) => message.content)
        .join(" ")} ${memory.join(" ")} ${text}`,
    });
    if (sensitiveAttempt && !sensitiveSaveConsent) {
      setSaveStatus(
        "Чувствительная история не сохранена: отдельное согласие не дано.",
      );
      return;
    }
    const attempt: Attempt = {
      id,
      scenario,
      messages: nextMessages,
      difficulty,
      trainingMode,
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
      setSaveStatus(
        "Результат не сохранён: хранилище недоступно или заполнено.",
      );
      return;
    }
    if (prefs.scenarioMemoryEnabled && rememberScenario) {
      try {
        await storage.saveScenarioMemory({
          id: scenario.id,
          title: scenario.title,
          facts: memory,
          date: new Date().toISOString(),
          sensitive: sensitiveAttempt,
        });
      } catch {
        notify(
          "Попытка сохранена, но память для следующей тренировки сохранить не удалось.",
        );
      }
    }
  }

  /* ---------------- ход пользователя ---------------- */
  async function reply(value: string, choice?: Choice) {
    const trimmed = value.trim();
    if (!trimmed || busy || finished || aiEnded || pauseLeft > 0) return;
    setSuggestions(null);
    const check = conversationSafety(trimmed);
    if (check.pause) {
      activeConversation.current = false;
      voiceEpoch.current++;
      setSafety(true);
      setText(trimmed);
      setError(check.message);
      void stopSpeaking();
      void stopRecognition();
      return;
    }
    setText("");
    setError("");
    if (mode === "offline") {
      const result = step(
        scenario,
        engine,
        { text: trimmed, choice },
        {
          difficulty,
          branch,
          persona,
          twists: twists && profile.twists,
          maxTurns: profile.maxTurns,
          tuning,
        },
      );
      const next: Message[] = [
        ...messages,
        {
          role: "user",
          content: trimmed,
          nodeId: engine.nodeId,
          state: result.sim,
          skill: result.skill,
        },
        {
          role: "assistant",
          content: result.reply.text,
          nodeId: result.nodeId,
          state: result.sim,
          ...(result.reply.kind === "twist"
            ? { twist: "Неожиданный поворот" }
            : {}),
        },
      ];
      setEngine(result);
      if (trainingMode === "adaptive")
        setDifficulty(
          adaptiveDifficulty(result.sim, userTurns + 1, difficulty),
        );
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
    if (cost >= SESSION_BUDGET_USD && !budgetOk) {
      setText(trimmed);
      setError(`Расход этой репетиции достиг ${cost.toFixed(3)}. Подтвердите продолжение кнопкой ниже.`);
      return;
    }
    const userMessage: Message = {
      role: "user",
      content: trimmed,
      nodeId: engine.nodeId,
      state: currentState,
    };
    const next: Message[] = [...messages, userMessage];
    setMessages(next);
    setBusy(true);
    request.current = new AbortController();
    const startedAt = performance.now();
    // 5.0 §5: в многоперсонажной сцене очерёдность определяет код.
    const speaker = participants.length
      ? nextSpeaker(participants, trimmed, [...messages].reverse().find((m) => m.speaker)?.speaker)
      : undefined;
    const level = levelOf(difficulty);
    const turn = userTurns + 1;
    const twistAllowed =
      twists &&
      profile.twists &&
      allowTwist({
        level,
        turn,
        used: twistCount,
        lastWasTwist: !!messages.at(-1)?.twist,
        state: currentState,
        random: Math.random,
        frequency: tuning.twists,
      });
    try {
      const result = await ai.send(
        {
          mode: "dialogue",
          consent: true,
          model: prefs.model || undefined,
          difficulty,
          style: prefs.coachStyle,
          situation: reverse
            ? reversed.situation
            : sceneSituation(scenario.context, carry),
          goal: reverse ? reversed.goal : scenario.goal,
          messages: cloudHistory(next),
          sessionId: id,
          context: {
            persona,
            role: reverse ? reversed.role : scenario.role,
            counterpartGoal: reverse
              ? reversed.counterpartGoal
              : characterFor(scenario, persona).currentGoal,
            hiddenInterests: reverse ? [] : scenario.hiddenInterests,
            // 7.0: не последние 12 строк, а отобранные по теме и закреплённые записи.
            memory: retrieveMemory(
              records,
              `${trimmed} ${messages.at(-1)?.content ?? ""}`,
              12,
              trimmed,
            ).map(formatMemory),
            ...(next.length > 12
              ? { summary: earlySummary(next, next.length - 12, records, 1400, turnOffset), quotes: recallQuotes(next, next.length - 12, trimmed) }
              : {}),
            state: currentState,
            twistAllowed,
            turn,
            length,
            tuning,
            ...(speaker ? { participants, speaker: speaker.name } : {}),
            ...(initiative !== "normal" ? { initiative } : {}),
            ...(length === "open"
              ? {}
              : { maxTurns: conversationLengthInfo[length].userTurns }),
            medical,
            ...(scenario.setup
              ? {
                  setup: Object.fromEntries(
                    Object.entries(scenario.setup).slice(0, 14),
                  ),
                }
              : {}),
          },
        },
        request.current.signal,
      );
      recordDiagnostic(result.fallback ? "ai-fallback" : "ai-ok", undefined, performance.now() - startedAt);
      if (!mounted.current) return;
      const data = result.data as DialogueOutput | undefined;
      const sim = data?.stateDelta
        ? applyDelta(currentState, data.stateDelta)
        : currentState;
      if (trainingMode === "adaptive")
        setDifficulty(adaptiveDifficulty(sim, turn, difficulty));
      const twist = data?.twist ? `Поворот: ${data.twist.reason}` : undefined;
      if (twist) setTwistCount((n) => n + 1);
      const newFacts = groundDialogueFacts(data?.newFacts ?? [], trimmed, result.text);
      const nextRecords = addMemory(records, newFacts, turn + turnOffset);
      setRecords(nextRecords);
      const nextMemory = normalizeMemory(
        [...memory, ...newFacts],
        60,
      );
      const nextTwistCount = twistCount + (twist ? 1 : 0);
      setMemory(nextMemory);
      if (data?.safety) setSafety(true);
      if (data?.end || data?.safety) setAiEnded(true);
      if (data?.end || data?.safety) activeConversation.current = false;
      setMessages([
        ...next.slice(0, -1),
        { ...userMessage, state: sim },
        {
          role: "assistant",
          content: result.text,
          state: sim,
          ...(speaker ? { speaker: speaker.name } : {}),
          memorySnapshot: {
            facts: nextMemory,
            twistCount: nextTwistCount,
            records: nextRecords,
          },
          ...(twist ? { twist } : {}),
        },
      ]);
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
      if (result.fallback)
        notify(
          "Ответ модели не прошёл проверку структуры: показан текст без обновления модели собеседника.",
        );
      if (breathe && !data?.end) setPauseLeft(4);
      if (!data?.safety) void voiceReply(result.text, !!data?.end);
    } catch (err) {
      recordDiagnostic("ai-error", errorCode(err), performance.now() - startedAt);
      if (mounted.current) {
        setMessages(messages);
        setText(trimmed);
        setError(
          err instanceof Error ? err.message : "Не удалось получить ответ.",
        );
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  /* ---------------- вернуться к моменту ---------------- */
  function editMemory(values: string[]) {
    // Редактирование относится к текущему моменту, а не к предшествующим веткам.
    setMemory(values);
    const synced = syncRecords(records, values, userTurns);
    setRecords(synced);
    setMessages((previous) => {
      const index = previous
        .map((message) => message.role)
        .lastIndexOf("assistant");
      return previous.map((message, i) =>
        i === index
          ? {
              ...message,
              memorySnapshot: { facts: values, twistCount, records: synced },
            }
          : message,
      );
    });
  }

  function repeat(index: number) {
    const selected = messages[index];
    if (selected.role !== "user") return;
    if (initialAttempt) {
      notify("Для повтора из истории начните новую репетицию этого сценария.");
      return;
    }
    voiceEpoch.current++;
    void stopSpeaking();
    void stopRecognition();
    const snapshot: Timeline = {
      id: crypto.randomUUID(),
      label: `Вариант ${timelines.length + 1}`,
      fromIndex: index,
      messages,
      outcome: lastOutcome(messages),
      finalState: currentState,
      date: new Date().toISOString(),
    };
    // 3.0 §14: до десяти сравнимых веток одного разговора.
    setTimelines((t) => [...t, snapshot].slice(-10));
    const kept = messages.slice(0, index);
    const restored = restoreMemory(kept, scenario.memory);
    setMemory(restored.facts);
    setRecords(restored.records);
    setTwistCount(restored.twistCount);
    setSafety(false);
    setMessages(kept);
    setEngine(rebuildEngine(scenario, kept, { difficulty, persona }));
    setText(selected.content);
    setFinished(false);
    activeConversation.current = true;
    setCoach(null);
    setEvaluation(null);
    setPerspective(null);
    setAiEnded(false);
    setError("");
    notify(
      "Эпизод открыт заново. Попробуйте другую формулировку — прошлый вариант сохранён для сравнения.",
    );
  }

  /* ---------------- тренер и оценщик ---------------- */
  /* ---------------- ИИ-подсказки в моменте ---------------- */
  // Работает и в автономном режиме: ИИ предлагает формулировки, а реагирует
  // на выбранную фразу движок сценария. Отдельное согласие на передачу текста.
  async function askSuggestions() {
    if (!(mode === "ai" ? consent : suggestConsent)) {
      setError(
        "Подтвердите передачу текста этой репетиции в облако для подсказок.",
      );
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
          messages: cloudHistory(
            messages,
            "Предложи варианты моей следующей реплики.",
          ),
          sessionId: id,
          context: {
            role: scenario.role,
            persona,
            counterpartGoal: scenario.counterpartGoal,
            medical,
          },
        },
        request.current.signal,
      );
      if (!mounted.current) return;
      const data = result.data as SuggestOutput | undefined;
      if (data?.options?.length) setSuggestions(data.options);
      else
        setError("ИИ не вернул варианты в нужном формате. Попробуйте ещё раз.");
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
    } catch (err) {
      if (mounted.current)
        setError(err instanceof Error ? err.message : "Подсказки недоступны.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function askAI(kind: "coach" | "evaluate" | "perspective") {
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
              : kind === "perspective"
                ? "Предложи проверяемые гипотезы о позиции виртуального собеседника, с цитатами и уточняющими вопросами."
                : "Сделай подробный разбор этой репетиции по заданному формату.",
          ),
          sessionId: id,
          context: { role: scenario.role, medical },
        },
        request.current.signal,
      );
      if (!mounted.current) return;
      if (kind === "coach")
        setCoach((result.data as CoachOutput | undefined) ?? result.text);
      else if (kind === "perspective" && result.data)
        setPerspective(result.data as PerspectiveOutput);
      else if (result.data) setEvaluation(result.data as EvaluateOutput);
      else
        setError(
          "Оценщик вернул ответ без нужной структуры. Попробуйте ещё раз.",
        );
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
    } catch (err) {
      if (mounted.current)
        setError(err instanceof Error ? err.message : "Тренер недоступен.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const report = useMemo(
    () => (finished ? analyzeConversation(messages, scenario) : null),
    [finished, messages, scenario],
  );
  const metrics = finished ? analyze(messages, scenario.goal) : [];
  const memo = finished
    ? (memoText(messages) ?? initialAttempt?.memo)
    : undefined;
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
          <span className="eyebrow">
            {finished ? "РАЗБОР ПОПЫТКИ" : "БЕЗОПАСНОЕ МЕСТО ДЛЯ ПРАКТИКИ"}
          </span>
          <h1>{scenario.title}</h1>
        </div>
        <span className="pill">
          <span className={`difficulty-dot ${difficulty}`} />
          {profile.label}
        </span>
      </div>
      {safety && (
        <SafetyNotice
          onStop={() => {
            setSafety(false);
            void finish();
          }}
          onClose={() => {
            setSafety(false);
            activeConversation.current = !finished && !aiEnded;
          }}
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
            <V3Context scenario={scenario} />
            {medical && (
              <p className="medical-note">
                Учебная симуляция общения с врачом, а не медицинская
                консультация. Не меняйте лечение и дозировки без реального
                врача.
              </p>
            )}
            {prefs.scenarioMemoryEnabled &&
              !prefs.privateMode &&
              !finished &&
              (!sensitive || sensitiveSaveConsent) && (
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={rememberScenario}
                    onChange={(event) =>
                      setRememberScenario(event.target.checked)
                    }
                  />
                  Сохранить память этого сценария для следующей тренировки
                </label>
              )}
            {sensitive && !finished && !prefs.privateMode && (
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={sensitiveSaveConsent}
                  onChange={(event) =>
                    setSensitiveSaveConsent(event.target.checked)
                  }
                />
                Разрешаю сохранять медицинские или интимные подробности этой
                попытки и её аудио на устройстве
              </label>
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
                    if (reverse) {
                      setReverse(false);
                      setMessages(opening(engine.sim));
                    }
                  }}
                >
                  <option value="offline">Автономный сценарий</option>
                  <option value="ai">Живая репетиция с ИИ</option>
                </select>
              </label>
              <label>
                <span className="label-row">
                  Сложность <HelpTip id="difficulty" />
                </span>
                <select
                  aria-label="Сложность"
                  value={trainingMode}
                  onChange={(e) => {
                    const value = e.target.value as TrainingMode;
                    const selected = trainingProfiles[value];
                    setTrainingMode(value);
                    setDifficulty(selected.difficulty);
                    setHints(selected.hints);
                    setTwists(selected.twists && prefs.twists);
                  }}
                >
                  {trainingModes.map((value) => (
                    <option key={value} value={value}>
                      {trainingProfiles[value].label}
                    </option>
                  ))}
                </select>
                <small>{profile.description}</small>
              </label>
              {mode === "ai" && (
                <label>
                  <span className="label-row">
                    Длина разговора <HelpTip id="length" />
                  </span>
                  <select
                    aria-label="Длина разговора"
                    value={length}
                    onChange={(e) =>
                      setLength(e.target.value as ConversationLength)
                    }
                  >
                    {conversationLengths.map((value) => (
                      <option key={value} value={value}>
                        {conversationLengthInfo[value].label}
                      </option>
                    ))}
                  </select>
                  <small>
                    {conversationLengthInfo[length].hint}. Важные отказы,
                    обещания и договорённости сохраняются в памяти даже
                    через сотни реплик.
                  </small>
                </label>
              )}
              {mode === "ai" && (
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={reverse}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setReverse(on);
                      setMessages(
                        on
                          ? [{ role: "assistant", content: reversed.firstLine, state: engine.sim }]
                          : opening(engine.sim),
                      );
                    }}
                  />
                  <span>
                    Поменяться ролями: ИИ говорит от вашего лица, вы отвечаете
                    за «{scenario.role}» <HelpTip id="reverse" />
                    <small>
                      Помогает увидеть ситуацию с другой стороны. Позиция,
                      которую играет ИИ, — модель по описанию сценария, а не
                      правда о реальном человеке.
                    </small>
                  </span>
                </label>
              )}
              <label>
                Характер собеседника
                <select
                  aria-label="Характер собеседника"
                  value={persona ?? ""}
                  onChange={(e) =>
                    setPersona(
                      (e.target.value || undefined) as PersonaId | undefined,
                    )
                  }
                >
                  {!scenario.persona && (
                    <option value="">Без заданного характера</option>
                  )}
                  {personaIds.map((pid) => (
                    <option key={pid} value={pid}>
                      {personaById(pid).label}
                      {pid === scenario.persona ? " (из сценария)" : ""}
                    </option>
                  ))}
                </select>
                <small>
                  {personas.find((p) => p.id === persona)?.behavior}
                </small>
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
                <input
                  type="checkbox"
                  checked={hints}
                  disabled={!profile.hints}
                  onChange={(e) => setHints(e.target.checked)}
                />
                Готовые фразы-подсказки
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={twists}
                  disabled={!profile.twists}
                  onChange={(e) => setTwists(e.target.checked)}
                />
                Неожиданные повороты (если разрешены режимом)
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={breathe}
                  onChange={(e) => setBreathe(e.target.checked)}
                />
                Пауза 4 секунды перед каждым ответом
              </label>
              <button
                type="button"
                className="button subtle"
                title="Без готовых фраз, с настойчивыми возражениями и яркими эмоциями. Договорённость не гарантирована."
                onClick={() => {
                  // 4.0 §9: «Реальный конфликт» — пресет поверх экспертного уровня.
                  const expert = trainingProfiles.expert;
                  setTrainingMode("expert");
                  setDifficulty(expert.difficulty);
                  setHints(false);
                  setBreathe(false);
                  setTwists(expert.twists && prefs.twists);
                  setTuning({ objections: "high", emotionality: "high", twists: "normal" });
                  notify("Режим «Реальный конфликт»: без подсказок, собеседник спорит всерьёз. Остановиться можно в любой момент.");
                }}
              >
                Реальный конфликт
              </button>
              <HelpTip id="real-conflict" />
              <details className="tuning">
                <summary>
                  Тонкая настройка собеседника <HelpTip id="tuning" />
                </summary>
                {(
                  [
                    ["objections", "Интенсивность возражений", ["Мягкие", "Обычные", "Настойчивые"]],
                    ["emotionality", "Эмоциональность собеседника", ["Сдержанный", "Обычная", "Яркая"]],
                    ["twists", "Неожиданные повороты", ["Редко", "Обычно", "Часто"]],
                  ] as const
                ).map(([key, label, names]) => (
                  <label key={key}>
                    {label}
                    <select
                      aria-label={label}
                      value={tuning[key]}
                      onChange={(e) =>
                        setTuning((t) => ({ ...t, [key]: e.target.value as Level3 }))
                      }
                    >
                      {(["low", "normal", "high"] as const).map((v, i) => (
                        <option key={v} value={v}>
                          {names[i]}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                {mode === "ai" && (
                  <label>
                    Инициативность собеседника
                    <select aria-label="Инициативность собеседника" value={initiative} onChange={(e) => setInitiative(e.target.value as typeof initiative)}>
                      <option value="low">Низкая</option>
                      <option value="normal">Средняя</option>
                      <option value="high">Высокая</option>
                      <option value="adaptive">Адаптивная</option>
                    </select>
                  </label>
                )}
                <small>
                  Влияет на выбор реакций и силу изменения состояния собеседника.
                  Даже при мягких возражениях собеседник не обязан соглашаться.
                </small>
              </details>
            </div>
          )}
          {mode === "ai" && !finished && (
            <div className="cloud-notice">
              <Cloud size={18} />
              <div>
                <strong>
                  Облачная обработка текста <HelpTip id="cloud" />
                </strong>
                <p>
                  Последние реплики и начальная позиция этой попытки (до 14
                  сообщений), краткое резюме более ранней части, до 12 заметок
                  памяти, описание ситуации, цель, характер собеседника и его
                  условное состояние будут переданы OpenRouter
                  и провайдеру модели. Аудио и голосовые записи остаются на
                  устройстве.
                  {medical ||
                  /интим|близост|секс|psych|психиатр|веществ/i.test(
                    scenario.title + scenario.context,
                  )
                    ? " Этот сценарий может содержать медицинские или интимные подробности — отправляйте только то, чем готовы поделиться."
                    : ""}
                </p>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                  />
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
                  {mode === "offline"
                    ? "Встроенный сценарий · без сети"
                    : "ИИ-собеседник · OpenRouter"}
                  {persona
                    ? ` · ${personaById(persona).label.toLowerCase()}`
                    : ""}
                </small>
              </div>
              <span className="status-dot" />
            </div>
            <div className="chat-body">
              <div className="chat-date">
                {finished ? "ЗАВЕРШЁННАЯ ПОПЫТКА" : "ВАША РЕПЕТИЦИЯ"}
              </div>
              {!begun && (
                <div className="opening-note">
                  {isV2(scenario)
                    ? "Собеседник начал разговор. Ответьте своими словами или выберите фразу ниже. Здесь можно пробовать и ошибаться."
                    : "Выберите первую фразу ниже или напишите свою. Здесь можно пробовать и ошибаться."}
                </div>
              )}
              {messages.length > 12 && (
                <div className="long-tools">
                  <input aria-label="Поиск по разговору" placeholder="Поиск по разговору" value={search} onChange={(e) => setSearch(e.target.value)} />
                  {search.trim().length > 1 && (
                    <ul className="plan-list">
                      {messages
                        .map((m, i) => ({ m, i }))
                        .filter(({ m }) => m.content.toLowerCase().includes(search.trim().toLowerCase()))
                        .slice(0, 8)
                        .map(({ m, i }) => (
                          <li key={i}>
                            <button className="text-button" onClick={() => document.getElementById(`msg-${i}`)?.scrollIntoView({ block: "center" })}>
                              {m.content.slice(0, 80)}
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                  {records.some((r) => ["refusal", "promise", "agreement", "boundary", "event"].includes(r.kind) && r.turn > 0) && (
                    <details>
                      <summary>Важные события разговора</summary>
                      <ul className="plan-list">
                        {records
                          .filter((r) => ["refusal", "promise", "agreement", "boundary", "event"].includes(r.kind) && r.turn > 0)
                          .slice(-10)
                          .map((r) => (
                            <li key={r.id}>
                              <button
                                className="text-button"
                                onClick={() => {
                                  let seen = 0;
                                  // Записи прошлых встреч (r.turn ≤ turnOffset) в этом разговоре не найдутся — прокрутки нет.
                                  const i = messages.findIndex((m) => m.role === "user" && ++seen === r.turn - turnOffset);
                                  if (i >= 0) document.getElementById(`msg-${i}`)?.scrollIntoView({ block: "center" });
                                }}
                              >
                                {formatMemory(r)}
                              </button>
                            </li>
                          ))}
                      </ul>
                    </details>
                  )}
                </div>
              )}
              {messages.map((message, index) => (
                <div
                  id={`msg-${index}`}
                  key={`${index}-${message.content.slice(0, 12)}`}
                  className={`message ${message.role}`}
                >
                  {message.twist && (
                    <span className="twist-badge">
                      <Zap size={12} /> {message.twist}
                    </span>
                  )}
                  {message.speaker && (
                    <strong className="speaker">{message.speaker}</strong>
                  )}
                  <span>{message.content}</span>
                  {message.role === "user" && message.skill && hints && (
                    <small
                      className="skill-tag"
                      title={skillHints[message.skill]}
                    >
                      {skillLabels[message.skill]}
                    </small>
                  )}
                  {message.role === "user" && (
                    <div className="message-actions">
                      <button
                        aria-label={`Сохранить фразу ${index + 1}`}
                        onClick={() => savePhrase(message.content)}
                      >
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
                  {message.role === "assistant" && index > 0 && (
                    <div className="message-actions">
                      <button
                        aria-label={`Разобрать ответ ${index + 1}`}
                        title="Почему собеседник так ответил?"
                        onClick={() => setReading(reading === index ? null : index)}
                      >
                        ?
                      </button>
                    </div>
                  )}
                  {reading === index && (
                    <div className="reply-reading" role="note">
                      {(() => {
                        const r = readReply(message.content);
                        return (
                          <>
                            {r.signals.length > 0 && <small>Признаки в тексте: {r.signals.join(", ")}.</small>}
                            <strong>Возможные толкования</strong>
                            <ul>
                              {r.interpretations.map((x) => (
                                <li key={x}>{x}</li>
                              ))}
                            </ul>
                            <strong>Уважительные варианты ответа</strong>
                            <ul>
                              {r.respectful.map((x) => (
                                <li key={x}>{x}</li>
                              ))}
                            </ul>
                            <small>Это предположения по тексту виртуального собеседника. Мысли реального человека так не прочитать.</small>
                          </>
                        );
                      })()}
                    </div>
                  )}
                  {message.role === "assistant" && support.tts && (
                    <div className="message-actions">
                      <button
                        aria-label={`Озвучить реплику ${index + 1}`}
                        onClick={() =>
                          void speak(message.content, prefs.speechRate).catch(
                            () => undefined,
                          )
                        }
                      >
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
                <div className="opening-note">
                  Собеседник завершил разговор. Можно подвести итог или
                  продолжить.
                </div>
              )}
              <div ref={bottom} />
            </div>
            {!finished && (
              <div className="chat-input-area">
                {pauseLeft > 0 && (
                  <div className="breathe" role="status" aria-live="polite">
                    <span className="breathe-ring" aria-hidden="true" />
                    <div>
                      <strong>
                        {pauseLeft % 2 === 0 ? "Вдох…" : "Выдох…"}
                      </strong>
                      <small>
                        Пауза перед ответом: {pauseLeft} с. Не обязательно
                        отвечать сразу.
                      </small>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => setPauseLeft(0)}
                    >
                      Пропустить
                    </button>
                  </div>
                )}
                {support.tts &&
                  support.recognition &&
                  !listening &&
                  messages.at(-1)?.role === "assistant" && (
                    <button
                      className="button subtle voice-start"
                      disabled={busy || pauseLeft > 0}
                      onClick={() =>
                        void voiceReply(messages.at(-1)!.content, false, true)
                      }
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
                  <div
                    className="reply-choices ai-suggestions"
                    aria-label="Варианты от ИИ"
                  >
                    <small className="section-label">
                      <Sparkles size={13} /> Варианты от ИИ — выберите или
                      измените
                    </small>
                    {suggestions.map((option) => (
                      <div className="choice-row" key={option.text}>
                        <button
                          onClick={() => void reply(option.text)}
                          disabled={busy || pauseLeft > 0}
                          title={option.why}
                        >
                          <span>
                            <b className="style-tag">{option.style}</b>{" "}
                            {option.text}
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
                      <input
                        type="checkbox"
                        checked={suggestConsent}
                        onChange={(e) => setSuggestConsent(e.target.checked)}
                      />
                      Разрешаю отправлять текст этой репетиции в OpenRouter для
                      подсказок
                    </label>
                  )}
                  <button
                    className="button subtle"
                    disabled={
                      busy ||
                      (!begun && !messages.length) ||
                      (mode === "ai" ? !consent : !suggestConsent)
                    }
                    onClick={() => void askSuggestions()}
                  >
                    <Sparkles size={15} /> Варианты ответа от ИИ
                  </button>
                </div>
                {mode === "offline" && !hints && (
                  <p className="micro-copy">
                    Режим без подсказок: ответьте полностью своими словами.
                  </p>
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
                    placeholder={
                      listening ? "Слушаю…" : "Или скажите по-своему…"
                    }
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        void reply(text);
                      }
                    }}
                  />
                  {support.recognition && (
                    <button
                      type="button"
                      className={`icon-button ${listening ? "recording" : ""}`}
                      aria-label={
                        listening
                          ? "Остановить распознавание"
                          : "Ответить голосом"
                      }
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
                    disabled={
                      !text.trim() ||
                      busy ||
                      pauseLeft > 0 ||
                      (mode === "ai" && !consent)
                    }
                  >
                    <Send size={19} />
                  </button>
                </form>
                <small className="input-note">
                  Enter — отправить · Shift + Enter — новая строка
                  {support.recognition
                    ? " · голос распознаётся на устройстве"
                    : ""}
                </small>
              </div>
            )}
          </section>
          {error && (
            <div className="error" role="alert">
              {error}
              {error.startsWith("Расход этой репетиции") && (
                <button
                  className="text-button"
                  onClick={() => {
                    setBudgetOk(true);
                    setError("");
                  }}
                >
                  Продолжить с расходом
                </button>
              )}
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
            <button
              className="button subtle"
              disabled={busy}
              onClick={() => void finish()}
            >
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
                Разбор опирается на текст и на реакции виртуального собеседника.
                Он не измеряет вашу личность, интонацию или эмоции и не
                предсказывает поведение реального человека.
              </p>
              <ReportView report={report} onSavePhrase={savePhrase} />
              <WhyView
                messages={messages}
                onRepeat={initialAttempt ? undefined : repeat}
              />
              <MirrorView
                habits={mirror}
                onRepeat={initialAttempt ? undefined : repeat}
              />
              {mirror.length > 0 && (
                <ReviewReflection
                  key={mirror.map((h) => h.id).join()}
                  title={scenario.title}
                  allowSave={
                    !prefs.privateMode && (!sensitive || sensitiveSaveConsent)
                  }
                  notify={notify}
                  claims={mirror.map((h) => ({
                    label: "Наблюдение «Честного зеркала»",
                    text: `${h.title}: ${h.observation}`,
                  }))}
                />
              )}
              <V3Debrief
                scenario={scenario}
                messages={messages}
                onRetrain={initialAttempt ? undefined : onRetrain}
              />
              <OutcomesPanel
                branches={timelines}
                current={{
                  messages,
                  outcome: lastOutcome(messages),
                  state: currentState,
                }}
              />
              {memo && (
                <CopyBlock
                  title={
                    extras.doctor
                      ? "Памятка на настоящий приём"
                      : extras.finance
                        ? "План финансового разговора"
                        : "План реальных переговоров"
                  }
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
                  ИИ разберёт текст этой попытки: тренер даст короткие советы,
                  оценщик — подробный разбор с фактами и интерпретациями.
                  Облачная обработка, возможна оплата по тарифу модели.
                </p>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={coachConsent}
                    onChange={(e) => setCoachConsent(e.target.checked)}
                  />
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
                  <button
                    className="button secondary"
                    disabled={!coachConsent || busy || !begun}
                    onClick={() => void askAI("perspective")}
                  >
                    Взгляд собеседника
                  </button>
                </div>
                {coach && typeof coach === "string" && (
                  <div className="ai-response">{coach}</div>
                )}
                {coach && typeof coach !== "string" && (
                  <div className="ai-response">
                    <p>{coach.summary}</p>
                    <ul>
                      {coach.tips.map((t) => (
                        <li key={t.title}>
                          <strong>{t.title}.</strong> {t.why}{" "}
                          <em>«{t.example}»</em>
                        </li>
                      ))}
                    </ul>
                    {coach.pauseAdvice && <p>{coach.pauseAdvice}</p>}
                  </div>
                )}
                {evaluation && (
                  <>
                    <EvaluationView data={evaluation} />
                    <ReviewReflection
                      key={JSON.stringify(evaluation)}
                      title={scenario.title}
                      allowSave={
                        !prefs.privateMode &&
                        (!sensitive || sensitiveSaveConsent)
                      }
                      notify={notify}
                      claims={[
                        ...evaluation.facts.map((text) => ({
                          label: "Факт по версии ИИ",
                          text,
                        })),
                        ...evaluation.interpretations.map((text) => ({
                          label: "Интерпретация",
                          text,
                        })),
                        ...evaluation.escalated.map((item) => ({
                          label: "Что усиливало конфликт",
                          text: `«${item.quote}» — ${item.note}`,
                        })),
                      ]}
                    />
                  </>
                )}
                {perspective && (
                  <>
                    <PerspectiveView data={perspective} />
                    <ReviewReflection
                      key={JSON.stringify(perspective)}
                      title={scenario.title}
                      allowSave={
                        !prefs.privateMode &&
                        (!sensitive || sensitiveSaveConsent)
                      }
                      notify={notify}
                      claims={perspective.hypotheses.map((item) => ({
                        label: "Гипотеза собеседника",
                        text: item.interpretation,
                      }))}
                    />
                  </>
                )}
              </div>
              {mode === "ai" && onNextScene && !initialAttempt && (
                <div className="next-scene">
                  <label>
                    Следующая встреча через
                    <select aria-label="Следующая встреча через" value={nextDays} onChange={(e) => setNextDays(Number(e.target.value))}>
                      <option value={1}>1 день</option>
                      <option value={3}>3 дня</option>
                      <option value={7}>неделю</option>
                    </select>
                  </label>
                  <button className="button subtle" onClick={() => onNextScene({ records, scene: (carry?.scene ?? 1) + 1, days: nextDays, turnOffset: turnOffset + userTurns })}>
                    Продолжить историю: следующая встреча
                  </button>
                  <small>Память о прошлой встрече перейдёт в новую сцену: собеседник не начнёт знакомство заново.</small>
                </div>
              )}
              <button className="button primary" onClick={onBack}>
                Выбрать следующую репетицию
                <ArrowRight size={17} />
              </button>
            </section>
          )}
        </div>
        <aside className="practice-aside">
          {prefs.showState && (begun || finished) && (
            <StatePanel
              state={currentState}
              previous={previousState}
              turn={userTurns}
            />
          )}
          <MemoryPanel
            items={memory}
            onRemove={
              mode === "ai" && !finished
                ? (i) => editMemory(memory.filter((_, j) => j !== i))
                : undefined
            }
            onEdit={
              mode === "ai" && !finished
                ? (index, text) =>
                    editMemory(
                      memory.map((value, i) => (i === index ? text : value)),
                    )
                : undefined
            }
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
                          onChange={(e) =>
                            setChecked((c) => ({ ...c, [q]: e.target.checked }))
                          }
                        />
                        {q}
                      </label>
                    </li>
                  );
                })}
              </ul>
              <small>
                Вопрос отмечается автоматически, если похожая формулировка
                прозвучала в вашей реплике.
              </small>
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
                Вам не нужно убеждать собеседника согласиться с вами. Достаточно
                понятно обозначить свою позицию. Договорённость, пауза и
                спокойное завершение без согласия — все допустимые исходы.
              </p>
              <div className="tip-number">01 / Пауза — тоже ответ</div>
            </div>
          )}
          <AudioPanel
            sessionId={id}
            title={scenario.title}
            privateMode={
              prefs.privateMode || (sensitive && !sensitiveSaveConsent)
            }
            quality={prefs.quality}
            notify={notify}
          />
          <p className="privacy-note">
            <ShieldCheck size={15} />
            {prefs.privateMode
              ? "Приватный режим включён"
              : "Данные хранятся на устройстве"}
          </p>
          {mode === "ai" && (
            <p className="micro-copy">
              Учтённая стоимость: ≈ ${cost.toFixed(5)}. Если провайдер не вернул
              стоимость, сумма может быть неполной.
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
  const lastAssistant = [...kept]
    .reverse()
    .find((m) => m.role === "assistant" && m.nodeId);
  const visits: Record<string, number> = {};
  for (const m of kept)
    if (m.role === "assistant" && m.nodeId)
      visits[m.nodeId] = (visits[m.nodeId] ?? 0) + 1;
  const nodeId =
    lastAssistant?.nodeId &&
    scenario.nodes[lastAssistant.nodeId] &&
    !scenario.nodes[lastAssistant.nodeId].terminal
      ? lastAssistant.nodeId
      : scenario.start;
  return {
    nodeId,
    sim:
      [...kept].reverse().find((m) => m.state)?.state ??
      initialState(options.persona, options.difficulty),
    visits: Object.keys(visits).length ? visits : base.visits,
    turn: kept.filter((m) => m.role === "user").length,
  };
}
