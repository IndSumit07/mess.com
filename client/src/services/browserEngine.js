import { Chess } from "chess.js";
import { parseInfo, sanLine, terminal } from "../../../shared/position.mjs";

export const stockfishScript = "/stockfish-19.0.2/stockfish-19-lite-single.js";
const cache = new Map();
const queue = [];
let worker, ready, active, watchdog, idle;
function terminate() {
  clearTimeout(watchdog);
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
  ready = false;
}
function fail() {
  terminate();
  const error = Error("Stockfish Lite couldn’t run. Please retry.");
  active?.reject(error);
  active = null;
  for (const request of queue.splice(0)) request.reject(error);
}
function boot() {
  try {
    const instance = new Worker(stockfishScript, { name: "Stockfish 19 Lite" });
    worker = instance;
    watchdog = setTimeout(fail, 20000);
    worker.onerror = (event) => {
      event.preventDefault();
      if (worker === instance) fail();
    };
    worker.onmessage = ({ data }) => {
      if (worker !== instance || typeof data !== "string") return;
      for (const line of data.split(/\r?\n/)) {
        if (line === "uciok") {
          worker.postMessage("setoption name Hash value 16");
          worker.postMessage("isready");
        } else if (line === "readyok") {
          clearTimeout(watchdog);
          ready = true;
          pump();
        } else if (active && line.startsWith("info ")) {
          active.info(line);
        } else if (active && line.startsWith("bestmove ")) {
          clearTimeout(watchdog);
          const done = active;
          active = null;
          done.finish(line.split(" ")[1]);
          pump();
        }
      }
    };
    worker.postMessage("uci");
  } catch {
    fail();
  }
}

// UCI has no request IDs. Drain bestmove even on cancellation before
// sending a new position. Live queries take priority over queued tags.
function pump() {
  if (active) return;
  clearTimeout(idle);
  while (queue[0]?.signal.aborted) queue.shift();
  if (!queue.length) {
    idle = setTimeout(terminate, 60000);
    return;
  }
  if (!worker) return boot();
  if (!ready) return;
  active = queue.shift();
  watchdog = setTimeout(fail, 6000);
  worker.postMessage("setoption name MultiPV value " + active.count);
  worker.postMessage(active.position);
  worker.postMessage("go depth " + active.depth + " movetime " + active.time);
}

export function browserSearch({
  fen,
  moves,
  settings,
  signal,
  onInfo,
  quick = false,
  allowClaim = true,
  board,
}) {
  signal.throwIfAborted();
  const depth = Math.max(1, Math.min(settings.depth ?? 18, quick ? 12 : 26));
  const time = Math.min(settings.timeMs ?? 750, quick ? 200 : 750);
  const count = quick ? 2 : Math.min(5, Math.max(1, settings.multiPV ?? 3));
  if (!board) {
    board = new Chess(fen);
    for (const move of moves) board.move(move);
  }
  const end = terminal(board, allowClaim);
  if (end)
    return Promise.resolve([{ ...end, depth: 0, san: [], pv: [], multiPV: 1 }]);
  // Resolve claimable draws first so other positions can reuse tag searches
  // when another move is added to a previously complete variation.
  const key = JSON.stringify([fen, moves, depth, time, count]);
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  const root = board.fen(),
    turn = board.turn();
  const expected = Math.min(board.moves().length, count);
  const position =
    "position fen " +
    new Chess(fen).fen() +
    (moves.length ? " moves " + moves.join(" ") : "");
  let lines = [],
    iteration = [];
  const candidates = new Map();
  const format = () =>
    lines
      .filter(Boolean)
      .map((line) => ({ ...line, san: sanLine(root, line.pv.slice(0, 14)) }));
  let last = -Infinity,
    abort;
  return new Promise((resolve, reject) => {
    const request = {
      position,
      depth,
      count,
      time,
      signal,
      reject,
      info(text) {
        if (signal.aborted) return;
        const line = parseInfo(text, turn);
        if (!line) return;
        candidates.set(line.pv[0], line);
        if (line.multiPV === 1) iteration = [];
        iteration[line.multiPV - 1] = line;
        if (
          line.multiPV === expected &&
          iteration.filter(Boolean).length === expected
        )
          lines = [...iteration];
        if (
          onInfo &&
          line.multiPV === expected &&
          performance.now() - last > 90
        ) {
          last = performance.now();
          onInfo(format());
        }
      },
      finish(best) {
        if (signal.aborted) return;
        // A timed search can stop after reporting only the new first choice.
        // Keep distinct alternatives from the most recent complete iteration.
        const first = candidates.get(best);
        if (first) {
          const ordered = new Map();
          for (const line of [
            first,
            ...lines,
            ...iteration,
            ...candidates.values(),
          ]) {
            if (line && !ordered.has(line.pv[0])) ordered.set(line.pv[0], line);
            if (ordered.size === expected) break;
          }
          lines = Array.from(ordered.values(), (line, i) => ({
            ...line,
            multiPV: i + 1,
          }));
        }
        const result = format().filter((line) => line.san.length);
        if (!result.length || result[0].pv[0] !== best) {
          reject(Error("Incomplete Stockfish Lite result. Retry analysis."));
          return;
        }
        cache.set(key, result);
        if (cache.size > 160) cache.delete(cache.keys().next().value);
        resolve(result);
      },
    };
    abort = () => {
      if (active === request) worker.postMessage("stop");
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    if (quick) queue.push(request);
    else queue.unshift(request);
    pump();
  }).finally(() => signal.removeEventListener("abort", abort));
}
