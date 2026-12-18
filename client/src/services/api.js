import axios from "axios";
import { io } from "socket.io-client";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
const endpoint =
  import.meta.env.VITE_SOCKET_URL ||
  (import.meta.env.DEV
    ? location.protocol + "//" + location.hostname + ":5000"
    : location.origin);
export const browserOnly = import.meta.env.VITE_BROWSER_ONLY === "true";
export const socket = io(endpoint, {
  autoConnect: false,
  ...(browserOnly ? { transports: ["polling"], upgrade: false } : {}),
  withCredentials: true,
});
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || endpoint + "/api",
  withCredentials: true,
});
export const client = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 10000, retry: 1, refetchOnWindowFocus: false },
  },
});
export const message = (e) => e.response?.data?.error || e.message;
export function useData(path, params = {}, options = {}) {
  return useQuery({
    queryKey: [path, params],
    queryFn: ({ signal }) =>
      api.get(path, { params, signal }).then((r) => r.data),
    ...options,
  });
}
export const refresh = (...paths) =>
  client.invalidateQueries({
    predicate: (q) =>
      !paths.length || paths.some((p) => q.queryKey[0].startsWith(p)),
  });
export async function act(fn, success) {
  try {
    const result = await fn();
    if (success) toast.success(success);
    return result ?? true;
  } catch (e) {
    toast.error(message(e));
    return false;
  }
}
export const copy = (value) =>
  act(async () => {
    if (navigator.clipboard) await navigator.clipboard.writeText(value);
    else {
      const t = document.createElement("textarea");
      document.body.appendChild(t);
      t.value = value;
      t.select();
      const ok = document.execCommand("copy");
      t.remove();
      if (!ok) throw Error("Copy unavailable");
    }
  }, "Copied");
export function download(name, value) {
  const url = URL.createObjectURL(
    new Blob([value], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const accuracyText = (value) =>
  value == null
    ? "—"
    : value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + "%";
export const fmt = (v, suffix = "") =>
  v == null ? "—" : v.toLocaleString() + suffix;
export const date = (d, time = false) =>
  d
    ? new Date(d).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
      })
    : "Never";
export const score = (l) =>
  l?.mate != null
    ? l.mate === 0
      ? "Mate"
      : "M" + l.mate
    : l?.cp == null
      ? "—"
      : (l.cp > 0 ? "+" : "") + (l.cp / 100).toFixed(2);
export const syncGames = () =>
  act(async () => {
    await api.post("/games/sync");
    refresh("/games/sync", "/auth");
  });
export async function gamePGN(game, save = false) {
  await act(async () => {
    const { data } = await api.get(
      "/games/" + (game.gameId || game._id) + "/pgn",
    );
    if (save) download(game.opponent + ".pgn", data);
    else await copy(data);
  });
}
