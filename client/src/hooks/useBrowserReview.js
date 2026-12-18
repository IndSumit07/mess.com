import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { api, client, refresh, message } from "../services/api";

export function useBrowserReview(id) {
  const active = useRef(null),
    pending = useRef(null);
  const [state, set] = useState({});
  useEffect(() => () => active.current?.abort(), []);
  async function run(game, settings, onSaved) {
    if (active.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    try {
      if (!pending.current) {
        set({ stage: "Starting Stockfish", percent: 0 });
        const { reviewGame } = await import("../services/browserReview");
        pending.current = await reviewGame(
          game,
          {
            depth: settings.depth ?? 18,
            timeMs: Math.min(settings.timeMs ?? 1500, 1500),
            multiPV: 1,
          },
          signal,
          set,
        );
      }
      signal.throwIfAborted();
      set({ stage: "Saving review", percent: 100 });
      const path = "/analysis/game/" + id;
      const { data } = await api.put(path + "/browser", pending.current, {
        signal,
      });
      pending.current = null;
      client.setQueryData([path, {}], { analysis: data, job: null });
      refresh(
        "/analysis",
        "/games",
        "/dashboard",
        "/stats",
        "/brilliant",
        "/openings",
      );
      set({});
      onSaved();
      toast.success("Game review ready");
    } catch (err) {
      set(
        signal.aborted
          ? {}
          : { error: message(err), retrySave: !!pending.current },
      );
    } finally {
      active.current = null;
    }
  }
  return { ...state, run, stop: () => active.current?.abort() };
}
