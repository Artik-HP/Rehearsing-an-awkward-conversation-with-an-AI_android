import { useState } from "react";
import {
  CheckCircle2,
  Cloud,
  KeyRound,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
} from "lucide-react";
import type { ModelInfo } from "../../shared/types";
import {
  trainingModes,
  trainingProfiles,
} from "../../shared/difficulty-controller";
import type { TrainingMode } from "../../shared/difficulty-controller";
import { MemorySettings } from "../components/MemorySettings";
import { speechSupport } from "../lib/speech";
import { ai, secrets } from "../lib/ai";
import { isAndroid } from "../lib/native";
import type { Preferences, RetentionDays } from "../lib/preferences";
import { retentionOptions } from "../lib/preferences";
import { HelpTip } from "../components/HelpTip";
import { clearDiagnostics, readDiagnostics, summarize } from "../lib/diagnostics";

/** 5.0 §19: локальная техническая диагностика без текста разговоров. */
function DiagnosticsPanel() {
  const [list, setList] = useState(readDiagnostics);
  const s = summarize(list);
  return (
    <section className="settings-group">
      <h3>Диагностика</h3>
      <p className="micro-copy">
        Событий: {s.total}. Ошибок ИИ и записи: {s.errors}.{" "}
        {s.aiMedianMs !== undefined ? `Медиана ответа ИИ: ${(s.aiMedianMs / 1000).toFixed(1)} с.` : "Ответов ИИ ещё не было."}
      </p>
      <small>Хранится только тип события, код и время — без текста разговоров. Никуда не отправляется.</small>
      <button className="button subtle" onClick={() => { clearDiagnostics(); setList([]); }}>
        Очистить диагностику
      </button>
    </section>
  );
}
import { qualities } from "../lib/audio";
import { APP_BUILD, APP_VERSION } from "../lib/app-version";

/** Модели, на которых все ИИ-модули прошли живой прогон (scripts/live-ai-v2.ts). */
export const verifiedModels = [
  {
    id: "anthropic/claude-haiku-5.5",
    label: "Claude Haiku 5.5 · основная модель",
  },
  { id: "openai/gpt-6.1-sol", label: "GPT-6.1-sol · может быть недоступна в регионе" },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash" },
];
export function Settings({
  prefs,
  update,
  onClear,
  onRecordings,
  notify,
}: {
  prefs: Preferences;
  update: (value: Partial<Preferences>) => void;
  onClear: () => Promise<void>;
  onRecordings: () => void;
  notify: (text: string) => void;
}) {
  const [key, setKey] = useState("");
  const [access, setAccess] = useState("");
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [voice, setVoice] = useState("");
  async function check() {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const config = await ai.config();
      const result = await ai.models();
      setModels(result.models);
      if (!prefs.model && config.model) update({ model: config.model });
      setStatus(
        `${config.configured || secrets.hasKey() ? "Ключ подключён. " : ""}Каталог: ${result.models.length} моделей. Лимит одного запроса с повторами: $${config.maxRequestUsd}. Дневной резерв процесса: $${config.dailyBudgetUsd}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Не удалось проверить подключение.",
      );
    } finally {
      setBusy(false);
    }
  }
  const selected = models.find((m) => m.id === prefs.model);
  const filtered = models.filter((m) =>
    `${m.id} ${m.name}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">ВАШ РИТМ. ВАШИ ПРАВИЛА.</span>
          <h1>Настройки</h1>
          <p>Управляйте подключением, данными и видом приложения.</p>
        </div>
        <ShieldCheck size={34} />
      </div>
      <div className="settings-layout">
        <section className="surface">
          <div className="section-title">
            <Cloud size={22} />
            <h2>OpenRouter</h2>
          </div>
          <p className="muted">
            Сценарии и запись работают без ключа. Для живого собеседника и
            тренера требуется подключение к облачной модели.
          </p>
          <label>
            Личный API-ключ
            <div className="key-input">
              <KeyRound size={18} />
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="sk-or-v1-…"
                aria-label="Личный API-ключ"
              />
            </div>
          </label>
          <p className="micro-copy">
            {isAndroid
              ? "На Android ключ шифруется с помощью Android Keystore, не включается в резервные копии и не возвращается в интерфейс."
              : "В веб-версии личный ключ остаётся только в памяти вкладки и передаётся локальному серверу. Серверный ключ читается из .env."}
          </p>
          <div className="button-row">
            <button
              className="button secondary"
              disabled={!key.trim()}
              onClick={() =>
                void secrets
                  .setKey(key.trim())
                  .then(() => {
                    setKey("");
                    notify(
                      isAndroid
                        ? "Ключ защищён Android Keystore."
                        : "Ключ сохранён в памяти этой вкладки.",
                    );
                  })
                  .catch(() =>
                    setError("Не удалось защитить ключ на устройстве."),
                  )
              }
            >
              Подключить ключ
            </button>
            <button
              className="button subtle danger"
              onClick={() =>
                void secrets
                  .clear()
                  .then(() => {
                    setKey("");
                    notify(
                      "Личный ключ удалён. Серверный .env управляется отдельно.",
                    );
                  })
                  .catch(() => setError("Не удалось удалить ключ."))
              }
            >
              Удалить личный ключ
            </button>
          </div>
          {!isAndroid && (
            <details>
              <summary>Токен доступа к удалённому серверу</summary>
              <p className="micro-copy">
                Нужен только при развёртывании веб-версии с APP_ACCESS_TOKEN.
                Используйте HTTPS.
              </p>
              <input
                type="password"
                value={access}
                aria-label="Токен доступа"
                onChange={(e) => setAccess(e.target.value)}
              />
              <button
                className="button subtle"
                onClick={() => {
                  secrets.setAccess(access);
                  setAccess("");
                  notify("Токен установлен в памяти вкладки.");
                }}
              >
                Установить токен
              </button>
            </details>
          )}
          <hr />
          <button
            className="button primary"
            onClick={() => void check()}
            disabled={busy}
          >
            {busy ? "Проверяем каталог…" : "Проверить подключение и модели"}
            <CheckCircle2 size={17} />
          </button>
          <p className="micro-copy">
            Этот запрос загружает каталог моделей. Тексты репетиций не
            отправляются.
          </p>
          {status && (
            <p role="status" className="success">
              {status}
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <label>
            Идентификатор модели
            <input
              value={prefs.model}
              onChange={(e) => update({ model: e.target.value })}
              placeholder="Выберите точный API ID из каталога"
              maxLength={150}
            />
          </label>
          <p className="micro-copy">
            Предпочтение: GPT-6.1-sol. Доступность и цена проверяются при
            запросе; автоматической подмены на другую платную модель нет.
          </p>
          <div
            className="model-chips"
            role="group"
            aria-label="Проверенные модели"
          >
            <small>
              Проверены живым прогоном всех ИИ-модулей (4 ноября 2026). Если
              провайдер недоступен в вашем регионе, выберите другую:
            </small>
            {verifiedModels.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`button subtle ${prefs.model === m.id ? "selected" : ""}`}
                aria-pressed={prefs.model === m.id}
                onClick={() => update({ model: m.id })}
              >
                {m.label}
              </button>
            ))}
          </div>
          {models.length > 0 && (
            <>
              <label>
                Поиск в каталоге
                <input
                  value={search}
                  placeholder="Например, anthropic/claude-haiku-5.5"
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <select
                aria-label="Доступные модели"
                value={
                  models.some((m) => m.id === prefs.model) ? prefs.model : ""
                }
                onChange={(e) => update({ model: e.target.value })}
              >
                <option value="" disabled>
                  Выберите модель
                </option>
                {filtered.slice(0, 200).map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.id}
                  </option>
                ))}
              </select>
              <small>
                {filtered.length > 200
                  ? "Уточните поиск: показаны первые 200 моделей."
                  : ""}
              </small>
              {!selected && prefs.model && (
                <p className="error">
                  Выбранная модель не найдена в загруженном каталоге.
                </p>
              )}
              {selected && (
                <p className="price-card">
                  Вход:{" "}
                  {selected.prompt === null
                    ? "цена неизвестна"
                    : `$${(selected.prompt * 1e6).toFixed(2)} / 1 млн токенов`}
                  <br />
                  Выход:{" "}
                  {selected.completion === null
                    ? "цена неизвестна"
                    : `$${(selected.completion * 1e6).toFixed(2)} / 1 млн токенов`}
                  <br />
                  <small>
                    Списание зависит от фактического использования. Лимиты
                    приложения резервируют запас на повторы; лимит баланса
                    задайте также в OpenRouter.
                  </small>
                </p>
              )}
            </>
          )}
        </section>
        <aside>
          <section className="surface">
            <div className="section-title">
              <ShieldCheck size={22} />
              <h2>Конфиденциальность</h2>
            </div>
            <button className="button secondary" onClick={onRecordings}>
              Открыть голосовые записи
            </button>
            <label className="toggle-row">
              <span>
                <strong>Приватный режим</strong>
                <small>
                  Новые тексты не сохраняются; аудио доступно только до закрытия
                  экрана.
                </small>
              </span>
              <input
                type="checkbox"
                checked={prefs.privateMode}
                onChange={(e) => update({ privateMode: e.target.checked })}
              />
            </label>
            <p className="micro-copy">
              Старые записи сохраняются до удаления. Согласие на облачную
              обработку запрашивается отдельно. У провайдеров OpenRouter свои
              правила хранения; запрет обучения не означает отсутствие хранения.
            </p>
            <button
              className="button subtle danger"
              onClick={() => {
                if (
                  confirm(
                    "Удалить всю историю, записи, фразы, собственные сценарии, настройки и личный ключ этого приложения? Отменить удаление нельзя.",
                  )
                )
                  void onClear().catch(() =>
                    setError(
                      "Не удалось полностью очистить данные. Попробуйте ещё раз.",
                    ),
                  );
              }}
            >
              <Trash2 size={17} />
              Удалить все локальные данные
            </button>
          </section>
          <section className="surface">
            <h2>Как вам удобнее</h2>
            <label>
              Оформление
              <div className="segmented">
                <button
                  className={prefs.theme === "light" ? "selected" : ""}
                  onClick={() => update({ theme: "light" })}
                >
                  <Sun size={16} />
                  Светлое
                </button>
                <button
                  className={prefs.theme === "dark" ? "selected" : ""}
                  onClick={() => update({ theme: "dark" })}
                >
                  <Moon size={16} />
                  Тёмное
                </button>
              </div>
            </label>
            <label>
              Качество записи
              <select
                value={prefs.quality}
                onChange={(e) =>
                  update({ quality: e.target.value as Preferences["quality"] })
                }
              >
                {Object.entries(qualities).map(([value, config]) => (
                  <option key={value} value={value}>
                    {config.label}
                  </option>
                ))}
              </select>
            </label>
            <small>Фактический кодек и битрейт зависят от устройства.</small>
            <label>
              Стиль ИИ-тренера
              <select
                value={prefs.coachStyle}
                onChange={(e) =>
                  update({
                    coachStyle: e.target.value as Preferences["coachStyle"],
                  })
                }
              >
                <option value="supportive">Поддерживающий</option>
                <option value="neutral">Нейтральный</option>
                <option value="strict">Строгий и конструктивный</option>
              </select>
            </label>
            <p className="micro-copy">Язык интерфейса: русский.</p>
            <small>
              Украинская и английская локализации запланированы; структура
              словарей подготовлена.
            </small>
          </section>
          <section className="surface">
            <h2>Тренировка и голос</h2>
            <label>
              Уровень по умолчанию
              <select
                aria-label="Уровень по умолчанию"
                value={prefs.trainingMode}
                onChange={(e) => {
                  const value = e.target.value as TrainingMode;
                  update({
                    trainingMode: value,
                    difficulty: trainingProfiles[value].difficulty,
                  });
                }}
              >
                {trainingModes.map((value) => (
                  <option key={value} value={value}>
                    {trainingProfiles[value].label}
                  </option>
                ))}
              </select>
            </label>
            {(
              [
                [
                  "hints",
                  "Показывать готовые фразы",
                  "Выключите для режима «без подсказок» — отвечайте только своими словами.",
                ],
                [
                  "showState",
                  "Показывать состояние собеседника",
                  "Словесное описание условной модели симуляции, а не измерение эмоций.",
                ],
                [
                  "preferAI",
                  "Предпочитать живого ИИ-собеседника",
                  "Сценарии открываются в режиме ИИ: больше вариантов реакций и поворотов. Нужен ключ OpenRouter и согласие на каждую репетицию.",
                ],
                [
                  "pauseBeforeReply",
                  "Пауза перед ответом",
                  "Четыре секунды «вдох-выдох» после реплики собеседника, чтобы не отвечать импульсивно.",
                ],
                [
                  "twists",
                  "Неожиданные повороты",
                  "На уровнях 3–5 и в режиме ИИ собеседник может логично сменить аргумент или поставить условие.",
                ],
                [
                  "voiceReplies",
                  "Озвучивать реплики собеседника",
                  "Только локальным голосом устройства.",
                ],
                [
                  "handsFree",
                  "Голосовой диалог без рук",
                  "После реплики собеседника приложение слушает ваш ответ. Только локальное распознавание.",
                ],
                [
                  "autoSend",
                  "Отправлять распознанный текст сразу",
                  "Иначе текст появится в поле — его можно поправить. В режиме ИИ действует согласие на облачную обработку.",
                ],
              ] as const
            ).map(([key, label, hint]) => (
              <label className="toggle-row" key={key}>
                <span>
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </span>
                <input
                  type="checkbox"
                  aria-label={label}
                  checked={prefs[key]}
                  onChange={(e) => update({ [key]: e.target.checked })}
                />
              </label>
            ))}
            <label>
              Скорость речи: {prefs.speechRate.toFixed(1)}×
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={prefs.speechRate}
                aria-label="Скорость речи"
                onChange={(e) => update({ speechRate: Number(e.target.value) })}
              />
            </label>
            <button
              className="button subtle"
              onClick={() =>
                void speechSupport().then((s) =>
                  setVoice(
                    `Озвучивание: ${s.tts ? "доступно локально" : "нет локального русского голоса"}. Распознавание: ${s.recognition ? "доступно на устройстве" : (s.reason ?? "недоступно")}.`,
                  ),
                )
              }
            >
              Проверить голосовые функции
            </button>
            {voice && (
              <p className="micro-copy" role="status">
                {voice}
              </p>
            )}
            <small>
              Распознанный текст и аудио не отправляются в облако автоматически.
              Собственные записи остаются только на устройстве.
            </small>
          </section>
          <p className="micro-copy">
            Репетиция · 3.0.0-alpha.2
            <br />
            Практика общения без оценок личности.
          </p>
          <section className="settings-group">
            <label>
              <span className="label-row">
                Хранить историю тренировок <HelpTip id="retention" />
              </span>
              <select
                aria-label="Хранить историю тренировок"
                value={prefs.retentionDays}
                onChange={(e) =>
                  update({ retentionDays: Number(e.target.value) as RetentionDays })
                }
              >
                {retentionOptions.map((d) => (
                  <option key={d} value={d}>
                    {d === 0 ? "Бессрочно" : d === 365 ? "1 год" : `${d} дней`}
                  </option>
                ))}
              </select>
            </label>
            <small>
              При запуске приложение удалит попытки и записи старше выбранного
              срока. Восстановить их будет нельзя. «Бессрочно» ничего не удаляет.
            </small>
          </section>
          <section className="settings-group" aria-label="О программе">
            <h3>О программе</h3>
            <p className="micro-copy">
              Версия <strong data-testid="app-version">{APP_VERSION}</strong>
              {APP_BUILD ? <> · сборка {APP_BUILD}</> : null}
            </p>
            <small>Назовите этот номер, если сообщаете об ошибке.</small>
          </section>
          <DiagnosticsPanel />
          <MemorySettings
            enabled={prefs.scenarioMemoryEnabled}
            onToggle={(scenarioMemoryEnabled) =>
              update({ scenarioMemoryEnabled })
            }
            notify={notify}
          />
        </aside>
      </div>
    </>
  );
}
