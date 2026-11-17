import { useEffect, useRef, useState } from "react";

/** One foreground request can update the current rehearsal at a time. */
export function useTurnRequest() {
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  function begin() {
    if (active.current) return undefined;
    const token = new AbortController();
    active.current = token;
    setBusy(true);
    return token;
  }
  function finish(token: AbortController) {
    if (active.current !== token) return;
    active.current = null;
    setBusy(false);
  }

  return { active, busy, begin, finish, isCurrent: (token: AbortController) => active.current === token };
}
