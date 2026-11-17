import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { shouldSaveDraft } from "../lib/draft";
import type { Draft } from "../lib/draft";
import { useTurnRequest } from "../lib/useTurnRequest";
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
  stateAfterBreak,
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
import type { KeyUsage } from "../../shared/gateway";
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
  applyMemoryRevocations,
  conversationLengthInfo,
  conversationLengths,
  formatMemory,
  reviseMemory,
  sceneSituation,
} from "../../shared/long-memory";
import type { ConversationLength, MemoryOwner, MemoryRecord } from "../../shared/long-memory";
import { cloudVisibleHistory, dialogueChronicle, prepareDialogueTurn, rememberDialogueTurn, visibleDialogueRecords } from "../../shared/dialogue-controller";
import type { DialogueCarry, DialogueMeeting, DialogueSettings } from "../../shared/dialogue-controller";
import { possibleFactConfusion } from "../../shared/fact-guard";
import { evidenceIndex, groundEvaluation } from "../../shared/evaluation-evidence";
import { groundPerspective } from "../../shared/perspective-evidence";
import { speechVariety } from "../../shared/speech-variety";
import {
  conversationSafety,
  sensitiveContext,
} from "../../shared/conversation-safety";
import type { Attempt, Branch as Timeline } from "../lib/storage";
import { AudioPanel } from "./AudioPanel";
import { PerspectiveView } from "./PerspectiveView";
import { PreparationReview } from "./PreparationReview";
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

interface PendingAttempt {
  attempt: Attempt;
  sensitive: boolean;
}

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
  resumeDraft,
  initialInput,
  onTransfer,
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
  carry?: DialogueCarry;
  onNextScene?: (carry: DialogueCarry) => void;
  resumeDraft?: Draft;
  initialInput?: string;
  onTransfer?: (practicedCondition: boolean) => void;
}) {
  const [id] = useState(() => resumeDraft?.id ?? crypto.randomUUID());
  const [branchId, setBranchId] = useState(() => resumeDraft?.branchId ?? id);
  const savedSettings = resumeDraft?.settings ?? carry?.settings;
  const [trainingMode, setTrainingMode] = useState<TrainingMode>(
    initialAttempt?.trainingMode ??
      savedSettings?.trainingMode ??
      initialTrainingMode ??
      (initialDifficulty
        ? modeFromDifficulty(initialDifficulty)
        : prefs.trainingMode),
  );
  const profile = trainingProfiles[trainingMode];
  const [difficulty, setDifficulty] = useState<Difficulty>(
    initialAttempt?.difficulty ?? savedSettings?.difficulty ?? initialDifficulty ?? profile.difficulty,
  );
  const [persona, setPersona] = useState<PersonaId | undefined>(
    (initialAttempt?.persona as PersonaId | undefined) ?? (savedSettings ? savedSettings.persona : scenario.persona),
  );
  const [branch, setBranch] = useState<Branch>(initialBranch);
  const [mode, setMode] = useState<"offline" | "ai">(
    initialAttempt?.mode ?? initialMode,
  );
  const [hints, setHints] = useState(
    savedSettings?.hints ?? (trainingMode === "tutorial" ? true : profile.hints && prefs.hints),
  );
  const [twists, setTwists] = useState(savedSettings?.twists ?? (profile.twists && prefs.twists));
  const [breathe, setBreathe] = useState(savedSettings?.breathe ?? prefs.pauseBeforeReply);
  const [pauseLeft, setPauseLeft] = useState(0);
  const [reverse, setReverse] = useState(mode === "ai" && (savedSettings?.reverse ?? false));
  const reversed = useMemo(() => reverseRoles(scenario), [scenario]);
  const participants = useMemo(() => unpackParticipants(scenario.setup), [scenario.setup]);
  const opening = (sim: SimState, swapRoles = reverse): Message[] =>
    swapRoles
      ? [{ role: "assistant", content: reversed.firstLine, state: sim }]
      : isV2(scenario)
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
  const [engine, setEngine] = useState<EngineState>(() => {
    const restored = rebuildEngine(scenario, resume ?? [], { difficulty, persona });
    return !resume?.length && carry?.state ? { ...restored, sim: carry.state } : restored;
  });
  const [messages, setMessages] = useState<Message[]>(
    () => initialAttempt?.messages ?? (resume?.length ? resume : opening(engine.sim)),
  );
  const [text, setText] = useState(resumeDraft?.input ?? initialInput ?? "");
  const [finished, setFinished] = useState(!!initialAttempt);
  const { active: request, busy, begin: beginRequest, finish: finishRequest, isCurrent } = useTurnRequest();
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
  const [cost, setCost] = useState(initialAttempt?.cost ?? resumeDraft?.cost ?? 0);
  const [keyUsage, setKeyUsage] = useState<KeyUsage>();
  const baseFacts = carry?.records.filter((record) => !record.revoked).map((record) => record.content) ?? scenario.memory;
  const [memory, setMemory] = useState<string[]>(
    () =>
      initialAttempt?.memory ??
      restoreMemory(resume ?? [], baseFacts).facts,
  );
  /** 7.0: типизированная долгая память; memory — её редактируемое текстовое представление. */
  const [records, setRecords] = useState<MemoryRecord[]>(() =>
    initialAttempt
      ? restoreMemory(initialAttempt.messages, initialAttempt.memory).records
      : resume?.some((message) => message.memorySnapshot)
        ? restoreMemory(resume, baseFacts).records
        : carry?.records ?? restoreMemory(resume ?? [], baseFacts).records,
  );
  const [length, setLength] = useState<ConversationLength>(savedSettings?.length ?? "open");
  const [tuning, setTuning] = useState<Tuning>(savedSettings?.tuning ?? defaultTuning);
  const [initiative, setInitiative] = useState<DialogueSettings["initiative"]>(savedSettings?.initiative ?? "normal");
  const settings = useMemo<DialogueSettings>(() => ({
    difficulty, trainingMode, persona, reverse, length, initiative, tuning, hints, twists, breathe,
  }), [difficulty, trainingMode, persona, reverse, length, initiative, tuning, hints, twists, breathe]);
  const [search, setSearch] = useState("");
  const [expandedFrom, setExpandedFrom] = useState<number>();
  const [messageToOpen, setMessageToOpen] = useState<number>();
  const visibleFrom = Math.min(expandedFrom ?? Infinity, Math.max(0, messages.length - 80));
  const [nextDays, setNextDays] = useState(3);
  /** 7.0 §25: бюджет одной репетиции; после порога нужно явное подтверждение. */
  const [budgetOk, setBudgetOk] = useState(false);
  /** 5.1 §15: индекс реплики собеседника, которую разбирают. */
  const [reading, setReading] = useState<number | null>(null);
  const [rememberScenario, setRememberScenario] = useState(false);
  const [timelines, setTimelines] = useState<Timeline[]>(
    initialAttempt?.branches ?? resumeDraft?.branches ?? [],
  );
  const [twistCount, setTwistCount] = useState(
    () => restoreMemory(resume ?? [], scenario.memory).twistCount,
  );
  const [conversationEnd, setConversationEnd] = useState(resumeDraft?.end);
  const [safety, setSafety] = useState(resumeDraft?.end === "safety");
  const [sensitiveSaveConsent, setSensitiveSaveConsent] = useState(resumeDraft?.sensitiveSaveConsent === true);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [support, setSupport] = useState<SpeechSupport>({
    tts: false,
    recognition: false,
  });
  const [listening, setListening] = useState(false);
  const [voicePaused, setVoicePaused] = useState(false);
  const [saveStatus, setSaveStatus] = useState(
    initialAttempt ? "Результат из истории" : "",
  );
  const [failedAttempt, setFailedAttempt] = useState<PendingAttempt>();
  const [saving, setSaving] = useState(false);
  const [savedAttempt, setSavedAttempt] = useState(!!initialAttempt);
  const [disputedHabits, setDisputedHabits] = useState(initialAttempt?.disputedHabits ?? []);
  const savingAttempt = useRef(false);
  const [draftFailed, setDraftFailed] = useState(false);
  const hasStoredDraft = useRef(!!resumeDraft);
  const skipInitialCheckpoint = useRef(!!resumeDraft);
  // У старого черновика сохраняем прежний снимок до повторного согласия.
  const preserveLegacyDraft = useRef(!!resumeDraft && resumeDraft.sensitiveSaveConsent === undefined);
  const started = useRef(Date.now());
  const bottom = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const activeConversation = useRef(!initialAttempt && !conversationEnd);
  const voiceEpoch = useRef(0);
  const acceptedOfflineTurn = useRef<Message[] | undefined>(undefined);
  const node = scenario.nodes[engine.nodeId] ?? scenario.nodes[scenario.start];
  const userTurns = useMemo(() => messages.filter((message) => message.role === "user").length, [messages]);
  /** 7.0: реплики прошлых встреч — чтобы «ход 5» второй встречи не путался с «ходом 5» первой. */
  const turnOffset = carry?.turnOffset ?? initialAttempt?.carry?.turnOffset ?? 0;
  const meetings = carry?.meetings ?? initialAttempt?.carry?.meetings ?? [];
  const meetingDate = initialAttempt?.startedAt ?? initialAttempt?.date ?? resumeDraft?.startedAt ?? resumeDraft?.date ?? new Date(started.current).toISOString();
  const meeting: DialogueMeeting = {
    scene: carry?.scene ?? initialAttempt?.carry?.scene ?? 1,
    date: meetingDate,
    days: carry?.days ?? initialAttempt?.carry?.days ?? 0,
    firstTurn: turnOffset + 1,
    lastTurn: turnOffset + userTurns,
    place: scenario.setup?.place?.slice(0, 80),
  };
  const mirror = useMirror(finished ? messages : []);
  const begun = userTurns > 0;
  const currentTurnRef = useRef(userTurns);
  currentTurnRef.current = userTurns;
  const medical = scenario.safety === "medical";
  const sensitiveHistory = useMemo(() => {
    return sensitiveContext({
      ...scenario,
      context: `${scenario.context} ${scenario.goal} ${scenario.role} ${scenario.setup?.guidedBoundary ?? ""} ${messages.map((message) => message.content).join(" ")} ${timelines
        .map((branch) => `${branch.input ?? ""} ${branch.messages.map((message) => message.content).join(" ")}`)
        .join(" ")} ${memory.join(" ")} ${records.flatMap((record) => [record.source?.quote, record.source?.corroboration?.quote]).join(" ")}`,
    });
  }, [scenario, messages, timelines, memory, records]);
  const sensitive = sensitiveHistory || sensitiveContext({ context: text });
  const memoryMetadata = useMemo(() => {
    const indexes = new Map(messages.map((message, index) => [message.id, index]));
    const statuses = new Map<string, MemoryRecord["status"]>();
    const owners = new Map<string, MemoryOwner>();
    const sources = new Map<string, { quote: string; scene: number; index: number }>();
    for (const record of records) {
      if (record.revoked) continue;
      statuses.set(record.content, record.status);
      owners.set(record.content, record.owner);
      if (record.source) sources.set(record.content, {
        quote: record.source.quote, scene: record.source.scene, index: indexes.get(record.source.messageId) ?? -1,
      });
    }
    return { statuses, owners, sources };
  }, [messages, records]);
  const questions = extras.doctor?.questions ?? [];
  useEffect(() => {
    if (
      !prefs.scenarioMemoryEnabled ||
      prefs.privateMode ||
      initialAttempt ||
      resume || carry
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
  useEffect(() => {
    if (mode !== "ai" || !consent || prefs.privateMode || conversationEnd || finished) return;
    const check = new AbortController();
    const delay = window.setTimeout(() => {
      void ai.keyUsage(check.signal).then((usage) => {
        if (!check.signal.aborted) setKeyUsage(usage);
      }).catch(() => {});
    }, 600);
    return () => { window.clearTimeout(delay); check.abort(); };
  }, [mode, consent, cost, prefs.privateMode, conversationEnd, finished]);
  // 5.0 §14: черновик незавершённой репетиции для продолжения после закрытия.
  const draftInput = text.trim() ? text : "";
  const checkpointSequence = useRef(0);
  const saveCheckpoint = useCallback(async (list: Message[], end: Draft["end"], input: string) => {
    const sequence = ++checkpointSequence.current;
    hasStoredDraft.current = true;
    if (sensitiveSaveConsent) preserveLegacyDraft.current = false;
    const saved = await storage.saveDraft({
      id, branchId, scenario, messages: list, difficulty, mode,
      date: new Date().toISOString(), startedAt: meetingDate,
      carry, settings, branches: timelines.length ? timelines : undefined,
      input: input || undefined, cost, end,
      sensitiveSaveConsent: sensitiveSaveConsent ? true : undefined,
    }).then(() => true, () => false);
    if (sequence === checkpointSequence.current && mounted.current) setDraftFailed(!saved);
    if (saved) preserveLegacyDraft.current = false;
  }, [id, branchId, scenario, difficulty, mode, meetingDate, carry, settings, timelines, cost, sensitiveSaveConsent]);
  useEffect(() => {
    if (skipInitialCheckpoint.current) {
      skipInitialCheckpoint.current = false;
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
        hasInput: !!draftInput || scenario.setup?.guidedPractice === "1",
      })
    )
      void saveCheckpoint(messages, conversationEnd, draftInput);
    else if (!finished && !initialAttempt && hasStoredDraft.current && !(preserveLegacyDraft.current && sensitive && !prefs.privateMode)) {
      const sequence = ++checkpointSequence.current;
      hasStoredDraft.current = false;
      void storage.deleteDraft(id).then(
        () => { if (sequence === checkpointSequence.current && mounted.current) setDraftFailed(false); },
        () => {
          if (sequence !== checkpointSequence.current) return;
          hasStoredDraft.current = true;
          if (mounted.current) setDraftFailed(true);
        },
      );
    }
  }, [id, messages, conversationEnd, draftInput, prefs.privateMode, sensitive, sensitiveSaveConsent, finished, userTurns, initialAttempt, saveCheckpoint, scenario.setup]);
  // Смена уровня или характера до первой реплики пересчитывает исходное состояние.
  useEffect(() => {
    if (begun || initialAttempt || resume || carry) return;
    const fresh = startState(scenario, { difficulty, persona });
    setEngine(fresh);
    setMessages(opening(fresh.sim));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty, persona]);

  const currentState = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index--) {
      if (messages[index].state) return messages[index].state!;
    }
    return engine.sim;
  }, [messages, engine.sim]);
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
  const listeningRef = useRef(false);
  const [voiceApproval, setVoiceApproval] = useState<{ text: string; epoch: number }>();
  function pauseVoice() {
    voiceEpoch.current++;
    setVoicePaused(true);
    void stopSpeaking();
    void stopRecognition();
  }
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && (prefs.handsFree || prefs.voiceReplies || listeningRef.current)) pauseVoice();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [prefs.handsFree, prefs.voiceReplies]);
  async function voiceReply(
    content: string,
    endOfTalk: boolean,
    force = false,
  ) {
    if ((!prefs.voiceReplies && !force) || (voicePaused && !force) || document.hidden || !support.tts) return;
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
    if (!activeConversation.current || document.hidden) return;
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
      setText((t) => (t ? `${t} ${heard}` : heard));
      if (prefs.handsFree && prefs.autoSend && support.tts) {
        const preview = text ? `${text} ${heard}` : heard;
        await speak("Проверьте распознанную фразу. Чтобы отправить её, скажите «отправить реплику».", prefs.speechRate);
        if (!mounted.current || epoch !== voiceEpoch.current || document.hidden || !activeConversation.current) return;
        const confirmation = (await recognizeOnce()).toLowerCase().replace(/[.!?…]/gu, "").trim();
        if (confirmation === "отправить реплику" && mounted.current && epoch === voiceEpoch.current) {
          setVoiceApproval({ text: preview, epoch });
        }
      }
    } catch (err) {
      if (mounted.current && epoch === voiceEpoch.current)
        setError(err instanceof Error ? err.message : "Речь не распознана.");
    } finally {
      listeningRef.current = false;
      if (mounted.current) setListening(false);
    }
  }
  useEffect(() => {
    if (!voiceApproval) return;
    setVoiceApproval(undefined);
    if (voiceApproval.epoch === voiceEpoch.current && voiceApproval.text === text && (mode === "offline" || consent)) {
      void reply(text);
    }
    // Используем состояние текущего экрана на момент подтверждения.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceApproval]);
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
    if (request.current || savingAttempt.current || finished) return;
    voiceEpoch.current++;
    activeConversation.current = false;
    setFinished(true);
    setError("");
    void stopSpeaking();
    void stopRecognition();
    if (prefs.privateMode) {
      void storage.deleteDraft(id).catch(() => notify("Не удалось удалить сохранённый черновик."));
      setSaveStatus("Приватный режим: текст не сохранён.");
      return;
    }
    const sensitiveAttempt = sensitive || (nextMessages !== messages && nextMessages.slice(messages.length).some((message) =>
      sensitiveContext({ context: message.content })));
    if (sensitiveAttempt && !sensitiveSaveConsent) {
      void storage.deleteDraft(id).catch(() => notify("Не удалось удалить сохранённый черновик."));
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
      startedAt: meetingDate,
      seconds: Math.round((Date.now() - started.current) / 1000),
      cost,
      outcome: lastOutcome(nextMessages),
      persona,
      branches: timelines,
      memory,
      disputedHabits,
      ...(carry ? { carry: { scene: carry.scene, days: carry.days, turnOffset, historyId: carry.historyId, meetings } } : {}),
      memo: memoText(nextMessages),
    };
    await persistAttempt({ attempt, sensitive: sensitiveAttempt }, saveCheckpoint(nextMessages, conversationEnd ?? "complete", nextMessages === messages ? draftInput : ""));
  }
  async function persistAttempt(pending: PendingAttempt, checkpoint?: Promise<void>) {
    if (savingAttempt.current) return;
    savingAttempt.current = true;
    setSaving(true);
    setSaveStatus("Сохраняем результат…");
    const { attempt, sensitive: sensitiveAttempt } = pending;
    try {
      await checkpoint;
      await storage.finishAttempt(attempt);
      hasStoredDraft.current = false;
      setSavedAttempt(true);
      setFailedAttempt(undefined);
      setSaveStatus("Результат сохранён на устройстве.");
      onSaved();
    } catch {
      setFailedAttempt(pending);
      setSaveStatus("Результат не сохранён: хранилище недоступно или заполнено.");
      return;
    } finally {
      savingAttempt.current = false;
      setSaving(false);
    }
    if (mounted.current && prefs.scenarioMemoryEnabled && rememberScenario) {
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
  async function disputeHabit(habit: string, disputed: boolean) {
    const update = (old: string[]) => disputed ? [...new Set([...old, habit])] : old.filter((item) => item !== habit);
    if (savedAttempt && !prefs.privateMode) {
      try {
        await storage.disputeHabit(initialAttempt?.id ?? id, habit, disputed);
        onSaved();
      } catch {
        notify("Не удалось сохранить отметку к наблюдению.");
        return;
      }
    }
    setDisputedHabits(update);
  }

  /* ---------------- ход пользователя ---------------- */
  async function reply(value: string, choice?: Choice) {
    const trimmed = value.trim();
    if (!trimmed || request.current || busy || finished || conversationEnd || pauseLeft > 0) return;
    if (listeningRef.current) {
      voiceEpoch.current++;
      void stopRecognition();
      void stopSpeaking();
    }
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
    setError("");
    if (mode === "offline") {
      if (acceptedOfflineTurn.current === messages) return;
      acceptedOfflineTurn.current = messages;
      setText("");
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
          id: crypto.randomUUID(),
          role: "user",
          content: trimmed,
          nodeId: engine.nodeId,
          state: result.sim,
          skill: result.skill,
        },
        {
          id: crypto.randomUUID(),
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
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
      nodeId: engine.nodeId,
      state: currentState,
    };
    const next: Message[] = [...messages, userMessage];
    setText(trimmed);
    const pending = beginRequest();
    if (!pending) return;
    const startedAt = performance.now();
    // 5.0 §5: в многоперсонажной сцене очерёдность определяет код.
    const speaker = participants.length
      ? nextSpeaker(participants, trimmed, [...messages].reverse().find((m) => m.speaker)?.speaker)
      : undefined;
    const position = { historyId: carry?.historyId ?? id, branchId, scene: carry?.scene ?? 1 };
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
        prepareDialogueTurn({
          mode: "dialogue",
          consent: true,
          model: prefs.model || undefined,
          difficulty,
          style: prefs.coachStyle,
          situation: sceneSituation(reverse ? reversed.situation : scenario.context, carry),
          goal: reverse ? reversed.goal : scenario.goal,
          sessionId: id,
          context: {
            persona,
            role: speaker?.role || (reverse ? reversed.role : scenario.role),
            counterpartGoal: speaker?.goal ?? (reverse
              ? reversed.counterpartGoal
              : characterFor(scenario, persona).currentGoal),
            hiddenInterests: reverse || speaker ? [] : scenario.hiddenInterests,
            chronicle: dialogueChronicle(meetings, visibleDialogueRecords(records, speaker?.name, position.historyId)),
            state: currentState,
            twistAllowed,
            turn,
            length,
            tuning,
            ...(speaker ? {
              participants: participants.map((participant) => participant.name === speaker.name ? participant : { ...participant, goal: "" }),
              speaker: speaker.name,
            } : {}),
            ...(initiative !== "normal" ? { initiative } : {}),
            ...(length === "open"
              ? {}
              : { maxTurns: conversationLengthInfo[length].userTurns }),
            medical,
            ...(scenario.setup
              ? {
                  setup: Object.fromEntries(
                    Object.entries(scenario.setup).filter(([key]) => !["p1", "p2", "p3", "guidedTransfer"].includes(key)).slice(0, 14),
                  ),
                }
              : {}),
          },
        }, messages, userMessage, records, turnOffset, position),
        pending.signal,
      );
      recordDiagnostic(result.fallback ? "ai-fallback" : "ai-ok", undefined, performance.now() - startedAt);
      if (!mounted.current || !isCurrent(pending)) return;
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
      if (pending.signal.aborted) return;
      const data = result.data as DialogueOutput | undefined;
      const sim = data?.stateDelta
        ? applyDelta(currentState, data.stateDelta)
        : currentState;
      if (trainingMode === "adaptive")
        setDifficulty(adaptiveDifficulty(sim, turn, difficulty));
      const twist = data?.twist ? `Поворот: ${data.twist.reason}` : undefined;
      if (twist) setTwistCount((n) => n + 1);
      const assistantMessage: Message = {
        id: crypto.randomUUID(), role: "assistant", content: result.text, state: sim,
        speaker: speaker?.name,
        ...(possibleFactConfusion(result.text, trimmed, records.filter((record) => !record.revoked)) ? { factWarning: true } : {}),
      };
      const { facts: newFacts, records: nextRecords } = rememberDialogueTurn(
        records, turn + turnOffset, userMessage, assistantMessage, data?.newFacts ?? [],
        position,
      );
      setRecords(nextRecords);
      const nextMemory = normalizeMemory(
        [...memory, ...newFacts],
        60,
      );
      const nextTwistCount = twistCount + (twist ? 1 : 0);
      setMemory(nextMemory);
      if (data?.end || data?.safety) {
        setConversationEnd(data.safety ? "safety" : "complete");
        activeConversation.current = false;
        if (data.safety) setSafety(true);
      }
      setMessages([
        ...next.slice(0, -1),
        { ...userMessage, state: sim },
        {
          ...assistantMessage,
          ...(speaker ? { speaker: speaker.name } : {}),
          memorySnapshot: {
            facts: nextMemory,
            twistCount: nextTwistCount,
            records: nextRecords,
          },
          ...(twist ? { twist } : {}),
        },
      ]);
      setText("");
      if (result.fallback)
        notify(
          "Ответ модели не прошёл проверку структуры: показан текст без обновления модели собеседника.",
        );
      if (breathe && !data?.end) setPauseLeft(4);
      if (!data?.safety) void voiceReply(result.text, !!data?.end);
    } catch (err) {
      recordDiagnostic("ai-error", errorCode(err), performance.now() - startedAt);
      if (mounted.current && isCurrent(pending)) {
        setError(
          err instanceof Error ? err.message : "Не удалось получить ответ.",
        );
      }
    } finally {
      finishRequest(pending);
    }
  }

  /* ---------------- вернуться к моменту ---------------- */
  function setCurrentMemory(values: string[], synced: MemoryRecord[], history = messages, twistsUsed = twistCount) {
    setMemory(values);
    setRecords(synced);
    const index = history.map((message) => message.role).lastIndexOf("assistant");
    setMessages(history.map((message, i) => i === index
      ? { ...message, memorySnapshot: { facts: values, twistCount: twistsUsed, records: synced } }
      : message));
  }
  function editMemory(values: string[]) {
    if (request.current) return;
    const normalized = normalizeMemory(values);
    setCurrentMemory(normalized, reviseMemory(records, memory, normalized, userTurns + turnOffset));
  }
  function openMessage(index: number) {
    if (index < visibleFrom) setExpandedFrom(index);
    setMessageToOpen(index);
  }
  function openEvidence(quote: string, author: Message["role"] = "user") {
    const index = evidenceIndex(messages, quote, author);
    if (index >= 0) openMessage(index);
  }
  useEffect(() => {
    if (messageToOpen === undefined) return;
    const message = document.getElementById(`msg-${messageToOpen}`);
    message?.focus({ preventScroll: true });
    message?.scrollIntoView({ block: "center" });
    setMessageToOpen(undefined);
  }, [messageToOpen, visibleFrom]);

  function continueOffline() {
    if (request.current || conversationEnd) return;
    voiceEpoch.current++;
    void stopSpeaking();
    void stopRecognition();
    const history = begun ? messages : opening(engine.sim, false);
    if (!begun) setMessages(history);
    setMode("offline");
    setConsent(false);
    setReverse(false);
    setEngine(rebuildEngine(scenario, history, { difficulty, persona }));
    setError("");
  }

  function repeat(index: number) {
    if (request.current || savingAttempt.current) return;
    const selected = messages[index];
    if (selected.role !== "user") return;
    if (initialAttempt) {
      notify("Для повтора из истории начните новую репетицию этого сценария.");
      return;
    }
    voiceEpoch.current++;
    void stopSpeaking();
    void stopRecognition();
    const snapshot = branchSnapshot(index);
    // 3.0 §14: до десяти сравнимых веток одного разговора.
    setTimelines((t) => [...t, snapshot].slice(-10));
    const kept = messages.slice(0, index);
    setBranchId(crypto.randomUUID());
    setExpandedFrom(undefined);
    const restored = restoreMemory(kept, baseFacts);
    const restoredRecords = kept.some((message) => message.memorySnapshot) ? restored.records : carry?.records ?? restored.records;
    const nextRecords = applyMemoryRevocations(restoredRecords, records);
    const revoked = new Set(nextRecords.filter((record) => record.revoked).map((record) => record.content));
    setCurrentMemory(restored.facts.filter((fact) => !revoked.has(fact)), nextRecords, kept, restored.twistCount);
    setTwistCount(restored.twistCount);
    setSafety(false);
    setEngine(rebuildEngine(scenario, kept, { difficulty, persona }));
    setText(selected.content);
    setFinished(false);
    activeConversation.current = true;
    setCoach(null);
    setEvaluation(null);
    setPerspective(null);
    setConversationEnd(undefined);
    setFailedAttempt(undefined);
    setSaveStatus("");
    setError("");
    notify(
      "Эпизод открыт заново. Попробуйте другую формулировку — прошлый вариант сохранён для сравнения.",
    );
  }
  function branchSnapshot(fromIndex: number): Timeline {
    const number = Math.max(0, ...timelines.map((item) => Number(item.label.match(/\d+$/u)?.[0] ?? 0))) + 1;
    return {
      id: branchId, label: `Вариант ${number}`, fromIndex, messages,
      outcome: lastOutcome(messages), finalState: currentState, date: new Date().toISOString(),
      input: draftInput || undefined, end: conversationEnd ?? (finished ? "complete" : undefined),
    };
  }
  function openBranch(target: Timeline) {
    if (request.current || savingAttempt.current || initialAttempt) return;
    pauseVoice();
    const restored = restoreMemory(target.messages, baseFacts);
    const ending = target.end ?? (target.outcome ? "complete" : undefined);
    setTimelines((list) => [...list.filter((item) => item.id !== target.id), { ...branchSnapshot(target.fromIndex), label: target.label }]);
    setBranchId(target.id);
    setExpandedFrom(undefined);
    setCurrentMemory(restored.facts, target.messages.some((message) => message.memorySnapshot) ? restored.records : carry?.records ?? restored.records, target.messages, restored.twistCount);
    setTwistCount(restored.twistCount);
    setEngine(rebuildEngine(scenario, target.messages, { difficulty, persona }));
    setText(target.input ?? "");
    setFinished(false);
    setConversationEnd(ending);
    setSafety(ending === "safety");
    activeConversation.current = !ending;
    setFailedAttempt(undefined);
    setSaveStatus("");
    setCoach(null);
    setEvaluation(null);
    setPerspective(null);
    setSuggestions(null);
    setError("");
  }

  /* ---------------- тренер и оценщик ---------------- */
  /* ---------------- ИИ-подсказки в моменте ---------------- */
  // Работает и в автономном режиме: ИИ предлагает формулировки, а реагирует
  // на выбранную фразу движок сценария. Отдельное согласие на передачу текста.
  async function askSuggestions() {
    if (request.current || conversationEnd) return;
    if (!(mode === "ai" ? consent : suggestConsent)) {
      setError(
        "Подтвердите передачу текста этой репетиции в облако для подсказок.",
      );
      return;
    }
    const pending = beginRequest();
    if (!pending) return;
    setError("");
    setSuggestions(null);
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
            cloudVisibleHistory(messages, records),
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
        pending.signal,
      );
      if (!mounted.current || pending.signal.aborted) return;
      const data = result.data as SuggestOutput | undefined;
      if (data?.options?.length) setSuggestions(data.options);
      else
        setError("ИИ не вернул варианты в нужном формате. Попробуйте ещё раз.");
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
    } catch (err) {
      if (mounted.current)
        setError(err instanceof Error ? err.message : "Подсказки недоступны.");
    } finally {
      finishRequest(pending);
    }
  }

  async function askAI(kind: "coach" | "evaluate" | "perspective") {
    if (request.current) return;
    const pending = beginRequest();
    if (!pending) return;
    setError("");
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
            cloudVisibleHistory(messages, records),
            kind === "coach"
              ? "Разбери эту репетицию и предложи улучшения с примерами."
              : kind === "perspective"
                ? "Предложи проверяемые гипотезы о позиции виртуального собеседника, с цитатами и уточняющими вопросами."
                : "Сделай подробный разбор этой репетиции по заданному формату.",
          ),
          sessionId: id,
          context: { role: scenario.role, medical },
        },
        pending.signal,
      );
      if (!mounted.current || pending.signal.aborted) return;
      if (kind === "coach")
        setCoach((result.data as CoachOutput | undefined) ?? result.text);
      else if (kind === "perspective" && result.data)
        setPerspective(groundPerspective(result.data as PerspectiveOutput, cloudVisibleHistory(messages, records)));
      else if (kind === "evaluate" && result.data)
        setEvaluation(groundEvaluation(result.data as EvaluateOutput, cloudVisibleHistory(messages, records)));
      else
        setError(
          "Оценщик вернул ответ без нужной структуры. Попробуйте ещё раз.",
        );
      setCost((n) => n + (result.chargedCost ?? result.estimatedCost ?? 0));
    } catch (err) {
      if (mounted.current)
        setError(err instanceof Error ? err.message : "Тренер недоступен.");
    } finally {
      finishRequest(pending);
    }
  }

  const report = useMemo(
    () => (finished ? analyzeConversation(messages, scenario) : null),
    [finished, messages, scenario],
  );
  const metrics = finished ? analyze(messages, scenario.goal) : [];
  const speech = finished && mode === "ai" ? speechVariety(messages.filter((message) => message.role === "assistant").map((message) => message.content)) : undefined;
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
          canEdit={!conversationEnd}
          onStop={() => {
            setSafety(false);
            void finish();
          }}
          onClose={() => {
            setSafety(false);
            activeConversation.current = !finished && !conversationEnd;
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
          {!begun && !finished && !conversationEnd && !initialAttempt && (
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
                      setMessages(opening(engine.sim, false));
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
                      setMessages(opening(engine.sim, on));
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
          {mode === "ai" && !finished && !conversationEnd && (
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
                  disabled={busy}
                  onClick={continueOffline}
                >
                  {begun ? "Продолжить в автономном режиме" : "Перейти в автономный режим"}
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
                            <button className="text-button" onClick={() => openMessage(i)}>
                              {m.content.slice(0, 80)}
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                  {records.some((r) => !r.revoked && ["refusal", "promise", "agreement", "boundary", "event"].includes(r.kind) && r.turn > 0) && (
                    <details>
                      <summary>Важные события разговора</summary>
                      <ul className="plan-list">
                        {records
                          .filter((r) => !r.revoked && ["refusal", "promise", "agreement", "boundary", "event"].includes(r.kind) && r.turn > 0)
                          .slice(-10)
                          .map((r) => (
                            <li key={r.id}>
                              <button
                                className="text-button"
                                onClick={() => {
                                  let seen = 0;
                                  // Записи прошлых встреч (r.turn ≤ turnOffset) в этом разговоре не найдутся — прокрутки нет.
                                  const i = messages.findIndex((m) => m.role === "user" && ++seen === r.turn - turnOffset);
                                  if (i >= 0) openMessage(i);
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
              {visibleFrom > 0 && (
                <button type="button" className="button subtle" onClick={() => setExpandedFrom(Math.max(0, visibleFrom - 80))}>
                  Показать ещё {Math.min(visibleFrom, 80)} ранних реплик
                </button>
              )}
              {messages.slice(visibleFrom).map((message, offset) => {
                const index = visibleFrom + offset;
                return (
                <div
                  id={`msg-${index}`}
                  tabIndex={-1}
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
                          disabled={busy || saving}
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
                );
              })}
              {busy && (
                <div role="status" className="typing">
                  Собеседник думает<span>•••</span>{" "}
                  <button className="text-button" onClick={() => request.current?.abort()}>
                    Отменить запрос
                  </button>
                </div>
              )}
              {conversationEnd && !finished && (
                <div className="opening-note">
                  Разговор завершён. Можно открыть разбор или повторить эпизод.
                </div>
              )}
              <div ref={bottom} />
            </div>
            {!finished && !conversationEnd && (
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
                      onClick={() => {
                        setVoicePaused(false);
                        void voiceReply(messages.at(-1)!.content, false, true);
                      }}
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
                {!voicePaused && support.recognition && (prefs.handsFree || listening) && (
                  <button type="button" className="text-button" onClick={pauseVoice}>Пауза голосового диалога</button>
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
                  className="message-form rehearsal-reply-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void reply(text);
                  }}
                >
                  <textarea
                    aria-label="Своя реплика"
                    value={text}
                    readOnly={busy}
                    maxLength={1800}
                    rows={5}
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
                      onClick={() => { setVoicePaused(false); void listen(); }}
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
                    ? " · распознанный текст можно проверить перед отправкой"
                    : ""}
                </small>
              </div>
            )}
          </section>
          {draftFailed && !finished && <p className="micro-copy" role="status">Последние изменения черновика не сохранились. Можно продолжить разговор на этом экране.</p>}
          {!finished && timelines.length > 0 && (
            <details className="surface">
              <summary>Альтернативные ветки</summary>
              {timelines.map((item) => <button key={item.id} type="button" className="text-button" disabled={busy} onClick={() => openBranch(item)}>Открыть {item.label.toLowerCase()}</button>)}
            </details>
          )}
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
                  onClick={continueOffline}
                >
                  Продолжить автономно
                </button>
              )}
            </div>
          )}
          {!finished && (begun || conversationEnd) && (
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
                  <p aria-live="polite">{saveStatus}</p>
                </div>
              </div>
              {failedAttempt && (
                <>
                  <button className="button subtle" disabled={saving} onClick={() => void persistAttempt(failedAttempt)}>
                    <RefreshCw size={16} />
                    Повторить сохранение
                  </button>
                  {draftFailed && <p className="micro-copy">Последнюю версию черновика тоже не удалось сохранить. Не закрывайте экран, пока повторное сохранение не завершится.</p>}
                </>
              )}
              <p className="muted">
                Разбор опирается на текст и на реакции виртуального собеседника.
                Он не измеряет вашу личность, интонацию или эмоции и не
                предсказывает поведение реального человека.
              </p>
              {scenario.setup?.guidedPractice === "1" && (
                <PreparationReview
                  scenario={scenario}
                  messages={messages}
                  branch={timelines.at(-1)}
                  privateMode={prefs.privateMode}
                  canRepeat={!initialAttempt && !saving}
                  onRepeat={repeat}
                  onQuote={openMessage}
                  onTransfer={saving ? undefined : onTransfer}
                />
              )}
              <ReportView report={report} onSavePhrase={savePhrase} onQuote={openEvidence} />
              {mode === "ai" && userTurns > 0 && (
                <section className="surface" aria-label="Хроника встреч">
                  <h3>Хроника встреч <HelpTip id="meeting-chronicle" /></h3>
                  {[...meetings, meeting].map((item) => (
                    <details key={item.scene}>
                      <summary>Встреча {item.scene} · {new Date(item.date).toLocaleDateString("ru-RU")}{item.place ? ` · ${item.place}` : ""}</summary>
                      {records.filter((record) => record.turn >= item.firstTurn && record.turn <= item.lastTurn &&
                        ["event", "agreement", "boundary", "refusal", "promise"].includes(record.kind)).map((record) => (
                        <div key={record.id}>
                          <p>{formatMemory(record)}</p>
                          {record.source && (
                            <details>
                              <summary>Исходная реплика · ход {record.turn}</summary>
                              <blockquote>{messages.find((message) => message.id === record.source?.messageId)?.content ?? record.source.quote}</blockquote>
                              {record.source.corroboration && <blockquote>{record.source.corroboration.quote}</blockquote>}
                            </details>
                          )}
                        </div>
                      ))}
                    </details>
                  ))}
                </section>
              )}
              {messages.some((message) => message.factWarning) && (
                <section className="surface">
                  <h3>Возможно, собеседник перепутал, чьи это слова</h3>
                  {messages.filter((message) => message.factWarning).map((message) => (
                    <blockquote key={message.id}>{message.content}</blockquote>
                  ))}
                </section>
              )}
              {!!speech?.repeatedPlans.length && (
                <p className="micro-copy">Один план повторился три ответа подряд. Последние реплики в таких цепочках: {speech.repeatedPlans.join(", ")}.</p>
              )}
              <WhyView
                messages={messages}
                onRepeat={initialAttempt || saving ? undefined : repeat}
              />
              <MirrorView
                habits={mirror}
                onRepeat={initialAttempt || saving ? undefined : repeat}
                disputed={disputedHabits}
                onDispute={saving || failedAttempt ? undefined : (habit, disputed) => void disputeHabit(habit, disputed)}
                onQuote={openMessage}
              />
              {mirror.length > 0 && (
                <ReviewReflection
                  key={mirror.map((h) => h.id).join()}
                  title={scenario.title}
                  allowSave={
                    !prefs.privateMode && (!sensitive || sensitiveSaveConsent)
                  }
                  notify={notify}
                  onSource={openMessage}
                  claims={mirror.map((h) => ({
                    label: "Наблюдение «Честного зеркала»",
                    text: `${h.title}: ${h.observation}`,
                    source: h.examples[0],
                  }))}
                />
              )}
              <V3Debrief
                scenario={scenario}
                messages={messages}
                onRetrain={initialAttempt || saving ? undefined : onRetrain}
              />
              <OutcomesPanel
                branches={timelines}
                onOpen={initialAttempt || saving || busy ? undefined : openBranch}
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
                    <EvaluationView data={evaluation} onQuote={openEvidence} />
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
                    <PerspectiveView data={perspective} onQuote={openEvidence} />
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
                  <button className="button subtle" disabled={saving} onClick={() => onNextScene({
                    records,
                    scene: (carry?.scene ?? 1) + 1,
                    days: nextDays,
                    turnOffset: turnOffset + userTurns,
                    state: stateAfterBreak(currentState, initialState(persona, difficulty), nextDays),
                    settings,
                    historyId: carry?.historyId ?? id,
                    meetings: [...meetings, meeting],
                  })}>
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
            status={memoryMetadata.statuses}
            sources={memoryMetadata.sources}
            owners={memoryMetadata.owners}
            onSource={openMessage}
            onOwner={mode === "ai" && !finished && !busy ? (index, owner) =>
              setCurrentMemory(memory, records.map((record) => !record.revoked && record.content === memory[index] ? { ...record, owner } : record))
              : undefined}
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
              Учтённая стоимость: ≈ ${cost.toFixed(5)}. <HelpTip id="key-budget" /> Если провайдер не вернул
              стоимость, сумма может быть неполной.
            </p>
          )}
          {mode === "ai" && consent && !prefs.privateMode && keyUsage && (
            <div className="micro-copy">
              <p>OpenRouter за сегодня (UTC): ${keyUsage.todayUsd.toFixed(4)}.</p>
              {keyUsage.remainingUsd !== null && (
                <p>Остаток лимита ключа: ${keyUsage.remainingUsd.toFixed(4)}.{keyUsage.resetsDaily ? " Сброс в 00:00 UTC." : ""}</p>
              )}
              {keyUsage.remainingUsd !== null && keyUsage.remainingUsd <= Math.max(0.02, (keyUsage.limitUsd ?? 0) * 0.1) && (
                <div>
                  <p role="status">Лимит ключа почти исчерпан.</p>
                  {!error && !finished && !conversationEnd && <button className="text-button" disabled={busy} onClick={continueOffline}>Продолжить автономно</button>}
                </div>
              )}
            </div>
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
