import { useEffect, useState } from "react";
import { api, socket, message } from "../services/api";

// Keep only the evaluated prefix shared by this variation and the last one.
// Moving the cursor or flipping the board does not launch a new request.
export function useLineTags(fen, moves, start, settings, live, local) {
  const context = JSON.stringify([local, fen, settings, moves.slice(0, start)]);
  const lineKey = JSON.stringify([context, moves]);
  const [manual, request] = useState(null);
  const [state, update] = useState({});
  const rows = [];
  if (state.context === context) {
    for (const row of state.rows) {
      if (row.uci !== moves[start + rows.length]) break;
      rows.push(row);
    }
  }
  const enabled = !!settings && (live || manual?.lineKey === lineKey);
  const from = start + rows.length;
  const error = state.lineKey === lineKey && state.error;
  useEffect(() => {
    if (!enabled || from >= moves.length) return;
    const controller = new AbortController(),
      requestId = Date.now() + "-" + Math.random().toString(36).slice(2);
    const buffer = [...rows];
    const publish = (error = null) => {
      if (!controller.signal.aborted)
        update({ context, lineKey, rows: [...buffer], error });
    };
    function progress(event) {
      if (
        event.requestId !== requestId ||
        event.row.plyIndex !== start + buffer.length + 1
      )
        return;
      buffer.push(event.row);
      publish();
    }
    if (!local) socket.on("board:tag", progress);
    const timer = setTimeout(async () => {
      publish();
      try {
        if (local) {
          const { browserTags } = await import("../services/browserTags");
          await browserTags({
            fen,
            moves,
            from,
            settings,
            signal: controller.signal,
            onTag: (row) => progress({ row, requestId }),
          });
          return;
        }
        const { data } = await api.post(
          "/analysis/tags",
          { fen, moves, from, settings, requestId },
          { signal: controller.signal },
        );
        if (!controller.signal.aborted)
          update({ context, lineKey, rows: [...rows, ...data.rows] });
      } catch (e) {
        publish(message(e));
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (!local) socket.off("board:tag", progress);
    };
  }, [lineKey, enabled, manual]);
  return {
    rowAt: (i) => rows[i - start],
    from,
    pending: enabled && from < moves.length && !error,
    error,
    run: () => request({ lineKey }),
  };
}
