import { describe, expect, it, vi } from "vitest";
import { nativeFetch } from "../../src/lib/native-fetch";
describe("native network cancellation", () => {
  it("does not start an already cancelled request", async () => {
    const bridge = { request: vi.fn(), cancelRequest: vi.fn() };
    const control = new AbortController();
    control.abort();
    await expect(
      nativeFetch(bridge)("https://openrouter.ai/api/v1/models", {
        signal: control.signal,
      }),
    ).rejects.toThrow();
    expect(bridge.request).not.toHaveBeenCalled();
  });
  it("cancels the matching native connection immediately and ignores its late response", async () => {
    let finish!: (value: any) => void;
    const bridge = {
      request: vi.fn(
        (_options: { requestId: string }) =>
          new Promise<any>((resolve) => {
            finish = resolve;
          }),
      ),
      cancelRequest: vi.fn(async () => {}),
    };
    const control = new AbortController();
    const pending = nativeFetch(bridge)(
      "https://openrouter.ai/api/v1/chat/completions",
      { body: "{}", signal: control.signal },
    );
    const rejected = expect(pending).rejects.toThrow();
    control.abort();
    await rejected;
    expect(bridge.cancelRequest).toHaveBeenCalledWith({
      requestId: bridge.request.mock.calls[0][0].requestId,
    });
    finish({ status: 200, body: "{}" });
  });
  it("honours the gateway timeout signal", async () => {
    const bridge = {
      request: vi.fn(() => new Promise<any>(() => {})),
      cancelRequest: vi.fn(async () => {}),
    };
    await expect(
      nativeFetch(bridge)("https://openrouter.ai/api/v1/models", {
        signal: AbortSignal.timeout(10),
      }),
    ).rejects.toThrow();
    expect(bridge.cancelRequest).toHaveBeenCalledTimes(1);
  });
});
