import assert from "node:assert/strict";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { DEFAULT_POSITION } from "chess.js";
import { createApp } from "../src/app.js";
import { engine } from "../src/engine/stockfish.manager.js";
import { configure } from "../src/engine/engine.config.js";
import { shutdown } from "../src/services/analysis.service.js";
import { origins } from "../src/config/index.js";
const dbName = "scope_smoke_" + randomUUID().replaceAll("-", "");
await mongoose.connect("mongodb://127.0.0.1:27017/" + dbName, {
  serverSelectionTimeoutMS: 5000,
});
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
const { io, server } = createApp();
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
origins.push(base);
let cookie = "";
async function api(path, body, method = body ? "POST" : "GET") {
  const r = await fetch(base + "/api/" + path, {
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      Origin: base,
    },
    method,
    body: JSON.stringify(body),
  });
  if (r.headers.has("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  const value = await r.json();
  assert.ok(r.ok, path + " " + r.status + " " + value.error);
  return value;
}
async function until(path) {
  for (let i = 0; i < 500; i++) {
    const v = await api(path);
    if (v.status === "completed") return v;
    assert.notEqual(v.status, "error", v.error || v.message);
    await sleep(350);
  }
  throw Error("Timed out: " + path);
}
try {
  const status = await engine.ready();
  console.log(status.version);
  if (status.mode === "run" && status.image === "my-stockfish:19")
    assert.equal(status.version, "Stockfish 19");
  const connectionChanges = [];
  const onStatus = ({ state }) => connectionChanges.push(state);
  engine.on("status", onStatus);
  const originalProcess = engine.proc;
  const ctrl = new AbortController();
  const search = engine.search({
    fen: DEFAULT_POSITION,
    settings: configure({}, { preset: "Custom", depth: 25 }),
    signal: ctrl.signal,
    interactive: true,
    onInfo: () => ctrl.abort(),
  });
  await assert.rejects(search, { name: "AbortError" });
  console.log("Cancelled live search");
  assert.equal((await fetch(base + "/api/games")).status, 401);
  assert.equal(
    (
      await fetch(base + "/api/auth/profile", {
        headers: { Origin: "https://invalid.example" },
      })
    ).status,
    403,
  );
  await api("auth/connect", { username: "chesscom" });
  console.log(await until("games/sync/status"));
  const games = await api("games?sort=moveCount&order=asc&limit=100");
  const g = games.items.find(
    (g) => g.analysisStatus === "pending" && g.moveCount > 3,
  );
  assert.ok(g, "No standard games found");
  await api("games/sync", {});
  await sleep(800);
  assert.equal((await until("games/sync/status")).imported, 0);
  assert.equal((await api("games")).total, games.total);
  console.log("Deduplicated", games.total);
  const settings = {
    preset: "Custom",
    depth: 5,
    timeMs: 1000,
    threads: 2,
    hash: 32,
  };
  const lines = await api("analysis/position", {
    fen: DEFAULT_POSITION,
    requestId: "smoke",
    settings,
  });
  assert.equal(lines.lines.length, 3);
  const line = {
    fen: DEFAULT_POSITION,
    moves: ["e2e4", "e7e5", "g1f3"],
    requestId: "line",
    settings: { ...settings, depth: 12 },
  };
  const { rows } = await api("analysis/tags", line);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].classification, "Book");
  assert.ok(rows.every((r) => r.reason && r.classification));
  const tail = await api("analysis/tags", { ...line, from: 2 });
  assert.deepEqual(tail.rows, rows.slice(2));
  const tactic = await api("analysis/tags", {
    ...line,
    fen: "r4r1k/6pp/7N/q2Q4/8/8/8/7K w - - 0 1",
    moves: ["d5g8", "f8g8", "h6f7"],
  });
  assert.deepEqual(
    tactic.rows.map((r) => r.classification),
    ["Brilliant", "Best", "Best"],
  );
  const mate = await api("analysis/tags", {
    ...line,
    moves: ["f2f3", "e7e5", "g2g4", "d8h4"],
  });
  assert.equal(mate.rows[2].classification, "Blunder");
  assert.equal(mate.rows[3].classification, "Best");
  const path = "analysis/game/" + g._id;
  const job = await api(path, { settings });
  await until("analysis/jobs/" + job._id);
  const { analysis } = await api(path);
  assert.ok(analysis.moveEvaluations.length >= 7);
  assert.ok(
    analysis.moveEvaluations.every((m) => m.reason && m.classification),
  );
  assert.equal(
    Object.values(analysis.moveClassificationCounts)
      .flatMap(Object.values)
      .reduce((a, b) => a + b, 0),
    analysis.moveEvaluations.length,
  );
  assert.equal(analysis.engineVersion, status.version);
  assert.equal((await api(path, { settings })).cached, true);
  const mark = await api("brilliant-moves", {
    gameId: g._id,
    plyIndex: 1,
    title: "Test",
  });
  assert.ok(mark.evaluation);
  assert.equal((await api("brilliant-moves")).total, 1);
  await api("positions", { fen: DEFAULT_POSITION, title: "Start" });
  assert.equal((await api("positions")).total, 1);
  assert.equal((await api("dashboard")).total.analyzed, 1);
  console.log(
    "Saved review, cache, gallery, positions and stats passed",
    analysis.moveEvaluations.length,
    "plies",
  );
  const copy = await api(
    "games/" + g._id + "/bookmark",
    { isBookmarked: true },
    "PATCH",
  );
  assert.equal(copy.isBookmarked, true);
  assert.ok((await api("stats/openings")).next.length);
  await assert.rejects(
    api("brilliant-moves", { gameId: g._id, plyIndex: 1 }),
    /409/,
  );
  await api(
    "brilliant-moves/" + mark._id,
    { notes: "My review", tags: ["Defensive resource"] },
    "PATCH",
  );
  assert.equal(
    (await api("brilliant-moves?tag=Defensive%20resource")).total,
    1,
  );
  await api("brilliant-moves/" + mark._id, undefined, "DELETE");
  assert.equal((await api("brilliant-moves")).total, 0);
  const slow = await api(path, {
    force: true,
    settings: { ...settings, depth: 22, timeMs: 6000 },
  });
  await sleep(400);
  await api("analysis/jobs/" + slow._id + "/cancel", {});
  for (let i = 0; i < 40; i++) {
    if (!(await api("analysis/jobs/" + slow._id)).active) break;
    await sleep(200);
  }
  assert.equal((await api("analysis/jobs/" + slow._id)).status, "cancelled");
  assert.equal((await api(path)).analysis._id, analysis._id);
  const ids = games.items
    .filter(
      (item) =>
        item.analysisStatus === "pending" &&
        item.moveCount >= 2 &&
        item._id !== g._id,
    )
    .slice(0, 2)
    .map((item) => item._id);
  assert.equal(ids.length, 2);
  const { jobs } = await api("analysis/batch", { ids, settings });
  await Promise.all(jobs.map((j) => until("analysis/jobs/" + j._id)));
  assert.equal((await api("dashboard")).total.analyzed, 3);
  assert.equal(engine.proc, originalProcess);
  assert.deepEqual(
    connectionChanges,
    [],
    "Searches must not change connection health",
  );
  assert.equal((await api("engine/status")).state, "ready");
  await api("engine/restart", {});
  assert.deepEqual(connectionChanges, ["offline", "connecting", "ready"]);
  engine.off("status", onStatus);
  console.log(
    "Connection stable through searches and cancellations. Restart detected.",
  );
  await api("analysis/all", { confirm: "DELETE" }, "DELETE");
  assert.equal((await api("dashboard")).total.analyzed, 0);
  console.log(
    "Session guards, metadata, cancellation recovery, batch and deletion passed",
  );
  await api("auth/logout", {});
  assert.equal((await api("auth/profile")).profile, null);
} finally {
  shutdown();
  io.close();
  server.closeAllConnections();
  if (mongoose.connection.name === dbName)
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
