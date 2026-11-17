import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  AudioLines,
  BookOpen,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  Coffee,
  GraduationCap,
  Baby,
  Wallet,
  Clock3,
  Download,
  Hand,
  Handshake,
  HeartHandshake,
  Layers,
  Stethoscope,
  Timer,
  TrendingUp,
  History,
  House,
  CircleHelp,
  Leaf,
  MessageCircle,
  Mic,
  Moon,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Users,
  WandSparkles,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { categories, scenarioSchema } from "../shared/types";
import type { Branch, Difficulty, Message, Scenario } from "../shared/types";
import { makeCustomScenario } from "./domain/engine";
import { personas } from "../shared/simulation";
import { defaults, readPreferences } from "./lib/preferences";
import type { Draft } from "./lib/draft";
import type { DraftSummary } from "./lib/storage";
import type { Preferences } from "./lib/preferences";
import { download, duration, readableDate, storage } from "./lib/storage";
import type { Attempt, Favorite } from "./lib/storage";
import { secrets } from "./lib/ai";
import { isAndroid } from "./lib/native";
import { dictionaries } from "./i18n";
import { useDialog } from "./lib/useDialog";
import { AudioPanel } from "./components/AudioPanel";
import type { DoctorExtras } from "./components/Rehearsal";
import { difficultyLabels } from "./domain/labels";
import { outcomeLabels } from "./domain/analysis";
import type { StartOptions } from "./pages/Modes";
import { QuickPreparation } from "./components/QuickPreparation";
import { buildGuidedScenario } from "./domain/guided-practice";
import { Onboarding, shouldShowOnboarding } from "./components/Onboarding";
import { versionLabel } from "./lib/app-version";
import { openGuide } from "./components/HelpTip";

const loadRehearsal = () => import("./components/Rehearsal");
type RehearsalScreen = Awaited<ReturnType<typeof loadRehearsal>>["Rehearsal"];
const PrepareConversation = lazy(() => import("./components/PrepareConversation").then((module) => ({ default: module.PrepareConversation })));
const Modes = lazy(() => import("./pages/Modes").then((module) => ({ default: module.Modes })));
const Progress = lazy(() => import("./pages/Progress").then((module) => ({ default: module.Progress })));
const Drills = lazy(() => import("./pages/Drills").then((module) => ({ default: module.Drills })));
const Builder = lazy(() => import("./pages/Builder").then((module) => ({ default: module.Builder })));
const Settings = lazy(() => import("./pages/Settings").then((module) => ({ default: module.Settings })));
const CreateConversation = lazy(() => import("./pages/CreateConversation").then((module) => ({ default: module.CreateConversation })));
const Help = lazy(() => import("./pages/Help").then((module) => ({ default: module.Help })));
const JobInterview = lazy(() => import("./pages/JobInterview").then((module) => ({ default: module.JobInterview })));

type Page =
  | "home"
  | "catalog"
  | "builder"
  | "history"
  | "favorites"
  | "settings"
  | "recordings"
  | "modes"
  | "progress"
  | "drills"
  | "create"
  | "jobs"
  | "help"
  | "practice";
type PracticeOptions = StartOptions & { resume?: Message[]; draft?: Draft; initialInput?: string };
const navigation: { id: Page; label: string; icon: LucideIcon }[] = [
  { id: "home", label: dictionaries.ru.home, icon: House },
  { id: "catalog", label: dictionaries.ru.catalog, icon: BookOpen },
  { id: "modes", label: "Режимы", icon: Layers },
  { id: "drills", label: "Короткие тренировки", icon: Timer },
  { id: "builder", label: dictionaries.ru.builder, icon: WandSparkles },
  { id: "history", label: dictionaries.ru.history, icon: History },
  { id: "progress", label: "Прогресс", icon: TrendingUp },
  { id: "favorites", label: dictionaries.ru.favorites, icon: Star },
  { id: "help", label: "Справка", icon: CircleHelp },
];
const categoryIcons = [
  HeartHandshake,
  Hand,
  Stethoscope,
  BriefcaseBusiness,
  Users,
  Handshake,
  ShoppingBag,
  Coffee,
  GraduationCap,
  Baby,
  Wallet,
];
export const plural = (
  n: number,
  [one, few, many]: [string, string, string],
) =>
  n % 10 === 1 && n % 100 !== 11
    ? one
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)
      ? few
      : many;
const pageFromHash = (): Page => {
  const hash = location.hash.slice(1);
  return [
    "home",
    "catalog",
    "builder",
    "history",
    "favorites",
    "settings",
    "recordings",
    "modes",
    "progress",
    "drills",
    "create",
    "jobs",
    "help",
    "practice",
  ].includes(hash)
    ? (hash as Page)
    : "home";
};
function ScenarioCard({
  scenario,
  onStart,
  index = 0,
}: {
  scenario: Scenario;
  onStart: (s: Scenario) => void;
  index?: number;
}) {
  const Icon = categoryIcons[categories.indexOf(scenario.category)] ?? Users;
  return (
    <button
      className={`scenario-card tone-${index % 4}`}
      onClick={() => onStart(scenario)}
    >
      <div className="card-top">
        <span className="scenario-icon">
          <Icon size={21} />
        </span>
        <span className="tag">{scenario.tag}</span>
        <span className="card-arrow">
          <ArrowRight size={19} />
        </span>
      </div>
      <span className="card-category">{scenario.category}</span>
      <h3>{scenario.title}</h3>
      <p>{scenario.goal}</p>
      <div className="card-bottom">
        <span>
          <Clock3 size={14} />
          {scenario.duration}
        </span>
        <span>{scenario.custom ? "Мой сценарий" : "Без интернета"}</span>
      </div>
    </button>
  );
}
function ConversationArt() {
  return (
    <div className="conversation-art" aria-hidden="true">
      <div className="orbit orbit-one" />
      <div className="orbit orbit-two" />
      <span className="art-star star-one">✳</span>
      <span className="art-star star-two">✧</span>
      <div className="art-bubble bubble-question">
        А если я скажу «нет»?
        <i />
      </div>
      <div className="art-bubble bubble-answer">
        Это нормально.
        <br />
        Давай попробуем.<span>✓✓</span>
        <i />
      </div>
      <div className="art-caption">
        <span />В вашем темпе
      </div>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>(pageFromHash);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  useEffect(() => {
    let active = true;
    void import("./domain/catalog").then((catalog) => {
      if (active) setScenarios(catalog.scenarios);
    }).catch(() => { if (active) setCatalogError(true); });
    return () => { active = false; };
  }, []);
  const [prefs, setPrefs] = useState<Preferences>(readPreferences);
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [draftListError, setDraftListError] = useState(false);
  const draft = drafts[0];
  const [onboarding, setOnboarding] = useState(shouldShowOnboarding);
  const [selected, setSelected] = useState<Scenario | null>(null);
  const [PracticeScreen, setPracticeScreen] = useState<RehearsalScreen>();
  const practiceLaunch = useRef(0);
  const [initialAttempt, setInitialAttempt] = useState<Attempt>();
  const [practiceMode, setPracticeMode] = useState<"offline" | "ai">("offline");
  const [practiceKey, setPracticeKey] = useState(0);
  const [practiceOptions, setPracticeOptions] = useState<
    PracticeOptions
  >({});
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [custom, setCustom] = useState<Scenario[]>([]);
  const [toast, setToast] = useState("");
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    const blocked = () =>
      setLoadError(
        "Обновление локального хранилища ожидает закрытия другой вкладки приложения. Закройте старую вкладку и повторите запуск.",
      );
    window.addEventListener("rehearsal-storage-blocked", blocked);
    return () =>
      window.removeEventListener("rehearsal-storage-blocked", blocked);
  }, []);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("Все ситуации");
  const [personaFilter, setPersonaFilter] = useState("");
  const [showCustom, setShowCustom] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [updateReady, setUpdateReady] =
    useState<ServiceWorkerRegistration | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [quick, setQuick] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const main = useRef<HTMLElement>(null);
  const notify = (message: string) => setToast(message);
  const refresh = async () => {
    try {
      const [a, f, c] = await Promise.all([
        storage.attempts(),
        storage.favorites(),
        storage.scenarios(),
      ]);
      setAttempts(a);
      setFavorites(f);
      setCustom(c.map((s) => scenarioSchema.parse(s)));
      setLoadError("");
    } catch {
      setLoadError(
        "Локальное хранилище недоступно или содержит повреждённые данные. История может не сохраниться. Сценарии доступны.",
      );
    }
  };
  useEffect(() => {
    // 4.0 §7: срок хранения — только если пользователь сам его выбрал.
    if (prefs.retentionDays)
      void storage.applyRetention(prefs.retentionDays).then((n) => {
        if (n) {
          notify(`Удалено по сроку хранения: ${n}`);
          void refresh();
        }
      });
    void refresh();
    const change = () => {
      setPage(pageFromHash());
      window.scrollTo(0, 0);
    };
    const net = () => setOnline(navigator.onLine);
    const prompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("hashchange", change);
    window.addEventListener("online", net);
    window.addEventListener("offline", net);
    window.addEventListener("beforeinstallprompt", prompt);
    if (import.meta.env.PROD && !isAndroid && "serviceWorker" in navigator) {
      void navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          if (reg.waiting) setUpdateReady(reg);
          reg.addEventListener("updatefound", () => {
            reg.installing?.addEventListener("statechange", () => {
              if (reg.waiting && navigator.serviceWorker.controller)
                setUpdateReady(reg);
            });
          });
        })
        .catch(() =>
          notify(
            "Не удалось подготовить работу без сети. Повторите открытие приложения онлайн.",
          ),
        );
    }
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("online", net);
      window.removeEventListener("offline", net);
      window.removeEventListener("beforeinstallprompt", prompt);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    try {
      localStorage.setItem("rehearsal-settings", JSON.stringify(prefs));
    } catch {
      setLoadError(
        "Настройки не удалось сохранить. Проверьте свободное место или ограничения браузера.",
      );
    }
  }, [prefs]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (["history", "favorites", "catalog"].includes(page)) void refresh();
  }, [page]);
  function navigate(value: Page) {
    setPage(value);
    location.hash = value;
    window.scrollTo(0, 0);
    if (["favorites", "history", "catalog"].includes(value)) void refresh();
  }
  async function refreshDrafts() {
    try {
      setDrafts(await storage.drafts());
      setDraftListError(false);
    } catch {
      setDraftListError(true);
    }
  }
  useEffect(() => {
    if (page === "home") void refreshDrafts();
  }, [page]);
  function start(
    scenario: Scenario,
    attempt?: Attempt,
    mode?: "offline" | "ai",
    options: PracticeOptions = {},
    screen = PracticeScreen,
  ) {
    const launch = ++practiceLaunch.current;
    const origin = location.hash;
    const open = () => {
      setPracticeMode(options.mode ?? mode ?? (prefs.preferAI ? "ai" : "offline"));
      setPracticeOptions(options);
      setSelected(scenario);
      setInitialAttempt(attempt);
      setPracticeKey((n) => n + 1);
      navigate("practice");
    };
    if (screen) {
      if (screen !== PracticeScreen) setPracticeScreen(() => screen);
      open();
      return;
    }
    void loadRehearsal().then(({ Rehearsal }) => {
      if (launch !== practiceLaunch.current || origin !== location.hash) return;
      setPracticeScreen(() => Rehearsal);
      open();
    }).catch(() => {
      if (launch === practiceLaunch.current) notify("Не удалось загрузить экран репетиции. Попробуйте ещё раз.");
    });
  }
  const update = (value: Partial<Preferences>) =>
    setPrefs((current) => ({ ...current, ...value }));
  const all = [...scenarios, ...custom];
  const norm = (v: string) => v.toLowerCase().replace(/ё/g, "е");
  const filtered = all.filter(
    (s) =>
      (category === "Все ситуации" || s.category === category) &&
      (!personaFilter || s.persona === personaFilter) &&
      norm(`${s.title} ${s.context} ${s.role} ${s.tag}`).includes(
        norm(search.trim()),
      ),
  );
  async function clear() {
    await storage.clear();
    setDrafts([]);
    setDraftListError(false);
    setPracticeOptions({});
    window.dispatchEvent(new Event("rehearsal-data-cleared"));
    await secrets.clear();
    localStorage.removeItem("rehearsal-settings");
    setPrefs({ ...defaults });
    setAttempts([]);
    setFavorites([]);
    setCustom([]);
    setSelected(null);
    setInitialAttempt(undefined);
    notify(
      "История, черновик, записи, фразы, сценарии, настройки и личный ключ удалены.",
    );
  }
  async function resumeDraft(id: string) {
    const launch = ++practiceLaunch.current;
    const origin = location.hash;
    try {
      const [stored, view] = await Promise.all([storage.draft(id), PracticeScreen ? undefined : loadRehearsal()]);
      if (launch !== practiceLaunch.current || origin !== location.hash) return;
      if (!stored) throw new Error("Черновик недоступен.");
      start(stored.scenario, undefined, stored.mode, {
        difficulty: stored.difficulty, resume: stored.messages, carry: stored.carry, draft: stored,
      }, view?.Rehearsal ?? PracticeScreen);
    } catch {
      if (launch === practiceLaunch.current) notify("Не удалось открыть черновик. Попробуйте ещё раз.");
    }
  }
  async function deleteDraft(id: string) {
    try {
      await storage.deleteDraft(id);
      await refreshDrafts();
    } catch {
      notify("Не удалось удалить черновик.");
    }
  }
  async function exportText() {
    await download(
      new Blob(
        [
          JSON.stringify(
            {
              version: 3,
              exportedAt: new Date().toISOString(),
              attempts,
              favorites,
              scenarios: custom,
              scenarioMemory: await storage.scenarioMemories(),
              notes: await storage.notes(),
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
      "rehearsal-text-export.json",
    );
    notify(
      "Экспортированы только тексты. Аудио экспортируется отдельно по вашему действию.",
    );
  }
  const currentLabel =
    page === "practice"
      ? "Репетиция"
      : page === "modes"
        ? "Режимы"
        : page === "drills"
          ? "Короткие тренировки"
          : page === "progress"
            ? "Прогресс"
            : page === "recordings"
              ? "Голосовые записи"
              : page === "settings"
                ? "Настройки"
                : page === "create"
                  ? "Создать свой разговор"
                  : page === "jobs"
                    ? "Работа и собеседования"
                : navigation.find((item) => item.id === page)?.label;
  return (
    <div className="app-shell">
      {onboarding && <Onboarding onClose={() => setOnboarding(false)} />}
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Перейти к содержимому
      </a>
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => navigate("home")}
          aria-label="Репетиция — главная"
        >
          <span className="brand-mark">
            <MessageCircle size={25} />
            <i />
          </span>
          <span>
            репетиция<span className="brand-dot">.</span>
            <small>слова найдутся</small>
          </span>
        </button>
        <div className="nav-caption">ВАШЕ ПРОСТРАНСТВО</div>
        <nav aria-label="Основная навигация">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-item ${page === id ? "active" : ""}`}
              onClick={() => navigate(id)}
              aria-current={page === id ? "page" : undefined}
            >
              <Icon size={20} />
              <span>{label}</span>
              {id === "favorites" && favorites.length > 0 && (
                <b>{favorites.length}</b>
              )}
            </button>
          ))}
        </nav>
        <button
          className={`nav-item audio-nav ${page === "recordings" ? "active" : ""}`}
          onClick={() => navigate("recordings")}
        >
          <Mic size={20} />
          <span>Голосовые записи</span>
        </button>
        <div className="sidebar-bottom">
          <div className="small-reminder">
            <Leaf size={23} />
            <p>
              Практика, а не
              <br />
              экзамен на смелость.
            </p>
          </div>
          <button
            className={`nav-item ${page === "settings" ? "active" : ""}`}
            onClick={() => navigate("settings")}
          >
            <Settings2 size={20} />
            <span>Настройки</span>
          </button>
          <div className="local-status">
            <span />
            <span>{online ? "На вашем устройстве" : "Вы без сети"}</span>
            <ShieldCheck size={14} />
          </div>
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <div className="breadcrumb">
            Моё пространство
            <ChevronRight size={13} />
            <span>{currentLabel}</span>
          </div>
          <button className="mobile-brand" onClick={() => navigate("home")}>
            <MessageCircle size={23} />
            репетиция.
          </button>
          <div className="top-actions">
            <span className="top-local">
              <span className={`status-dot ${online ? "" : "offline"}`} />
              {online ? "Можно начать с малого" : "Автономный режим"}
            </span>
            <button
              className="icon-button"
              aria-label="Переключить тему"
              onClick={() =>
                update({ theme: prefs.theme === "light" ? "dark" : "light" })
              }
            >
              {prefs.theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <button
              className="icon-button"
              aria-label="Открыть настройки"
              onClick={() => navigate("settings")}
            >
              <Settings2 size={19} />
            </button>
          </div>
        </header>
        <main id="main-content" ref={main} tabIndex={-1}>
          <Suspense fallback={<p role="status" className="surface">Загружаем экран…</p>}>
          {loadError && (
            <p role="alert" className="error">
              {loadError}
            </p>
          )}
          {updateReady && (
            <div className="update-banner">
              Есть новая версия. Завершите репетицию и обновите приложение.
              <button
                className="button subtle"
                onClick={() => {
                  updateReady.waiting?.postMessage("SKIP_WAITING");
                  navigator.serviceWorker.addEventListener(
                    "controllerchange",
                    () => location.reload(),
                    { once: true },
                  );
                }}
              >
                Обновить
              </button>
            </div>
          )}
          {page === "home" && (
            <>
              <div className="welcome-line">
                <span className="eyebrow">РАЗГОВОР НАЧИНАЕТСЯ С ВАС</span>
                <span>
                  Маленький шаг к уверенности <Leaf size={15} />
                </span>
              </div>
              <section className="hero">
                <div className="hero-copy">
                  <span className="hero-tag">
                    <span />
                    Сначала попробуйте здесь
                  </span>
                  <h1>
                    Неудобный разговор.
                    <br />
                    <em>Уверенный вы.</em>
                  </h1>
                  <p>
                    Сложные разговоры становятся проще,
                    <br className="desktop-break" /> когда вы уже знаете, что
                    сказать.
                  </p>
                  <button
                    className="button lime"
                    onClick={() => navigate("create")}
                  >
                    Создать свой разговор
                    <ArrowRight size={18} />
                  </button>
                  <button
                    className="button subtle"
                    disabled={!scenarios.length}
                    onClick={() => start(scenarios[0])}
                  >
                    Начать репетицию
                  </button>
                  <button className="button primary" onClick={() => setPreparing(true)}>
                    Подготовить разговор
                  </button>
                  <div className="hero-footnote">
                    <ShieldCheck size={14} />
                    Без оценок. В вашем темпе. Можно без интернета.
                  </div>
                </div>
                <ConversationArt />
              </section>
              {draftListError && <p role="alert">Не удалось загрузить черновики. <button className="text-button" onClick={() => void refreshDrafts()}>Повторить</button></p>}
              {draft && (
                <section className="surface draft-card" aria-label="Незавершённая репетиция">
                  <div>
                    <strong>Продолжить репетицию</strong>
                    <p>
                      «{draft.title}» · встреча {draft.scene} · {draft.mode === "ai" ? "ИИ" : "автономно"} · реплик: {draft.turns} · {readableDate(draft.date)}
                    </p>
                  </div>
                  <button
                    className="button primary"
                    onClick={() => void resumeDraft(draft.id)}
                  >
                    Продолжить
                  </button>
                  <button
                    className="button subtle"
                    onClick={() => void deleteDraft(draft.id)}
                  >
                    Удалить черновик
                  </button>
                </section>
              )}
              {drafts.length > 1 && (
                <details className="surface other-drafts">
                  <summary>Другие черновики ({drafts.length - 1})</summary>
                  <ul>
                    {drafts.slice(1).map((item) => (
                      <li key={item.id}>
                        <p><strong>{item.title}</strong> · встреча {item.scene} · {item.mode === "ai" ? "ИИ" : "автономно"} · {readableDate(item.date)}</p>
                        <div className="button-row">
                          <button className="button subtle" onClick={() => void resumeDraft(item.id)}>Продолжить «{item.title}»</button>
                          <button className="text-button danger" onClick={() => void deleteDraft(item.id)}>Удалить «{item.title}»</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <section className="home-studios" aria-label="Главные разделы">
                <article className="surface studio">
                  <h2>❤️ Знакомства и отношения</h2>
                  <div className="template-cards">
                    {["Познакомиться", "Пригласить на свидание", "Начать переписку", "Поговорить о чувствах", "Обсудить близость", "Решить конфликт", "Помириться"].map((label) => (
                      <button key={label} className="button subtle" onClick={() => navigate("create")}>
                        {label}
                      </button>
                    ))}
                  </div>
                </article>
                <article className="surface studio">
                  <h2>💼 Работа и собеседования</h2>
                  <div className="template-cards">
                    {["Собеседование без диплома", "HR-интервью", "Техническое интервью", "Доказать свои навыки", "Обсудить зарплату", "Получить практическое задание", "Обратная связь после отказа"].map((label) => (
                      <button key={label} className="button subtle" onClick={() => navigate("jobs")}>
                        {label}
                      </button>
                    ))}
                  </div>
                </article>
              </section>
              <section className="home-modes">
                <button
                  onClick={() => {
                    setCategory("Все ситуации");
                    navigate("catalog");
                  }}
                >
                  <span className="mode-icon sage">
                    <BookOpen size={21} />
                  </span>
                  <span>
                    <strong>Готовые сценарии</strong>
                    <small>Практика без интернета</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
                <button
                  disabled={!scenarios.length}
                  onClick={() => {
                    start(scenarios[0], undefined, "ai");
                  }}
                >
                  <span className="mode-icon lavender">
                    <Sparkles size={21} />
                  </span>
                  <span>
                    <strong>Живой собеседник</strong>
                    <small>Новые ответы от ИИ</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
                <button onClick={() => navigate("modes")}>
                  <span className="mode-icon sage">
                    <Layers size={21} />
                  </span>
                  <span>
                    <strong>Режимы подготовки</strong>
                    <small>Партнёр, врач, начальник, свой разговор</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
                <button onClick={() => navigate("drills")}>
                  <span className="mode-icon lavender">
                    <Timer size={21} />
                  </span>
                  <span>
                    <strong>Две минуты</strong>
                    <small>Одна реплика под давлением или смена ролей</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
                <button onClick={() => navigate("builder")}>
                  <span className="mode-icon peach">
                    <WandSparkles size={21} />
                  </span>
                  <span>
                    <strong>Свои слова</strong>
                    <small>Соберите точную фразу</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              </section>
              <section className="section">
                <div className="section-heading">
                  <div>
                    <span className="eyebrow">НАЙДИТЕ СВОЮ СИТУАЦИЮ</span>
                    <h2>О чём хочется поговорить?</h2>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => {
                      setCategory("Все ситуации");
                      navigate("catalog");
                    }}
                  >
                    Все сценарии: {all.length}
                    <ArrowRight size={16} />
                  </button>
                </div>
                <div className="category-pills">
                  {categories.map((name, index) => {
                    const Icon = categoryIcons[index];
                    return (
                      <button
                        key={name}
                        onClick={() => {
                          setCategory(name);
                          navigate("catalog");
                        }}
                      >
                        <Icon size={16} />
                        {name}
                      </button>
                    );
                  })}
                </div>
                <div className="scenario-grid home-grid">
                  {[
                    "refuse-favor",
                    "partner-attention",
                    "doctor-explain-diagnosis",
                    "salary",
                  ]
                    .map((sid) => all.find((s) => s.id === sid)!)
                    .filter(Boolean)
                    .map((scenario, index) => (
                      <ScenarioCard
                        key={scenario.id}
                        scenario={scenario}
                        index={index}
                        onStart={start}
                      />
                    ))}
                </div>
              </section>
              <section className="home-bottom">
                <div className="quick-card">
                  <div>
                    <span className="eyebrow">КОГДА РАЗГОВОР УЖЕ СКОРО</span>
                    <h2>
                      Несколько минут,
                      <br />
                      <em>чтобы собраться.</em>
                    </h2>
                    <p>Определите главное и найдите первую фразу.</p>
                    <button
                      className="text-button"
                      onClick={() => setQuick(true)}
                    >
                      Быстрая подготовка
                      <ArrowRight size={17} />
                    </button>
                  </div>
                  <div className="five-min">
                    2–10<span>минут для себя</span>
                  </div>
                </div>
                <div className="progress-card">
                  <div className="section-label">
                    <AudioLines size={17} />
                    Ваш путь
                  </div>
                  <strong>
                    {attempts.length.toString().padStart(2, "0")}
                    <span>завершённых репетиций</span>
                  </strong>
                  <p>
                    {attempts.length
                      ? "Каждая попытка — возможность заметить, что стало яснее."
                      : "Первая попытка — уже начало. Здесь появится история вашей практики."}
                  </p>
                  <button
                    className="text-button"
                    onClick={() => navigate("history")}
                  >
                    Моя история
                    <ArrowRight size={16} />
                  </button>
                </div>
              </section>
              <footer>
                <ShieldCheck size={14} /> Ваши слова принадлежат вам.
                <span>Репетиция — пространство для практики.</span>
              </footer>
            </>
          )}
          {page === "catalog" && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">
                    ОТ ПЕРВОЙ ФРАЗЫ ДО СПОКОЙНОГО ФИНАЛА
                  </span>
                  <h1>Выберите разговор</h1>
                  <p>{catalogError ? "Встроенный каталог не загрузился. Обновите приложение." : !scenarios.length ? "Загружаем встроенные сценарии…" : (
                    <>{all.length} {plural(all.length, ["ситуация", "ситуации", "ситуаций"])}, которые можно пройти в своём темпе.</>
                  )}</p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => setShowCustom(true)}
                >
                  <Plus size={17} />
                  Свой сценарий
                </button>
              </div>
              <div className="catalog-tools">
                <label className="search-box">
                  <Search size={19} />
                  <input
                    aria-label="Поиск сценариев"
                    placeholder="Какой разговор предстоит?"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <label className="sr-only" htmlFor="category">
                  Категория
                </label>
                <select
                  id="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {["Все ситуации", ...categories].map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
                <select
                  aria-label="Характер собеседника"
                  value={personaFilter}
                  onChange={(e) => setPersonaFilter(e.target.value)}
                >
                  <option value="">Любой характер</option>
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="scenario-grid">
                {filtered.map((scenario, index) => (
                  <div key={scenario.id}>
                    <ScenarioCard
                      scenario={scenario}
                      index={index}
                      onStart={start}
                    />
                    {scenario.custom && (
                      <button
                        className="text-button danger"
                        onClick={() => {
                          if (confirm("Удалить собственный сценарий?"))
                            void storage
                              .remove("scenarios", scenario.id)
                              .then(refreshDrafts)
                              .then(refresh)
                              .catch(() =>
                                notify("Не удалось удалить сценарий."),
                              );
                        }}
                      >
                        <Trash2 size={14} />
                        Удалить сценарий
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {!filtered.length && (
                <div className="empty">
                  <Search size={32} />
                  <h2>Такая ситуация пока не найдена</h2>
                  <p>Попробуйте другие слова или создайте свой сценарий.</p>
                </div>
              )}
              <div className="catalog-footer">
                <span>
                  <ShieldCheck size={15} />
                  Все встроенные сценарии работают без сети
                </span>
                <button
                  className="text-button"
                  onClick={() =>
                    download(
                      new Blob([JSON.stringify(all, null, 2)], {
                        type: "application/json",
                      }),
                      "rehearsal-scenarios.json",
                    )
                  }
                >
                  <Download size={15} />
                  Экспорт библиотеки JSON
                </button>
              </div>
            </>
          )}
          {page === "builder" && <Builder prefs={prefs} notify={notify} />}
          {page === "modes" && (
            <Modes
              prefs={prefs}
              notify={notify}
              onStart={(scenario, options) =>
                start(scenario, undefined, options.mode, options)
              }
            />
          )}
          {page === "drills" && <Drills notify={notify} prefs={prefs} />}
          {page === "create" && (
            <CreateConversation
              mine={custom.filter((s) => s.custom)}
              onStart={(scenario, level) =>
                start(scenario, undefined, "ai", { difficulty: level.difficulty, trainingMode: level.mode })
              }
              onChanged={() => void refresh()}
              notify={notify}
              onGuide={openGuide}
            />
          )}
          {page === "help" && <Help onOnboarding={() => setOnboarding(true)} />}
          {page === "jobs" && (
            <JobInterview
              onStart={(scenario, trainingMode) =>
                start(scenario, undefined, "ai", { difficulty: trainingMode === "expert" ? "extreme" : "medium", trainingMode })
              }
            />
          )}
          {page === "progress" && (
            <Progress
              attempts={attempts}
              onNavigate={(target) => navigate(target)}
              notify={notify}
              personalized={prefs.personalized}
              onPersonalized={(personalized) => update({ personalized })}
              onStart={(scenario, difficulty) =>
                start(scenario, undefined, undefined, { difficulty })
              }
              onResume={(attempt, index) =>
                start(attempt.scenario, undefined, "offline", {
                  difficulty: attempt.difficulty,
                  resume: attempt.messages.slice(0, index),
                })
              }
            />
          )}
          {page === "practice" && selected && PracticeScreen && (
            <PracticeScreen
              key={practiceKey}
              scenario={selected}
              prefs={prefs}
              onBack={() => navigate("catalog")}
              notify={notify}
              initialAttempt={initialAttempt}
              initialMode={practiceMode}
              initialBranch={practiceOptions.branch as Branch | undefined}
              initialDifficulty={
                practiceOptions.difficulty as Difficulty | undefined
              }
              resume={practiceOptions.resume}
              initialInput={practiceOptions.initialInput}
              initialTrainingMode={practiceOptions.trainingMode}
              extras={practiceOptions.extras as DoctorExtras | undefined}
              onSaved={() => void refresh()}
              carry={practiceOptions.carry}
              resumeDraft={practiceOptions.draft}
              onTransfer={
                selected.setup?.guidedPractice === "1" && scenarios.length
                  ? (usedCondition) => {
                    const target = scenarios.find((scenario) => scenario.id === (
                      selected.category === "Романтические отношения" ? "work-overload" : "partner-v3-cancelled-weekend"
                    ));
                    if (!target) return;
                    const guided = buildGuidedScenario(target, target.goal);
                    guided.setup = { ...guided.setup, guidedTransfer: usedCondition ? "yes" : "no" };
                    start(guided, undefined, "offline");
                  }
                  : undefined
              }
              onNextScene={(carry) => start(selected, undefined, "ai", { difficulty: practiceOptions.difficulty, trainingMode: practiceOptions.trainingMode, carry })}
              onRetrain={(resume) =>
                start(selected, undefined, "offline", {
                  difficulty: practiceOptions.difficulty,
                  resume,
                })
              }
            />
          )}
          {page === "practice" && !selected && (
            <div className="empty">
              <MessageCircle size={38} />
              <h1>Начнём с ситуации</h1>
              <button
                className="button primary"
                onClick={() => navigate("catalog")}
              >
                Выбрать сценарий
                <ArrowRight size={17} />
              </button>
            </div>
          )}
          {page === "history" && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">ЗАМЕЧАЙТЕ СВОИ ШАГИ</span>
                  <h1>История практики</h1>
                  <p>
                    Сохранённые репетиции и возможность попробовать ещё раз.
                  </p>
                </div>
                <button
                  className="button subtle"
                  onClick={() => navigate("favorites")}
                >
                  <Star size={17} />
                  Мои фразы{favorites.length ? ` · ${favorites.length}` : ""}
                </button>
                <button
                  className="button secondary"
                  disabled={!attempts.length && !favorites.length}
                  onClick={() =>
                    void exportText().catch(() =>
                      notify("Экспорт отменён или файл не сохранён."),
                    )
                  }
                >
                  <ArrowDownToLine size={17} />
                  Экспорт текстов
                </button>
              </div>
              {!attempts.length ? (
                <div className="empty surface">
                  <History size={38} />
                  <h2>Здесь начнётся ваша история</h2>
                  <p>
                    Завершите первую репетицию, и её текст и разбор появятся
                    здесь.
                  </p>
                  <button
                    className="button primary"
                    disabled={!scenarios.length}
                    onClick={() => start(scenarios[0])}
                  >
                    Попробовать спокойный отказ
                    <ArrowRight size={17} />
                  </button>
                </div>
              ) : (
                <div className="history-list">
                  {attempts.map((attempt) => (
                    <article className="history-item" key={attempt.id}>
                      <div className="mode-icon sage">
                        <MessageCircle size={22} />
                      </div>
                      <div>
                        <small>
                          {readableDate(attempt.date)} ·{" "}
                          {difficultyLabels[attempt.difficulty] ??
                            attempt.difficulty}{" "}
                          · {attempt.mode === "ai" ? "ИИ" : "Автономно"}
                          {attempt.outcome
                            ? ` · ${outcomeLabels[attempt.outcome]}`
                            : ""}
                        </small>
                        <h3>{attempt.scenario.title}</h3>
                        <p>
                          {
                            attempt.messages.filter((m) => m.role === "user")
                              .length
                          }{" "}
                          ваших реплик · {duration(attempt.seconds)}
                        </p>
                      </div>
                      <div className="button-row">
                        <button
                          className="button subtle"
                          onClick={() => start(attempt.scenario, attempt)}
                        >
                          Разбор
                        </button>
                        <button
                          className="button secondary"
                          onClick={() =>
                            start(
                              attempt.scenario.custom
                                ? attempt.scenario
                                : (scenarios.find((scenario) => scenario.id === attempt.scenario.id) ??
                                    attempt.scenario),
                            )
                          }
                        >
                          Повторить
                        </button>
                        <button
                          className="icon-button danger"
                          aria-label={`Удалить попытку ${attempt.id}`}
                          onClick={() => {
                            if (
                              confirm(
                                "Удалить текст этой попытки? Голосовые записи удаляются отдельно.",
                              )
                            )
                              void storage
                                .remove("attempts", attempt.id)
                                .then(refresh)
                                .catch(() =>
                                  notify("Не удалось удалить попытку."),
                                );
                          }}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
          {page === "favorites" && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">ТО, ЧТО ХОЧЕТСЯ ЗАПОМНИТЬ</span>
                  <h1>Мои фразы</h1>
                  <p>Ваши удачные формулировки — всегда под рукой.</p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => navigate("builder")}
                >
                  <Plus size={17} />
                  Собрать фразу
                </button>
              </div>
              {!favorites.length ? (
                <div className="empty surface">
                  <Star size={38} />
                  <h2>Слова найдутся</h2>
                  <p>
                    Сохраните реплику из диалога или соберите её в конструкторе.
                  </p>
                </div>
              ) : (
                <div className="favorite-grid">
                  {favorites.map((item) => (
                    <article className="favorite-card" key={item.id}>
                      <Star size={19} />
                      <blockquote>{item.text}</blockquote>
                      <div>
                        <small>{readableDate(item.date)}</small>
                        <button
                          className="icon-button danger"
                          aria-label={`Удалить фразу ${item.id}`}
                          onClick={() =>
                            void storage
                              .remove("favorites", item.id)
                              .then(refresh)
                              .catch(() => notify("Не удалось удалить фразу."))
                          }
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
          {page === "recordings" && (
            <>
              <div className="page-heading">
                <div>
                  <span className="eyebrow">УСЛЫШЬТЕ СВОИ СЛОВА</span>
                  <h1>Голосовые записи</h1>
                  <p>
                    Прослушивайте, сравнивайте и удаляйте локальные попытки.
                  </p>
                </div>
                <Mic size={34} />
              </div>
              <AudioPanel
                key="all"
                sessionId="all"
                title="Голосовая практика"
                privateMode={prefs.privateMode}
                quality={prefs.quality}
                notify={notify}
                all
              />
            </>
          )}
          {page === "settings" && (
            <Settings
              prefs={prefs}
              update={update}
              onClear={clear}
              onRecordings={() => navigate("recordings")}
              notify={notify}
            />
          )}
          </Suspense>
        </main>
        <div className="developer-credit">разработчик Artik_HP · {versionLabel()}</div>
      </div>
      <nav className="mobile-nav" aria-label="Мобильная навигация">
        {(["home", "catalog", "modes", "history", "progress"] as Page[])
          .map((pid) => navigation.find((item) => item.id === pid)!)
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              aria-label={label}
              aria-current={page === id ? "page" : undefined}
              className={page === id ? "active" : ""}
              onClick={() => navigate(id)}
            >
              <Icon size={21} />
              <span>{id === "builder" ? "Фразы" : label}</span>
            </button>
          ))}
      </nav>
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button aria-label="Закрыть уведомление" onClick={() => setToast("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {showCustom && (
        <CustomDialog
          onClose={() => setShowCustom(false)}
          onSave={async (value) => {
            await storage.saveScenario(value);
            await refresh();
            setShowCustom(false);
            notify("Собственный сценарий сохранён.");
          }}
        />
      )}
      {quick && (
        <QuickPreparation
          onClose={() => setQuick(false)}
          prefs={prefs}
          notify={notify}
          onStart={(scenario) => {
            setQuick(false);
            start(scenario);
          }}
        />
      )}
      {preparing && (
        <Suspense fallback={null}>
          <PrepareConversation
            scenarios={[...scenarios, ...custom]}
            onClose={() => setPreparing(false)}
            onStart={(scenario, difficulty, initialInput) => {
              setPreparing(false);
              start(scenario, undefined, "offline", { difficulty, initialInput });
            }}
          />
        </Suspense>
      )}
      {installPrompt && page === "settings" && (
        <div className="install-banner">
          <button
            className="button primary"
            onClick={() =>
              void installPrompt.prompt().then(() => setInstallPrompt(null))
            }
          >
            <Download size={17} />
            Установить PWA
          </button>
        </div>
      )}
    </div>
  );
}

function CustomDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (value: Scenario) => Promise<void>;
}) {
  const dialogRef = useDialog(onClose);
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [goal, setGoal] = useState("");
  const [role, setRole] = useState("Собеседник");
  const [json, setJson] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-backdrop">
      <section
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-title"
      >
        <div className="section-heading">
          <h2 id="custom-title">Ваша ситуация</h2>
          <button
            className="icon-button"
            aria-label="Закрыть"
            onClick={onClose}
          >
            <X size={21} />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            setBusy(true);
            try {
              const scenario = json.trim()
                ? scenarioSchema.parse({
                    ...JSON.parse(json),
                    id: `custom-${crypto.randomUUID()}`,
                    custom: true,
                  })
                : makeCustomScenario(title, context, goal, role);
              void onSave(scenario)
                .catch(() => setError("Не удалось сохранить сценарий."))
                .finally(() => setBusy(false));
            } catch {
              setError(
                "Проверьте обязательные поля или структуру JSON: start, узлы, ветки calm/guilt/pressure и переходы.",
              );
              setBusy(false);
            }
          }}
        >
          <label>
            Название
            <input
              autoFocus
              required={!json.trim()}
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Что происходит?
            <textarea
              required={!json.trim()}
              rows={3}
              maxLength={2000}
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
          </label>
          <label>
            Ваша цель
            <input
              required={!json.trim()}
              maxLength={300}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
            />
          </label>
          <label>
            Кто собеседник?
            <input
              required={!json.trim()}
              maxLength={120}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
          </label>
          <p className="micro-copy">
            Будет создано базовое дерево: принятие, возражение и давление.
            Готовые реплики можно изменить через JSON.
          </p>
          <details>
            <summary>Импорт или редактирование полного дерева JSON</summary>
            <button
              className="button subtle"
              type="button"
              onClick={() => {
                try {
                  setJson(
                    JSON.stringify(
                      makeCustomScenario(
                        title || "Мой разговор",
                        context || "Опишите ситуацию",
                        goal || "Опишите цель",
                        role,
                      ),
                      null,
                      2,
                    ),
                  );
                } catch {
                  setError("Сначала заполните поля сценария.");
                }
              }}
            >
              Заполнить редактор из полей
            </button>
            <textarea
              aria-label="Дерево сценария JSON"
              rows={10}
              value={json}
              onChange={(e) => setJson(e.target.value)}
              maxLength={100000}
              placeholder="JSON одного сценария из экспортированной библиотеки"
            />
            <p className="micro-copy">
              Если JSON заполнен, сохраняется его содержимое. Поля выше
              используются только при пустом редакторе.
            </p>
          </details>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="button primary" disabled={busy} type="submit">
            {busy ? "Сохраняем…" : "Сохранить сценарий"}
            <Plus size={17} />
          </button>
        </form>
      </section>
    </div>
  );
}
