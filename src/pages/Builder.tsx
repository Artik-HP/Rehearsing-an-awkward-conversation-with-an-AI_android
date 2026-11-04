import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { ai } from "../lib/ai";
import { storage } from "../lib/storage";
import type { Preferences } from "../lib/preferences";

const templates = [
  {
    name: "Начало разговора",
    options: [
      "Я хотел бы обсудить одну вещь.",
      "Мне нужно сказать тебе кое-что важное.",
      "Давай поговорим о нашей договорённости.",
    ],
  },
  {
    name: "Моя позиция",
    options: [
      "Для меня важно сохранить своё время.",
      "Мне важно, чтобы мои границы уважали.",
      "Я хочу, чтобы мы соблюдали договорённости.",
    ],
  },
  {
    name: "Граница или просьба",
    options: [
      "Поэтому я не смогу согласиться.",
      "Прошу сначала договариваться со мной.",
      "Предлагаю найти другой вариант.",
    ],
  },
  {
    name: "Завершение",
    options: [
      "Спасибо, что услышал мою позицию.",
      "Давай договоримся о следующем шаге.",
      "Надеюсь, мы сможем найти решение.",
    ],
  },
];
export function Builder({
  prefs,
  notify,
}: {
  prefs: Preferences;
  notify: (text: string) => void;
}) {
  const [blocks, setBlocks] = useState(() =>
    templates.map((t, i) => ({
      id: crypto.randomUUID(),
      name: t.name,
      text: t.options[0],
      template: i,
    })),
  );
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alternative, setAlternative] = useState("");
  const [error, setError] = useState("");
  const phrase = blocks
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join(" ");
  function move(index: number, offset: number) {
    setBlocks((items) => {
      const next = [...items];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  }
  async function alternatives() {
    setBusy(true);
    setError("");
    try {
      const result = await ai.send({
        mode: "alternatives",
        consent: true,
        model: prefs.model || undefined,
        difficulty: "medium",
        style: prefs.coachStyle,
        situation:
          "Пользователь составляет уважительную реплику и хочет сравнить три степени мягкости.",
        goal: "Сохранить намерение пользователя и личные границы.",
        messages: [{ role: "user", content: phrase.slice(0, 1800) }],
        sessionId: crypto.randomUUID(),
      });
      setAlternative(result.text);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не удалось получить варианты.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">СЛОВА, КОТОРЫЕ ПОДХОДЯТ ВАМ</span>
          <h1>Соберите свою фразу</h1>
          <p>Четыре смысловых шага. Ваши слова. Ваша позиция.</p>
        </div>
        <span className="round-icon">
          <span>Аа</span>
        </span>
      </div>
      <div className="builder-layout">
        <section className="blocks">
          {blocks.map((block, index) => (
            <article className="block-card" key={block.id}>
              <div className="block-head">
                <span className="step-number">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <strong>{block.name}</strong>
                <div className="block-actions">
                  <button
                    className="icon-button"
                    aria-label={`Блок ${index + 1} выше`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Блок ${index + 1} ниже`}
                    disabled={index === blocks.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown size={16} />
                  </button>
                  <button
                    className="icon-button danger"
                    aria-label={`Удалить блок ${index + 1}`}
                    onClick={() =>
                      setBlocks((items) =>
                        items.filter((b) => b.id !== block.id),
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              {block.template >= 0 && (
                <select
                  aria-label={`Шаблон блока ${index + 1}`}
                  value=""
                  onChange={(e) =>
                    setBlocks((items) =>
                      items.map((b) =>
                        b.id === block.id ? { ...b, text: e.target.value } : b,
                      ),
                    )
                  }
                >
                  <option value="" disabled>
                    Выбрать готовую формулировку
                  </option>
                  {templates[block.template].options.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              )}
              <textarea
                aria-label={`Текст блока ${index + 1}`}
                value={block.text}
                maxLength={400}
                rows={3}
                onChange={(e) =>
                  setBlocks((items) =>
                    items.map((b) =>
                      b.id === block.id ? { ...b, text: e.target.value } : b,
                    ),
                  )
                }
              />
            </article>
          ))}
          <button
            className="button subtle"
            disabled={blocks.length >= 8}
            onClick={() =>
              setBlocks((items) => [
                ...items,
                {
                  id: crypto.randomUUID(),
                  name: "Мой блок",
                  text: "",
                  template: -1,
                },
              ])
            }
          >
            <Plus size={17} />
            Добавить свой блок
          </button>
        </section>
        <aside>
          <div className="phrase-preview">
            <span className="eyebrow">ТАК ЭТО ПРОЗВУЧИТ</span>
            <blockquote>{phrase || "Добавьте слова в блоки слева."}</blockquote>
            <div className="button-row">
              <button
                className="button primary"
                disabled={!phrase}
                onClick={() =>
                  void storage
                    .saveFavorite(phrase)
                    .then(() => notify("Фраза сохранена."))
                    .catch(() => notify("Не удалось сохранить фразу."))
                }
              >
                <Star size={17} />В мои фразы
              </button>
              <button
                className="icon-button"
                aria-label="Скопировать фразу"
                disabled={!phrase}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(phrase)
                    .then(() => notify("Фраза скопирована."))
                    .catch(() =>
                      notify("Копирование недоступно. Выделите текст вручную."),
                    )
                }
              >
                <Copy size={18} />
              </button>
            </div>
          </div>
          <div className="surface compare">
            <h3>Мягко, нейтрально, уверенно</h3>
            <p>
              <strong>Мягко:</strong> «Мне жаль, но в этот раз не получится».
            </p>
            <p>
              <strong>Нейтрально:</strong> «Я не смогу это сделать».
            </p>
            <p>
              <strong>Уверенно:</strong> «Моё решение принято. Я не возьмусь за
              это».
            </p>
            <small>
              Все три варианта могут быть уважительными. Выберите подходящий
              ситуации.
            </small>
          </div>
          <div className="surface">
            <Sparkles size={22} />
            <h3>Найти другие слова с ИИ</h3>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Разрешаю отправить собранную фразу в OpenRouter для облачной
              обработки
            </label>
            <button
              className="button secondary"
              disabled={!consent || !phrase || busy}
              onClick={() => void alternatives()}
            >
              {busy ? "Подбираем варианты…" : "Предложить 3 формулировки"}
              <Sparkles size={16} />
            </button>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {alternative && <div className="ai-response">{alternative}</div>}
          </div>
        </aside>
      </div>
    </>
  );
}
