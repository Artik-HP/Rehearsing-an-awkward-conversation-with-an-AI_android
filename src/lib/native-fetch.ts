interface NativeNetwork {
  request(options: {
    path: string;
    body?: string;
    requestId: string;
  }): Promise<{ status: number; body: string; retryAfter?: string }>;
  cancelRequest(options: { requestId: string }): Promise<void>;
}
/** Abort settles the JS caller immediately and disconnects the matching native connection. */
export function nativeFetch(bridge: NativeNetwork): typeof fetch {
  return async (url, options) => {
    const signal = options?.signal;
    signal?.throwIfAborted();
    const requestId = crypto.randomUUID();
    const path = new URL(String(url)).pathname.replace("/api/v1", "");
    const result = await new Promise<
      Awaited<ReturnType<NativeNetwork["request"]>>
    >((resolve, reject) => {
      const abort = () => {
        reject(
          signal?.reason ?? new DOMException("Запрос отменён.", "AbortError"),
        );
        void bridge.cancelRequest({ requestId }).catch(() => undefined);
      };
      signal?.addEventListener("abort", abort, { once: true });
      bridge
        .request({
          path,
          requestId,
          ...(options?.body ? { body: String(options.body) } : {}),
        })
        .then(resolve, reject)
        .finally(() => signal?.removeEventListener("abort", abort));
      if (signal?.aborted) abort();
    });
    return new Response(result.body, {
      status: result.status,
      headers: {
        "content-type": "application/json",
        ...(result.retryAfter ? { "retry-after": result.retryAfter } : {}),
      },
    });
  };
}
