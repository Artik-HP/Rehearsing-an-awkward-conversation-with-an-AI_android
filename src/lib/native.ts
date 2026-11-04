import { Capacitor, registerPlugin } from "@capacitor/core";
export const isAndroid = Capacitor.getPlatform() === "android";
interface NativeBridge {
  setKey(options: { key: string }): Promise<void>;
  clearKey(): Promise<void>;
  keyStatus(): Promise<{ configured: boolean }>;
  request(options: {
    path: string;
    body?: string;
    requestId: string;
  }): Promise<{ status: number; body: string; retryAfter?: string }>;
  cancelRequest(options: { requestId: string }): Promise<void>;
  startRecording(options: { bitrate: number }): Promise<void>;
  stopRecording(): Promise<{
    base64: string;
    seconds: number;
    mimeType: string;
  }>;
  cancelRecording(): Promise<void>;
  speechStatus(): Promise<{ onDeviceRecognition: boolean; tts: boolean }>;
  speak(options: { text: string; rate: number }): Promise<void>;
  stopSpeaking(): Promise<void>;
  recognize(): Promise<{ text: string }>;
  stopRecognition(): Promise<void>;
  exportFile(options: {
    filename: string;
    mimeType: string;
    base64: string;
  }): Promise<void>;
}
export const native = registerPlugin<NativeBridge>("RehearsalNative");
