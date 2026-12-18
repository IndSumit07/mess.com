import { Chess } from "chess.js";
import { accuracyProfile, compareMove } from "../../../shared/review.mjs";
import { parseInfo, terminal } from "../../../shared/position.mjs";
import { stockfishScript } from "./browserEngine";
import { isBook } from "./browserTags";

// Isolate each pass from interactive searches, cached positions and previous games.
// Review searches are serial. Cancellation terminates the worker immediately.
async function withEngine(signal, scoring, work) {
  signal.throwIfAborted();
  const worker = new Worker(stockfishScript, {
    name: scoring ? "Lite accuracy" : "Lite move grading",
  });
  const send = (text) => worker.postMessage(text);
  function exchange(command, prefix, info) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      function finish(error, line) {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        worker.onmessage = worker.onerror = null;
        if (error) reject(error);
        else resolve(line);
      }
      const abort = () => finish(signal.reason);
      const timer = setTimeout(
        () => finish(Error("Stockfish Lite timed out. Retry the review.")),
        accuracyProfile.timeoutMs,
      );
      signal.addEventListener("abort", abort, { once: true });
      worker.onerror = () =>
        finish(
          Error("Stockfish Lite couldn't run. Close other tabs and retry."),
        );
      worker.onmessage = ({ data }) => {
        if (typeof data !== "string") return;
        for (const line of data.split(/\r?\n/)) {
          if (line.startsWith(prefix)) return finish(null, line);
          if (line.startsWith("info ")) info?.(line);
        }
      };
      send(command);
    });
  }
  try {
    await exchange("uci", "uciok");
    if (scoring && accuracyProfile.showWdl)
      send("setoption name UCI_ShowWDL value true");
    send("setoption name Hash value " + (scoring ? accuracyProfile.hash : 16));
    send("setoption name MultiPV value 1");
    await exchange("isready", "readyok");
    send("ucinewgame");
    await exchange("isready", "readyok");
    let count = 1;
    return await work(async (position, turn, settings, rootMove) => {
      const desired = settings.multiPV;
      if (desired !== count) {
        count = desired;
        send("setoption name MultiPV value " + count);
        await exchange("isready", "readyok");
      }
      const lines = [];
      send(position);
      const command = scoring
        ? "go nodes " +
          accuracyProfile.nodes +
          (rootMove ? " searchmoves " + rootMove : "")
        : "go depth " + settings.depth + " movetime " + settings.timeMs;
      const result = await exchange(command, "bestmove ", (text) => {
        const line = parseInfo(text, turn, scoring);
        if (line) lines[line.multiPV - 1] = line;
      });
      const best = result.split(" ")[1];
      if (
        !lines[0] ||
        lines[0].pv[0] !== best ||
        (rootMove && best !== rootMove)
      )
        throw Error("Incomplete Stockfish Lite result. Retry the review.");
      return lines;
    });
  } finally {
    worker.terminate();
  }
}

function pack({ cp, mate, depth, nodes, pv }, length) {
  return { cp, mate, depth, nodes, pv: pv.slice(0, length) };
}

export async function reviewGame(base, settings, signal, progress) {
  const { start, moves, headers } = base;
  if (!moves.length) throw Error("This game has no moves.");
  const alternatives = [];
  const pass = (scoring) =>
    withEngine(signal, scoring, async (search) => {
      const board = new Chess(start);
      let position = "position fen " + board.fen();
      const results = [];
      for (let i = 0; i <= moves.length; i++) {
        signal.throwIfAborted();
        const last = i === moves.length;
        const turn = board.turn();
        const end = terminal(
          board,
          last && (!scoring || headers.Result === "1/2-1/2"),
        );
        if (end && !last)
          throw Error("Game continues past the final position.");
        const before = end
          ? { ...end, pv: [], nodes: 0, depth: 0 }
          : (
              await search(position, turn, scoring ? accuracyProfile : settings)
            )[0];
        results.push(pack(before, scoring ? 1 : 24));
        if (last) break;
        const move = board.move(moves[i]);
        if (scoring) {
          // Preserve the fitted run's hash priming, even for the best move.
          await search(position, turn, accuracyProfile, move.lan);
        } else {
          const other = await compareMove({
            move,
            before,
            settings,
            isBook,
            search: (options) => search(position, turn, options),
          });
          alternatives.push(other ? pack(other, 1) : null);
        }
        position += (i === 0 ? " moves " : " ") + move.lan;
        progress({
          stage: scoring ? "Accuracy" : "Move tags",
          done: i + 1,
          total: moves.length,
          percent: Math.floor(
            (scoring ? 0 : 50) + (50 * (i + 1)) / (moves.length + 1),
          ),
        });
      }
      return results;
    });
  const scores = await pass(true);
  const tags = await pass(false);
  return {
    start,
    moves,
    depth: settings.depth,
    timeMs: settings.timeMs,
    scores,
    tags,
    alternatives,
  };
}
