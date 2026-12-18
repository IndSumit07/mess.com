import { accuracyInputs, accuracyProfile } from "./accuracySearch.js";
import { moveAccuracy } from "./accuracy.js";
import {
  Analysis,
  AnalysisJob,
  Game,
  BrilliantMove,
  User,
} from "../models/index.js";
import { engine } from "../engine/stockfish.manager.js";
import { configure } from "../engine/engine.config.js";
import { parseGame, uci } from "../utils/chess.js";
import {
  summarize,
  algorithmVersion,
  accuracyVersion,
} from "./classification.service.js";
import { statCache } from "./statistics.service.js";
import { send } from "../sockets/index.js";
import { fail } from "../config/index.js";
import { comparison, moveRow, ratingFor } from "./moveTags.service.js";
const cacheKey = (s, version = engine.version) =>
  JSON.stringify([
    version,
    algorithmVersion,
    accuracyVersion,
    accuracyProfile,
    configure(s),
  ]);
let current,
  busy = false,
  stopping = false;
export function shutdown() {
  stopping = true;
  current?.controller.abort();
  engine.close();
}
export async function enqueue(userId, gameId, patch, room, force = false) {
  const game = await Game.findOne(
    { _id: gameId, userId },
    "analysisStatus",
  ).lean();
  if (!game || game.analysisStatus === "unsupported")
    fail("Select a completed standard chess game with PGN");
  const user = await User.findById(userId);
  const analysisSettings = {
    ...configure(user.preferences?.engine, patch),
    multiPV: 1,
  };
  const active = await AnalysisJob.findOne(
    { userId, gameId, active: true },
    "-sessionKey -partial",
  ).lean();
  if (active) return active;
  const cached = await Analysis.findOne(
    { gameId, userId },
    "cacheKey engineVersion settings",
  ).lean();
  if (!force && cached && !engine.version) await engine.ready();
  if (!force && cached && cached.cacheKey === cacheKey(analysisSettings))
    return { gameId, status: "completed", cached: true };
  const job = await AnalysisJob.create({
    userId,
    gameId,
    analysisSettings,
    status: "queued",
    active: true,
    completedMoves: 0,
    progress: 0,
    sessionKey: room,
  });
  await Game.updateOne({ _id: gameId }, { $set: { analysisStatus: "queued" } });
  kick();
  return { _id: job._id, gameId, status: "queued" };
}
function emit(job, event, extra = {}) {
  send(job.sessionKey, "analysis:" + event, {
    jobId: job._id,
    gameId: job.gameId,
    completedMoves: job.completedMoves,
    totalMoves: job.totalMoves,
    progress: job.progress,
    ...extra,
  });
}
async function run(job, signal) {
  const { userId, gameId } = job,
    settings = configure(job.analysisSettings),
    filter = { userId, gameId };
  const game = await Game.findOne(
    { _id: gameId, userId },
    "pgn playerColor whitePlayer.rating blackPlayer.rating",
  ).lean();
  const parsed = parseGame(game.pgn);
  const { moves, start } = parsed;
  if (!moves.length) fail("No moves to analyze");
  await engine.ready();
  signal.throwIfAborted();
  if (
    job.version !== engine.version ||
    job.accuracyVersion !== accuracyVersion ||
    job.algorithmVersion !== algorithmVersion
  ) {
    job.partial = [];
    job.completedMoves = 0;
    job.progress = 0;
  }
  job.version = engine.version;
  job.algorithmVersion = algorithmVersion;
  job.accuracyVersion = accuracyVersion;
  job.analysisSettings = settings;
  job.totalMoves = moves.length;
  await job.save();
  await Game.updateOne(
    { _id: gameId },
    { $set: { analysisStatus: "running" } },
  );
  emit(job, "started");
  const inputs = await accuracyInputs(parsed, signal);
  const history = moves.map(uci);
  const evaluate = async (i) =>
    (
      await engine.search({
        fen: start,
        moves: history.slice(0, i),
        settings,
        signal,
        newGame: i === 0,
        allowClaim: i === moves.length,
      })
    )[0];
  let before = await evaluate(job.completedMoves);
  for (let i = job.completedMoves; i < moves.length; i++) {
    signal.throwIfAborted();
    const m = moves[i],
      after = await evaluate(i + 1);
    if (!before.pv[0]) fail("PGN continues after a terminal position");
    const alternative = await comparison({
      move: m,
      before,
      fen: start,
      moves: history.slice(0, i),
      settings,
      signal,
    });
    const row = moveRow({
      move: m,
      index: i,
      before,
      after,
      settings,
      rating: ratingFor(game, m),
      previous: job.partial.at(-1),
      alternative,
    });
    signal.throwIfAborted();
    const input = inputs[i];
    row.accuracyInput = input;
    row.accuracy = moveAccuracy(
      input.before,
      input.after,
      m.color,
      input.bestUci === row.uci,
      row.forced,
    );
    job.partial.push(row);
    job.completedMoves = i + 1;
    job.progress = Math.floor((100 * (i + 1)) / moves.length);
    await job.save();
    emit(job, "move-completed", { move: row });
    emit(job, "progress");
    before = after;
  }
  signal.throwIfAborted();
  current.finishing = true;
  await saveReview({
    game,
    filter,
    settings,
    rows: job.partial,
    version: engine.version,
  });
  job.status = "completed";
}

export async function saveReview({ game, filter, settings, rows, version }) {
  const { gameId } = filter;
  const summary = summarize(rows);
  const analysis = await Analysis.findOneAndUpdate(
    filter,
    {
      $set: {
        ...summary,
        moveEvaluations: rows,
        engineName: "Stockfish",
        engineVersion: version,
        algorithmVersion,
        accuracyVersion,
        accuracySearch: accuracyProfile,
        depth: settings.depth,
        settings,
        cacheKey: cacheKey(settings, version),
        status: "completed",
        analyzedAt: new Date(),
      },
    },
    { upsert: true, new: true },
  );
  const side = game.playerColor;
  await Game.updateOne(
    { _id: gameId },
    {
      $set: {
        analysisStatus: "completed",
        summary: {
          accuracy: summary[side + "Accuracy"],
          acpl: summary[side + "AverageCentipawnLoss"],
          counts: summary.moveClassificationCounts[side],
          algorithmVersion,
          accuracyVersion,
          depth: settings.depth,
          analyzedAt: analysis.analyzedAt,
        },
      },
    },
  );
  const marks = await BrilliantMove.find(filter).lean();
  for (const mark of marks) {
    const m = rows[mark.plyIndex - 1];
    if (m)
      await BrilliantMove.updateOne(
        { _id: mark._id },
        {
          $set: {
            analysisId: analysis._id,
            evaluation: m.evaluationAfter,
            bestLine: m.bestLine,
          },
        },
      );
  }
  statCache.clear();
  return analysis;
}
async function finish(job) {
  if (job.status !== "completed") {
    const exists = await Analysis.exists({
      userId: job.userId,
      gameId: job.gameId,
    });
    await Game.updateOne(
      { _id: job.gameId },
      { $set: { analysisStatus: exists ? "completed" : job.status } },
    );
  }
  job.active = false;
  job.completedAt = new Date();
  job.partial = [];
  await job.save();
  emit(job, job.status, { message: job.error });
}
export async function cancel(userId, id) {
  const job = await AnalysisJob.findOneAndUpdate(
    { _id: id, userId, status: "queued" },
    { $set: { status: "cancelled" } },
    { new: true },
  );
  if (job) await finish(job);
  else if (
    String(current?.job._id) === id &&
    String(current.job.userId) === userId &&
    !current.finishing
  )
    current.controller.abort();
  else fail("Job has already finished", 409);
}
async function drain() {
  if (busy || stopping) return;
  busy = true;
  try {
    while (!stopping) {
      const job = await AnalysisJob.findOneAndUpdate(
        { status: "queued" },
        { $set: { status: "running" } },
        { sort: { createdAt: 1 }, new: true },
      );
      if (!job) return;
      const controller = new AbortController();
      current = { job, controller };
      try {
        await run(job, controller.signal);
      } catch (e) {
        if (stopping) return;
        job.status = controller.signal.aborted ? "cancelled" : "error";
        job.error = controller.signal.aborted
          ? undefined
          : e.publicMessage || "Analysis failed. Check engine and game PGN.";
      }
      await finish(job);
      current = null;
    }
  } finally {
    busy = false;
  }
}
export function kick() {
  drain().catch(() =>
    console.error("Analysis worker paused. Check MongoDB connectivity."),
  );
}
export async function recover() {
  await AnalysisJob.updateMany(
    { active: true, status: "running" },
    { $set: { status: "queued" } },
  );
  await User.updateMany(
    { "sync.status": { $in: ["started", "progress"] } },
    {
      $set: {
        sync: {
          status: "error",
          message: "Sync interrupted. Sync again to resume.",
        },
      },
    },
  );
  kick();
  setInterval(kick, 15000).unref();
}
