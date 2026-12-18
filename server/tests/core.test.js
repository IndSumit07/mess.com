import test from "node:test";
import assert from "node:assert/strict";
import {
  parseGame,
  position,
  replay,
  terminal,
  sanLine,
  uci,
} from "../src/utils/chess.js";
import { parseInfo } from "../src/engine/uci.parser.js";
import { EngineQueue } from "../src/engine/engine.queue.js";
import { classify, summarize } from "../src/services/classification.service.js";
import { mapGame } from "../src/services/sync.service.js";
import { request } from "../src/services/chesscom.service.js";
import { configure } from "../src/engine/engine.config.js";

test("PGN preserves clocks, move history and checkmate", () => {
  const { moves, start } = parseGame(
    "1. f3 {[%clk 0:04:59]} e5 2. g4 Qh4# 0-1",
  );
  assert.deepEqual(sanLine(start, moves.map(uci)), ["f3", "e5", "g4", "Qh4#"]);
  assert.equal(terminal(replay(start, moves.map(uci))).cp, -10000);
  assert.throws(() => parseGame("1. e5"));
  assert.throws(() => position(start + "\nquit"));
  assert.throws(() => position("8/8/8/8/3k4/3K4/8/8 w - - 0 1"));
});
test("promotion, repetition and draw", () => {
  assert.deepEqual(sanLine("7k/P7/8/8/8/8/8/K7 w - - 0 1", ["a7a8q"]), [
    "a8=Q+",
  ]);
  assert.equal(
    terminal(parseGame("1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8").board).cp,
    0,
  );
});
test("UCI line normalization and bounds", () => {
  const l = parseInfo(
    "info depth 12 multipv 2 score cp 31 nodes 356 nps 788 pv b8c6 g1f3",
    "b",
  );
  assert.deepEqual(l, {
    cp: -31,
    depth: 12,
    nodes: 356,
    nps: 788,
    multiPV: 2,
    pv: ["b8c6", "g1f3"],
  });
  assert.equal(parseInfo("info depth 5 score mate -3 pv a2a3", "b").mate, 3);
  assert.equal(parseInfo("info score cp 50 upperbound pv a2a3"), undefined);
  assert.equal(parseInfo("info string hello"), undefined);
});
test("mover-relative scoring, thresholds, forced lines, mate transitions", () => {
  const row = (v, side = "w") =>
    classify({ cp: 0 }, { cp: v }, side, false, false);
  assert.deepEqual(
    [0, -15, -16, -49, -50, -99, -100, -199, -200].map(
      (v) => row(v).classification,
    ),
    [
      "Excellent",
      "Excellent",
      "Good",
      "Good",
      "Inaccuracy",
      "Inaccuracy",
      "Mistake",
      "Mistake",
      "Blunder",
    ],
  );
  assert.equal(row(220, "b").classification, "Blunder");
  assert.equal(
    classify({ cp: 0 }, { cp: -9998, mate: -2 }, "w", false, false)
      .classification,
    "Blunder",
  );
  assert.equal(
    classify({ cp: 90 }, { cp: -50 }, "w", true, true).accuracy,
    100,
  );
  assert.equal(
    summarize([
      {
        ...row(0),
        color: "w",
        evaluationBefore: { cp: 0 },
        evaluationAfter: { cp: 0 },
        bestUci: "e2e4",
        uci: "e2e4",
      },
    ]).whiteAccuracy,
    100,
  );
  assert.throws(() => configure({}, { threads: 50 }));
});
test("archive synchronization respects backoff and validators", async () => {
  let calls = 0,
    ms;
  const response = await request(
    "example",
    { etag: "abc", modified: "date" },
    async (url, { headers }) => {
      assert.equal(headers["If-None-Match"], "abc");
      assert.equal(headers["If-Modified-Since"], "date");
      return ++calls === 1
        ? new Response(null, { status: 429, headers: { "Retry-After": "2" } })
        : new Response(null, { status: 304 });
    },
    async (t) => {
      ms = t;
    },
  );
  assert.equal(ms, 2000);
  assert.equal(response, null);
  const fixture = {
    url: "https://www.chess.com/game/live/1",
    end_time: 500,
    accuracies: { white: 99, black: 1 },
    white: { username: "A", result: "win" },
    black: { username: "B", result: "resigned" },
    rules: "chess",
    pgn: "1. e4 e5 2. Nf3 1-0",
  };
  const mapped = mapGame(fixture, { normalizedUsername: "b" });
  assert.equal(mapped.result, "loss");
  assert.equal("officialAccuracies" in mapped, false);
  assert.equal(mapped.moveCount, 2);
  assert.equal(
    mapped.externalGameId,
    mapGame(fixture, { normalizedUsername: "b" }).externalGameId,
  );
  assert.equal(
    mapGame({ ...fixture, rules: "chess960" }, { normalizedUsername: "b" })
      .analysisStatus,
    "unsupported",
  );
});
test("cancelled engine jobs never execute and interactive work takes priority", async () => {
  const q = new EngineQueue(),
    ctrl = new AbortController(),
    order = [];
  let release;
  const running = q.add(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const bulk = q.add(() => order.push(2));
  const stopped = q.add(() => order.push(3), true, ctrl.signal);
  const live = q.add(() => order.push(1), true);
  ctrl.abort();
  release();
  await assert.rejects(stopped, { name: "AbortError" });
  await Promise.all([running, bulk, live]);
  assert.deepEqual(order, [1, 2]);
});
