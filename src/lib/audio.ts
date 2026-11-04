export const qualities = {
  standard: { label: "Стандартное · 64 кбит/с", bps: 64000 },
  high: { label: "Высокое · 128 кбит/с", bps: 128000 },
};
export type AudioQuality = keyof typeof qualities;
export function microphoneError(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Доступ к микрофону запрещён. Разрешите его в настройках сайта и попробуйте снова.";
  if (name === "NotFoundError")
    return "Микрофон не найден. Подключите его или продолжите текстом.";
  if (name === "NotReadableError")
    return "Микрофон занят другим приложением или недоступен.";
  return "Не удалось записать звук. Проверьте микрофон, свободное место и защищённое соединение (HTTPS или localhost).";
}
export async function createRecorder(quality: AudioQuality) {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined"
  )
    throw new Error("Микрофон не поддерживается");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    video: false,
  });
  try {
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(
      (type) => MediaRecorder.isTypeSupported(type),
    );
    const recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: qualities[quality].bps,
    });
    return { recorder, stream };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
}
