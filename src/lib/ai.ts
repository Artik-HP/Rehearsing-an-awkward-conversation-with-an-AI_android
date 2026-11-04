import type { AIRequest, AIResult, ModelInfo } from "../../shared/types";
import { createGateway } from "../../shared/gateway";
import { isAndroid, native } from "./native";
// Secrets live in this module's memory, never in persistent browser storage.
let personalKey = "";
let accessToken = "";
export const secrets = {
  async setKey(value: string) {
    if (isAndroid) {
      await native.setKey({ key: value });
    } else {
      personalKey = value;
    }
  },
  setAccess(value: string) {
    accessToken = value;
  },
  async clear() {
    personalKey = "";
    accessToken = "";
    if (isAndroid) await native.clearKey();
  },
  hasKey() {
    return !!personalKey;
  },
};
const nativeGateway = createGateway({
  fetcher: async (url, options) => {
    const path = new URL(String(url)).pathname.replace("/api/v1", "");
    const result = await native.request({
      path,
      ...(options?.body ? { body: String(options.body) } : {}),
    });
    return new Response(result.body, {
      status: result.status,
      headers: {
        "content-type": "application/json",
        ...(result.retryAfter ? { "retry-after": result.retryAfter } : {}),
      },
    });
  },
});
async function request<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  if (!navigator.onLine)
    throw new Error("Нет сети. Можно продолжить в автономном режиме.");
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(personalKey ? { "X-OpenRouter-Key": personalKey } : {}),
        ...(accessToken ? { "X-App-Token": accessToken } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: signal ?? AbortSignal.timeout(100000),
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError")
      throw new Error("Запрос отменён.");
    throw new Error(
      "Сервер недоступен или истекло время ожидания. Доступны автономные сценарии.",
    );
  }
  const value = await response
    .json()
    .catch(() => ({ error: "Сервер вернул неожиданный ответ." }));
  if (!response.ok)
    throw new Error(
      typeof value.error === "string"
        ? value.error
        : "Не удалось выполнить запрос.",
    );
  return value as T;
}
export const ai = {
  config: async () =>
    isAndroid
      ? {
          ...(await native.keyStatus()),
          model: "openai/gpt-6.1-sol",
          maxRequestUsd: 0.05,
          dailyBudgetUsd: 1,
        }
      : request<{
          configured: boolean;
          model: string;
          maxRequestUsd: number;
          dailyBudgetUsd: number;
        }>("config"),
  models: async () => {
    if (!isAndroid) return request<{ models: ModelInfo[] }>("models");
    if (!(await native.keyStatus()).configured)
      throw new Error("Добавьте ключ OpenRouter в настройках приложения.");
    return { models: await nativeGateway.models("native-keystore") };
  },
  send: async (body: AIRequest, signal?: AbortSignal) => {
    if (!isAndroid) return request<AIResult>("ai", body, signal);
    if (!(await native.keyStatus()).configured)
      throw new Error("Добавьте ключ OpenRouter в настройках приложения.");
    return nativeGateway.complete(
      body,
      "native-keystore",
      "openai/gpt-6.1-sol",
    );
  },
};
