/**
 * Голосовой диалог без облака.
 *
 * Озвучивание: только голоса, которые работают локально
 * (Android: голос без isNetworkConnectionRequired; браузер: voice.localService).
 * Распознавание: Android — createOnDeviceSpeechRecognizer; браузер — Web Speech API
 * только с processLocally (Chrome 139+). Если локальной обработки нет,
 * функция недоступна — запасного облачного варианта нет намеренно.
 * Аудио при распознавании нигде не сохраняется и не передаётся.
 */
import { isAndroid, native } from "./native";

export interface SpeechSupport {
  tts: boolean;
  recognition: boolean;
  reason?: string;
}
type WebRecognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};
const Recognition = (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition;

function localVoice(): SpeechSynthesisVoice | undefined {
  if (typeof speechSynthesis === "undefined") return undefined;
  return speechSynthesis
    .getVoices()
    .find((v) => v.lang.toLowerCase().startsWith("ru") && v.localService);
}
async function webRecognitionLocal(): Promise<boolean> {
  if (!Recognition || typeof Recognition.available !== "function") return false;
  try {
    const status = await Recognition.available({ langs: ["ru-RU"], processLocally: true });
    return status === "available";
  } catch {
    return false;
  }
}
export async function speechSupport(): Promise<SpeechSupport> {
  if (isAndroid) {
    try {
      const s = await native.speechStatus();
      return {
        tts: s.tts,
        recognition: s.onDeviceRecognition,
        reason: s.onDeviceRecognition ? undefined : "На устройстве нет локального распознавания речи.",
      };
    } catch {
      return { tts: false, recognition: false, reason: "Голосовые функции недоступны." };
    }
  }
  if (typeof speechSynthesis !== "undefined" && !speechSynthesis.getVoices().length)
    await new Promise((r) => setTimeout(r, 300));
  const recognition = await webRecognitionLocal();
  return {
    tts: !!localVoice(),
    recognition,
    reason: recognition
      ? undefined
      : "Браузер не поддерживает локальное распознавание речи. Облачное распознавание не используется.",
  };
}
export async function speak(text: string, rate = 1): Promise<void> {
  if (isAndroid) return native.speak({ text: text.slice(0, 2000), rate });
  const voice = localVoice();
  if (!voice) throw new Error("Нет локального русского голоса в браузере.");
  speechSynthesis.cancel();
  await new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(text.slice(0, 2000));
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = rate;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}
export async function stopSpeaking() {
  if (isAndroid) await native.stopSpeaking().catch(() => undefined);
  else if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}
let active: WebRecognition | null = null;
export async function recognizeOnce(): Promise<string> {
  if (isAndroid) return (await native.recognize()).text;
  if (!(await webRecognitionLocal()))
    throw new Error("Локальное распознавание недоступно. Ответьте текстом.");
  return new Promise((resolve, reject) => {
    const r: WebRecognition = new Recognition();
    active = r;
    r.lang = "ru-RU";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.processLocally = true;
    let done = false;
    r.onresult = (e) => {
      done = true;
      resolve(String(e.results?.[0]?.[0]?.transcript ?? ""));
    };
    r.onerror = (e) => {
      done = true;
      reject(new Error(e.error === "not-allowed" ? "Доступ к микрофону запрещён." : "Речь не распознана. Попробуйте ещё раз."));
    };
    r.onend = () => {
      active = null;
      if (!done) reject(new Error("Речь не распознана. Попробуйте ещё раз."));
    };
    r.start();
  });
}
export async function stopRecognition() {
  if (isAndroid) await native.stopRecognition().catch(() => undefined);
  else active?.stop();
}
