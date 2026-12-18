import { useEffect, useState } from "react";
import { browserSearch } from "../services/browserEngine";
import { api, socket, message } from "../services/api";
let sequence = 0;
export function useSearch(enabled, fen, moves, settings, local) {
  const [state, set] = useState({});
  const [attempt, retry] = useState(0);
  const key = JSON.stringify({ fen, moves, settings, enabled, local, attempt });
  useEffect(() => {
    if (!enabled) {
      set({});
      return;
    }
    const controller = new AbortController(),
      requestId = Date.now() + "-" + ++sequence;
    function info(data) {
      if (requestId === data.requestId && !controller.signal.aborted)
        set({ key, lines: data.lines, pending: true });
    }
    if (!local) socket.on("engine:info", info);
    const timer = setTimeout(
      async () => {
        try {
          const lines = local
            ? await browserSearch({
                fen,
                moves,
                settings,
                signal: controller.signal,
                onInfo: (lines) => info({ lines, requestId }),
              })
            : (
                await api.post(
                  "/analysis/position",
                  { fen, moves, settings, requestId },
                  { signal: controller.signal },
                )
              ).data.lines;
          if (!controller.signal.aborted) set({ key, lines });
        } catch (e) {
          if (!controller.signal.aborted) set({ key, error: message(e) });
        }
      },
      local ? 40 : 280,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (!local) socket.off("engine:info", info);
    };
  }, [key]);
  return state.key === key
    ? { ...state, retry: () => retry(attempt + 1) }
    : { pending: enabled };
}
