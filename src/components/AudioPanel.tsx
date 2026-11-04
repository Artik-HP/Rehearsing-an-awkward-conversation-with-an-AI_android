import { useEffect, useRef, useState } from "react";
import {
  Mic,
  Square,
  Trash2,
  Download,
  Headphones,
  ShieldCheck,
} from "lucide-react";
import { createRecorder, microphoneError, qualities } from "../lib/audio";
import type { AudioQuality } from "../lib/audio";
import { download, duration, readableDate, storage } from "../lib/storage";
import type { Recording } from "../lib/storage";
import { isAndroid, native } from "../lib/native";

function RecordingRow({
  item,
  index,
  onDelete,
  notify,
}: {
  item: Recording;
  index: number;
  onDelete: () => void;
  notify: (s: string) => void;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const value = URL.createObjectURL(item.blob);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [item.blob]);
  return (
    <article className="recording-row">
      <div className="recording-title">
        <Headphones size={18} />
        <div>
          <strong>Попытка {index + 1}</strong>
          <small>
            {duration(item.seconds)} · {readableDate(item.date)} ·{" "}
            {item.quality}
          </small>
        </div>
        <button
          className="icon-button"
          aria-label={`Экспортировать запись ${index + 1}`}
          onClick={() => {
            void download(
              item.blob,
              `rehearsal-${item.id}.${item.blob.type.includes("mp4") ? "m4a" : "webm"}`,
            )
              .then(() => notify("Аудио экспортировано по вашему запросу."))
              .catch(() =>
                notify("Экспорт отменён или не удалось сохранить файл."),
              );
          }}
        >
          <Download size={17} />
        </button>
        <button
          className="icon-button danger"
          aria-label={`Удалить запись ${index + 1}`}
          onClick={onDelete}
        >
          <Trash2 size={17} />
        </button>
      </div>
      <audio
        controls
        src={url}
        preload="metadata"
        aria-label={`Прослушать попытку ${index + 1}`}
      />
    </article>
  );
}
export function AudioPanel({
  sessionId,
  title,
  privateMode,
  quality,
  notify,
  all = false,
}: {
  sessionId: string;
  title: string;
  privateMode: boolean;
  quality: AudioQuality;
  notify: (s: string) => void;
  all?: boolean;
}) {
  const [items, setItems] = useState<Recording[]>([]);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mounted = useRef(true);
  const privacy = useRef(privateMode);
  privacy.current = privateMode;
  const started = useRef(0);
  const nativeActive = useRef(false);
  const stopping = useRef(false);
  const load = async () => {
    try {
      const values = await storage.recordings();
      if (mounted.current)
        setItems(values.filter((item) => all || item.sessionId === sessionId));
    } catch {
      setError("Не удалось открыть локальное хранилище аудио.");
    }
  };
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      if (recorderRef.current?.state === "recording")
        recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (nativeActive.current) void native.cancelRecording();
    };
  }, [sessionId, all]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const value = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(value);
      if (value >= 180) void stop();
    }, 250);
    return () => clearInterval(timer);
  }, [active]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden && active) void stop();
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [active]);
  async function accept(blob: Blob, elapsed: number) {
    if (!mounted.current || !blob.size) return;
    const item: Recording = {
      id: crypto.randomUUID(),
      sessionId,
      scenarioTitle: title,
      blob,
      seconds: elapsed,
      date: new Date().toISOString(),
      quality: qualities[quality].label,
    };
    if (!privacy.current) {
      try {
        await storage.saveRecording(item);
      } catch {
        setError(
          "Запись доступна сейчас, но не сохранена: проверьте свободное место.",
        );
      }
    }
    if (mounted.current) {
      setItems((values) => [...values, item]);
      setActive(false);
      setBusy(false);
    }
  }
  async function start() {
    setBusy(true);
    setError("");
    try {
      if (isAndroid) {
        await native.startRecording({ bitrate: qualities[quality].bps });
        nativeActive.current = true;
      } else {
        const { recorder, stream } = await createRecorder(quality);
        recorderRef.current = recorder;
        streamRef.current = stream;
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        recorder.onstop = () => {
          stream.getTracks().forEach((track) => track.stop());
          void accept(
            new Blob(chunks, { type: recorder.mimeType }),
            Math.max(1, (Date.now() - started.current) / 1000),
          );
        };
        recorder.onerror = () => {
          setError("Запись прервалась. Попробуйте ещё раз.");
          setActive(false);
          stream.getTracks().forEach((track) => track.stop());
        };
        recorder.start(1000);
      }
      if (!mounted.current) {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        if (nativeActive.current) await native.cancelRecording();
        return;
      }
      started.current = Date.now();
      setSeconds(0);
      setActive(true);
    } catch (err) {
      setError(
        isAndroid && err instanceof Error ? err.message : microphoneError(err),
      );
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  async function stop() {
    if (stopping.current) return;
    stopping.current = true;
    setBusy(true);
    try {
      if (isAndroid && nativeActive.current) {
        const value = await native.stopRecording();
        nativeActive.current = false;
        const bytes = Uint8Array.from(atob(value.base64), (char) =>
          char.charCodeAt(0),
        );
        await accept(
          new Blob([bytes], { type: value.mimeType }),
          value.seconds,
        );
      } else if (recorderRef.current?.state === "recording") {
        recorderRef.current.stop();
      }
      setActive(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не удалось завершить запись.",
      );
      setActive(false);
    } finally {
      stopping.current = false;
      setBusy(false);
    }
  }
  async function remove(id: string) {
    try {
      await storage.remove("recordings", id);
      setItems((values) => values.filter((x) => x.id !== id));
      notify("Запись удалена.");
    } catch {
      setError("Не удалось удалить запись.");
    }
  }
  return (
    <section className="audio-panel">
      <div className="section-label">
        <Mic size={15} /> {all ? "Все голосовые попытки" : "Скажите это вслух"}
      </div>
      {!all && (
        <>
          <p className="muted">
            Потренируйте ответ своим голосом, затем прослушайте и попробуйте ещё
            раз.
          </p>
          <div className={`recorder ${active ? "is-recording" : ""}`}>
            <button
              className="record-button"
              aria-label={active ? "Остановить запись" : "Начать запись"}
              onClick={() => void (active ? stop() : start())}
              disabled={busy}
            >
              {active ? (
                <Square size={25} fill="currentColor" />
              ) : (
                <Mic size={27} />
              )}
            </button>
            <div>
              <strong aria-live="off">
                {active ? duration(seconds) : "Записать свой ответ"}
              </strong>
              <small>
                {active
                  ? "Идёт запись · до 3 минут"
                  : privateMode
                    ? "Только до закрытия экрана"
                    : "Останется на этом устройстве"}
              </small>
            </div>
            <div className="sound-bars" aria-hidden="true">
              {Array.from({ length: 12 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    height: `${12 + ((i * 17) % 30)}px`,
                    animationDelay: `${i * 0.07}s`,
                  }}
                />
              ))}
            </div>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {items.length > 1 && (
        <p className="micro-copy">
          Сравните попытки по очереди: где формулировка стала яснее и короче?
        </p>
      )}
      <div className="recordings">
        {items.map((item, index) => (
          <RecordingRow
            key={item.id}
            item={item}
            index={index}
            onDelete={() => void remove(item.id)}
            notify={notify}
          />
        ))}
      </div>
      {all && !items.length && (
        <div className="empty">
          <Headphones size={32} />
          <p>Здесь будут ваши голосовые попытки.</p>
        </div>
      )}
      {all && items.length > 0 && (
        <button
          className="button subtle danger"
          onClick={() => {
            if (confirm("Удалить все голосовые записи с этого устройства?"))
              void storage
                .clearRecordings()
                .then(() => {
                  setItems([]);
                  notify("Все записи удалены.");
                })
                .catch(() => setError("Не удалось удалить записи."));
          }}
        >
          <Trash2 size={16} />
          Удалить все записи
        </button>
      )}
      <p className="privacy-note">
        <ShieldCheck size={14} /> Аудио не отправляется в облако. Распознавание
        речи не используется.
      </p>
    </section>
  );
}
