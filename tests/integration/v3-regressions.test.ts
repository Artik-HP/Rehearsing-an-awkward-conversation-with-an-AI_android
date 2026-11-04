import { describe, expect, it, vi } from "vitest";
import { createGateway } from "../../shared/gateway";
import type { AIRequest } from "../../shared/types";
const catalog = {
  data: [
    {
      id: "test/model",
      name: "Test",
      context_length: 128000,
      pricing: { prompt: "0.0000001", completion: "0.0000002" },
    },
  ],
};
const input = (mode: AIRequest["mode"] = "dialogue"): AIRequest => ({
  mode,
  consent: true,
  model: "test/model",
  difficulty: "medium",
  style: "neutral",
  situation: "Разговор о встрече",
  goal: "Выбрать время",
  messages: [{ role: "user", content: "Предлагаю пятницу." }],
  sessionId: crypto.randomUUID(),
});
const reply = {
  choices: [{ message: { content: '{"reply":"Давайте обсудим время."}' } }],
  usage: { cost: 0.0001 },
};
describe("AI audit regressions", () => {
  it("allows at most two requests even when all callers await a cold catalog", async () => {
    let active = 0,
      max = 0,
      release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetcher: typeof fetch = async (url) => {
      if (String(url).endsWith("/models")) return Response.json(catalog);
      active++;
      max = Math.max(max, active);
      await barrier;
      active--;
      return Response.json(reply);
    };
    const gateway = createGateway({ fetcher });
    const calls = Array.from({ length: 6 }, () =>
      gateway.complete(input(), "key").then(
        () => 200,
        (error) => error.status,
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    const results = await Promise.all(calls);
    expect(max).toBe(2);
    expect(results.filter((status) => status === 200)).toHaveLength(2);
    expect(results.filter((status) => status === 429)).toHaveLength(4);
  });
  it("releases the gate after preparation errors", async () => {
    const gateway = createGateway({
      fetcher: async () => Response.json(catalog),
    });
    for (let i = 0; i < 4; i++)
      await expect(
        gateway.complete({ ...input(), model: "missing" }, "key"),
      ).rejects.toMatchObject({ status: 400 });
  });
  it("does not retry an error after output or usage has been produced", async () => {
    let calls = 0;
    const gateway = createGateway({
      fetcher: async (url) =>
        String(url).endsWith("/models")
          ? Response.json(catalog)
          : (calls++,
            Response.json({
              error: { code: 503 },
              choices: [
                {
                  message: { content: "Частичный ответ" },
                  finish_reason: "error",
                },
              ],
              usage: { cost: 0.01 },
            })),
      sleep: async () => {},
    });
    await expect(gateway.complete(input(), "key")).rejects.toMatchObject({
      status: 503,
    });
    expect(calls).toBe(1);
  });
  it("rejects truncated structured responses instead of showing raw JSON", async () => {
    const gateway = createGateway({
      fetcher: async (url) =>
        String(url).endsWith("/models")
          ? Response.json(catalog)
          : Response.json({
              choices: [
                {
                  message: { content: '{"summary":"обрыв' },
                  finish_reason: "length",
                },
              ],
            }),
    });
    await expect(gateway.complete(input("coach"), "key")).rejects.toMatchObject(
      { status: 502 },
    );
  });
  it("blocks dangerous roleplay before any external request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const gateway = createGateway({ fetcher });
    await expect(
      gateway.complete(
        {
          ...input(),
          messages: [
            {
              role: "user",
              content: "Он угрожает ударить меня, если я не соглашусь.",
            },
          ],
        },
        "key",
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("uses a safe ending if the model flags real danger", async () => {
    const gateway = createGateway({
      fetcher: async (url) =>
        String(url).endsWith("/models")
          ? Response.json(catalog)
          : Response.json({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      reply: "Неподходящее продолжение",
                      safety: true,
                      end: false,
                    }),
                  },
                },
              ],
            }),
    });
    const result = await gateway.complete(input(), "key");
    expect(result.text).toContain("остановим");
    expect(result.text).not.toContain("Неподходящее");
    expect(result.data).toMatchObject({ safety: true, end: true });
  });
});
