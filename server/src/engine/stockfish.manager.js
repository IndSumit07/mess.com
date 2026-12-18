import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { EventEmitter } from "node:events";
import { env, fail, browserOnly } from "../config/index.js";
import { replay, sanLine, terminal } from "../utils/chess.js";
import { EngineQueue } from "./engine.queue.js";
import { parseInfo } from "./uci.parser.js";
import { defaults, limits } from "./engine.config.js";

const image = env.STOCKFISH_IMAGE || "my-stockfish:19";
const preempt = new Error("Interactive search requested");
export class Stockfish extends EventEmitter {
  constructor(nodeProfile = null) {
    super();
    this.nodeProfile = nodeProfile;
  }
  queue = new EngineQueue();
  cache = new Map();
  // Connection health lasts for the UCI session. Per-position work is reported
  // separately by engine:info and the review job's progress events.
  state = "offline";
  version = "";
  status() {
    if (browserOnly)
      return {
        version: "Stockfish 19 Lite",
        mode: "browser",
        state: "browser",
        image: "WebAssembly",
      };
    return {
      state: this.state,
      version: this.version,
      image,
      mode: env.STOCKFISH_CONTAINER ? "exec" : "run",
      reason: this.reason,
      pending: this.queue.pending.length,
    };
  }
  update(state, reason) {
    if (this.state === state && this.reason === reason) return;
    this.state = state;
    this.reason = reason;
    this.emit("status", this.status());
  }
  send(cmd) {
    if (!this.proc?.stdin.writable) throw Error("Stockfish is unavailable");
    this.proc.stdin.write(cmd + "\n");
  }
  exchange(cmd, match, ms = 15000, info) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.dispose("Stockfish timed out");
      }, ms);
      this.waiting = {
        line: (line) => {
          if (match.test(line)) {
            clearTimeout(timer);
            this.waiting = null;
            resolve(line);
          } else info?.(line);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      try {
        this.send(cmd);
      } catch (e) {
        this.dispose(e.message);
      }
    });
  }
  dispose(reason) {
    const p = this.proc;
    this.proc = null;
    this.opts = null;
    this.waiting?.reject(Error(reason));
    this.waiting = null;
    if (p) {
      if (p.stdin.writable) p.stdin.end("stop\nquit\n");
      const t = setTimeout(() => p.kill(), 3000);
      t.unref();
      p.once("exit", () => clearTimeout(t));
    }
    this.update("offline", reason);
  }
  close() {
    this.closed = true;
    this.dispose("Shutting down");
  }
  async boot() {
    if (browserOnly) fail("Server analysis is disabled", 503);
    if (this.closed) throw Error("Shutting down");
    if (this.proc) return;
    this.update("connecting");
    try {
      let args = [
        "run",
        "--rm",
        "-i",
        "--cpus=" + (env.STOCKFISH_CPUS || 8),
        "--memory=" + (env.STOCKFISH_MEMORY || "2g"),
        image,
      ];
      const container = env.STOCKFISH_CONTAINER;
      if (container) {
        const { stdout } = await promisify(execFile)(
          "docker",
          ["inspect", "-f", "{{.State.Running}}", container],
          { timeout: 6000, windowsHide: true },
        );
        if (stdout.trim() !== "true") throw Error("Container is stopped");
        args = ["exec", "-i", container, "/usr/games/stockfish"];
      }
      const p = (this.proc = spawn("docker", args, { windowsHide: true }));
      const dead = () => {
        if (this.proc === p)
          this.dispose(
            "Stockfish exited. Check Docker Desktop and the configured image.",
          );
      };
      p.once("error", dead);
      p.once("exit", dead);
      p.stdin.on("error", dead);
      p.stderr.resume();
      createInterface({ input: p.stdout }).on("line", (line) => {
        if (this.proc !== p) return;
        if (line.startsWith("id name ")) this.version = line.slice(8);
        this.waiting?.line(line);
      });
      await this.exchange("uci", /^uciok/);
      if (this.nodeProfile?.showWdl)
        this.send("setoption name UCI_ShowWDL value true");
      await this.options(this.nodeProfile || defaults);
      this.update("ready");
    } catch (e) {
      this.dispose(
        "Unable to start Stockfish. Check Docker Desktop and engine configuration.",
      );
      fail(this.reason, 503);
    }
  }
  async options(settings) {
    const { threads, hash, multiPV } = settings,
      key = [threads, hash, multiPV].join("/");
    if (this.opts === key) return;
    const previous = this.opts?.split("/").map(Number) || [];
    let index = 0;
    for (const [name, value] of Object.entries({
      Threads: threads,
      Hash: hash,
      MultiPV: multiPV,
    }))
      if (previous[index++] !== value)
        this.send("setoption name " + name + " value " + value);
    await this.exchange("isready", /^readyok/);
    this.opts = key;
  }
  ready(restart = false) {
    return this.queue.add(async () => {
      if (restart) {
        this.dispose("Restarting");
        this.cache.clear();
      }
      await this.boot();
      return this.status();
    }, true);
  }
  async search({
    fen,
    moves = [],
    settings = defaults,
    interactive = false,
    signal,
    onInfo,
    newGame = false,
    allowClaim = true,
    rootMove,
  }) {
    if (!moves.every((m) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)))
      fail("Invalid move sequence");
    const board = replay(fen, moves),
      end = terminal(board, allowClaim);
    if (end) return [{ ...end, depth: 0, pv: [], san: [], multiPV: 1 }];
    const s = this.nodeProfile || limits.parse(settings);
    if (
      rootMove &&
      (!this.nodeProfile || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(rootMove))
    )
      fail("Invalid restricted search");
    const command = this.nodeProfile
      ? "go nodes " + s.nodes + (rootMove ? " searchmoves " + rootMove : "")
      : "go depth " + s.depth + " movetime " + s.timeMs;
    if (interactive) this.interrupt?.();
    let failures = 0;
    while (true) {
      try {
        return await this.queue.add(
          async () => {
            await this.boot();
            signal?.throwIfAborted();
            const key = JSON.stringify([this.version, s, fen, moves, rootMove]);
            if (this.cache.has(key)) return this.cache.get(key);
            await this.options(s);
            if (newGame) {
              this.send("ucinewgame");
              await this.exchange("isready", /^readyok/);
            }
            signal?.throwIfAborted();
            const lines = [],
              base = board.fen();
            let interrupted = false;
            const stop = () => {
              if (this.proc?.stdin.writable) this.send("stop");
            };
            if (!interactive)
              this.interrupt = () => {
                interrupted = true;
                stop();
              };
            signal?.addEventListener("abort", stop, { once: true });
            try {
              this.send(
                "position fen " +
                  fen +
                  (moves.length ? " moves " + moves.join(" ") : ""),
              );
              const best = await this.exchange(
                command,
                /^bestmove /,
                this.nodeProfile ? s.timeoutMs : s.timeMs + 5000,
                (line) => {
                  const parsed = parseInfo(
                    line,
                    board.turn(),
                    !!this.nodeProfile,
                  );
                  if (!parsed) return;
                  lines[parsed.multiPV - 1] = parsed;
                  if (onInfo && parsed.multiPV === s.multiPV)
                    onInfo(
                      lines.filter(Boolean).map((l) => ({
                        ...l,
                        san: sanLine(base, l.pv.slice(0, 12)),
                      })),
                    );
                },
              );
              signal?.throwIfAborted();
              if (interrupted) throw preempt;
              if (!lines[0] || lines[0].pv[0] !== best.split(" ")[1])
                throw Error("Incomplete engine output");
              const result = lines
                .filter(Boolean)
                .map((l) => ({ ...l, san: sanLine(base, l.pv) }));
              this.cache.set(key, result);
              if (this.cache.size > 1500)
                this.cache.delete(this.cache.keys().next().value);
              return result;
            } finally {
              this.interrupt = null;
              signal?.removeEventListener("abort", stop);
            }
          },
          interactive,
          signal,
        );
      } catch (e) {
        signal?.throwIfAborted();
        if (e === preempt) continue;
        if (this.closed || failures++ || e.status)
          fail(
            e.publicMessage ||
              "Stockfish search failed. Check engine diagnostics.",
            503,
          );
      }
    }
  }
}
export const engine = new Stockfish();
