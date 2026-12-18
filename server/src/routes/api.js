import { storeBrowserReview } from "../services/browserReview.js";
import { tagLine, currentTags } from "../services/moveTags.service.js";
import {
  algorithmVersion,
  accuracyVersion,
} from "../services/classification.service.js";
import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { env, fail, requiresKey, browserOnly } from "../config/index.js";
import {
  User,
  Game,
  Analysis,
  AnalysisJob,
  BrilliantMove,
  SavedPosition,
} from "../models/index.js";
import { profile } from "../services/chesscom.service.js";
import { sync } from "../services/sync.service.js";
import {
  stats,
  statCache,
  previousReviews,
  updateSummary,
} from "../services/statistics.service.js";
import { enqueue, cancel } from "../services/analysis.service.js";
import { sessionKey, send, disconnect } from "../sockets/index.js";
import { engine } from "../engine/stockfish.manager.js";
import { configure, limits } from "../engine/engine.config.js";
import { parseGame, position, uci } from "../utils/chess.js";
import { timingSafeEqual } from "node:crypto";
const api = Router(),
  id = z.string().regex(/^[a-f\d]{24}$/),
  username = z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{2,50}$/, "Enter a valid Chess.com username.");
const one = async (query) => (await query) || fail("Record not found", 404);
const text = z.string().trim().max(120),
  notes = z.string().max(5000),
  pageSchema = z.object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(24),
  });
const matching = (s) =>
  new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
const list = async (
  model,
  filter,
  query,
  sort = { createdAt: -1 },
  fields = "",
) => {
  const { page, limit } = pageSchema.parse(query);
  const [items, total] = await Promise.all([
    model
      .find(filter, fields)
      .sort({ ...sort, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    model.countDocuments(filter),
  ]);
  return { items, total, page, limit };
};
function route(method, path, handler) {
  api[method](path, async (req, res) => {
    const userId = req.session.uid,
      room = sessionKey(req.sessionID);
    const filter = {
      userId,
      ...(req.params.id
        ? {
            _id:
              req.params.id === "all" &&
              req.method === "DELETE" &&
              req.path === "/analysis/all"
                ? "all"
                : id.parse(req.params.id),
          }
        : {}),
    };
    const value = await handler({
      req,
      res,
      userId,
      room,
      filter,
      body: req.body || {},
      q: req.query,
      id: req.params.id,
    });
    if (!res.headersSent) res.json(value ?? { ok: true });
  });
}
const get = (p, h) => route("get", p, h),
  post = (p, h) => route("post", p, h),
  patch = (p, h) => route("patch", p, h),
  del = (p, h) => route("delete", p, h);
api.use(
  "/auth/connect",
  rateLimit({
    windowMs: 60000,
    limit: 15,
    message: { error: "Too many attempts. Wait one minute." },
  }),
);
post("/auth/connect", async ({ req, body, room }) => {
  if (requiresKey(req)) {
    const a = Buffer.from(String(body.accessKey || "")),
      b = Buffer.from(env.LAN_ACCESS_KEY || "");
    if (b.length < 20 || a.length !== b.length || !timingSafeEqual(a, b))
      fail("This device requires your private network access key.", 403);
  }
  const info = await profile(username.parse(body.username).toLowerCase());
  const user = await User.findOneAndUpdate(
    { normalizedUsername: info.normalizedUsername },
    { $set: info },
    { upsert: true, new: true },
  );
  disconnect(room);
  await new Promise((resolve, reject) =>
    req.session.regenerate((e) => (e ? reject(e) : resolve())),
  );
  req.session.uid = String(user._id);
  sync(user, sessionKey(req.sessionID), true);
  return user;
});
get("/auth/profile", async ({ req, userId }) => ({
  profile: userId ? await User.findById(userId).lean() : null,
  remote: requiresKey(req),
}));
post("/auth/logout", async ({ req, room }) => {
  disconnect(room);
  searches.get(room)?.abort();
  tagSearches.get(room)?.abort();
  await new Promise((resolve, reject) =>
    req.session.destroy((e) => (e ? reject(e) : resolve())),
  );
});
api.use((req, res, next) =>
  req.session.uid
    ? next()
    : next(
        Object.assign(Error(), {
          status: 401,
          publicMessage: "Select a profile first.",
        }),
      ),
);

get(["/dashboard", "/stats", "/stats/:section"], async ({ userId, q, req }) => {
  const range = z
    .enum(["7", "30", "90", "year", "all"])
    .default("all")
    .parse(q.range);
  const prefix = z
    .string()
    .max(500)
    .default("")
    .parse(q.moves)
    .split(" ")
    .filter(Boolean);
  if (prefix.length > 40) fail("Opening line exceeds 40 plies");
  const opening = text.optional().parse(q.opening);
  const key = JSON.stringify([userId, range, prefix, opening]);
  let cached = statCache.get(key);
  if (!cached || Date.now() - cached.time > 8000) {
    cached = { time: Date.now(), data: stats(userId, range, prefix, opening) };
    statCache.set(key, cached);
    if (statCache.size > 25) statCache.delete(statCache.keys().next().value);
  }
  let data;
  try {
    data = await cached.data;
  } catch (e) {
    statCache.delete(key);
    throw e;
  }
  switch (req.params.section) {
    case "openings":
      return { openings: data.openings, next: data.next, total: data.total };
    case "ratings":
      return { days: data.days, controls: data.controls };
    case "activity":
      return { days: data.days, months: data.months };
    case "move-quality":
      return data.total.quality;
    case undefined:
      return data;
    default:
      fail("Unknown statistics section", 404);
  }
});
post("/games/sync", async ({ userId, room }) => {
  sync(await User.findById(userId), room);
  return { started: true };
});
get(
  "/games/sync/status",
  async ({ userId }) =>
    (await User.findById(userId)).sync || { status: "idle" },
);
get("/games", async ({ filter, q, userId }) => {
  const fields = [
    "timeClass",
    "result",
    "playerColor",
    "rated",
    "isBookmarked",
    "opening",
    "opponent",
    "analyzed",
    "from",
    "to",
    "search",
    "sort",
    "order",
  ];
  const args = z
    .object(Object.fromEntries(fields.map((k) => [k, text.optional()])))
    .parse(q);
  for (const k of ["timeClass", "result", "playerColor"])
    if (args[k]) filter[k] = args[k];
  for (const k of ["rated", "isBookmarked"])
    if (args[k]) filter[k] = args[k] === "true";
  if (args.analyzed)
    filter["summary.accuracy"] = { $exists: args.analyzed === "true" };
  for (const k of ["opening", "opponent"])
    if (args[k]) filter[k] = matching(args[k]);
  if (args.search)
    filter.$or = [
      "opponent",
      "opening",
      "eco",
      "whitePlayer.username",
      "blackPlayer.username",
    ].map((k) => ({ [k]: matching(args.search) }));
  if (args.from || args.to) {
    filter.endTime = {};
    if (args.from) filter.endTime.$gte = z.coerce.date().parse(args.from);
    if (args.to)
      filter.endTime.$lte = z.coerce.date().parse(args.to + "T23:59:59.999Z");
  }
  const sort = z
    .enum([
      "endTime",
      "playerRating",
      "opponentRating",
      "moveCount",
      "summary.accuracy",
      "opponent",
    ])
    .default("endTime")
    .parse(args.sort);
  const exclude =
    "-pgn -openingMoves -finalFEN -initialFEN -officialAccuracies";
  const order = args.order === "asc" ? 1 : -1;
  if (sort === "summary.accuracy") {
    const old = await previousReviews(userId);
    if (old.size) {
      // Sort by the recomputed score before paginating, including unreviewed games.
      const { page, limit } = pageSchema.parse(q);
      const sorted = await Game.find(filter, "summary.accuracy").lean();
      for (const row of sorted) updateSummary(row, old);
      sorted.sort(
        (a, b) =>
          order * ((a.summary?.accuracy ?? -1) - (b.summary?.accuracy ?? -1)),
      );
      const ids = sorted
        .slice((page - 1) * limit, page * limit)
        .map((r) => String(r._id));
      const items = await Game.find(
        { userId, _id: { $in: ids } },
        exclude,
      ).lean();
      items.forEach((row) => updateSummary(row, old));
      items.sort(
        (a, b) => ids.indexOf(String(a._id)) - ids.indexOf(String(b._id)),
      );
      return { page, limit, total: sorted.length, items };
    }
  }
  const result = await list(Game, filter, q, { [sort]: order }, exclude);
  const ids = result.items
    .filter(
      (r) =>
        r.summary &&
        (r.summary.accuracyVersion !== accuracyVersion ||
          r.summary.algorithmVersion !== algorithmVersion),
    )
    .map((r) => r._id);
  const old = await previousReviews(userId, ids);
  result.items.forEach((row) => updateSummary(row, old));
  return result;
});
get("/games/:id", async ({ filter, userId }) => {
  const row = await one(Game.findOne(filter, "-officialAccuracies").lean());
  if (
    row.summary &&
    (row.summary.accuracyVersion !== accuracyVersion ||
      row.summary.algorithmVersion !== algorithmVersion)
  )
    updateSummary(row, await previousReviews(userId, [row._id]));
  return row;
});
get("/games/:id/pgn", async ({ filter, res }) =>
  res
    .type("application/x-chess-pgn")
    .send((await one(Game.findOne(filter, "pgn"))).pgn),
);
patch("/games/:id/bookmark", ({ filter, body }) =>
  one(
    Game.findOneAndUpdate(
      filter,
      { $set: { isBookmarked: z.boolean().parse(body.isBookmarked) } },
      { new: true, projection: { officialAccuracies: 0 } },
    ),
  ),
);
api.use((req, res, next) => {
  if (
    browserOnly &&
    req.method === "POST" &&
    (req.path.startsWith("/analysis/") || req.path === "/engine/restart")
  )
    return res
      .status(503)
      .json({ error: "This installation uses browser Stockfish only." });
  next();
});
get("/engine/status", () => engine.status());
get("/engine/settings", async ({ userId }) =>
  configure((await User.findById(userId)).preferences?.engine),
);
patch("/engine/settings", async ({ userId, body }) => {
  const next = configure(
    (await User.findById(userId)).preferences?.engine,
    body,
  );
  await User.updateOne(
    { _id: userId },
    { $set: { "preferences.engine": next } },
  );
  return next;
});
post("/engine/restart", () => engine.ready(true));
const searches = new Map(),
  tagSearches = new Map();
const positionBody = z.object({
  fen: z.string().max(120),
  moves: z
    .array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/))
    .max(1200)
    .default([]),
  settings: limits.partial().optional(),
  requestId: text,
});
post("/analysis/tags", async ({ body, room, res, userId }) => {
  const { fen, moves, settings, requestId, from } = positionBody
    .extend({ from: z.number().int().min(0).default(0) })
    .parse(body);
  const ctrl = new AbortController();
  tagSearches.get(room)?.abort();
  tagSearches.set(room, ctrl);
  res.once("close", () => ctrl.abort());
  try {
    const config = configure(
      (await User.findById(userId)).preferences?.engine,
      settings,
    );
    const rows = await tagLine({
      fen,
      moves,
      from,
      config,
      signal: ctrl.signal,
      onTag: (row) => send(room, "board:tag", { requestId, row }),
    });
    return { requestId, rows };
  } finally {
    if (tagSearches.get(room) === ctrl) tagSearches.delete(room);
  }
});
post("/analysis/position", async ({ body, room, res, userId }) => {
  const { fen, moves, settings, requestId } = positionBody.parse(body);
  const ctrl = new AbortController();
  searches.get(room)?.abort();
  searches.set(room, ctrl);
  res.once("close", () => ctrl.abort());
  try {
    const config = configure(
      (await User.findById(userId)).preferences?.engine,
      settings,
    );
    const lines = await engine.search({
      fen,
      moves,
      settings: config,
      interactive: true,
      signal: ctrl.signal,
      onInfo: (lines) => send(room, "engine:info", { requestId, lines }),
    });
    return { requestId, lines };
  } finally {
    if (searches.get(room) === ctrl) searches.delete(room);
  }
});
if (browserOnly) route("put", "/analysis/game/:id/browser", storeBrowserReview);
post("/analysis/game/:id", ({ userId, id, body, room }) =>
  enqueue(userId, id, body.settings, room, body.force === true),
);
post("/analysis/batch", async ({ userId, body, room }) => {
  const ids = z.array(id).min(1).max(50).parse(body.ids);
  const jobs = [];
  for (const gameId of new Set(ids))
    jobs.push(await enqueue(userId, gameId, body.settings, room));
  return { jobs };
});
async function reviewTags(userId, analysis) {
  if (
    !analysis ||
    (analysis.algorithmVersion === algorithmVersion &&
      analysis.accuracyVersion === accuracyVersion)
  )
    return analysis;
  return currentTags(
    analysis,
    await Game.findOne(
      { _id: analysis.gameId, userId },
      "whitePlayer blackPlayer",
    ).lean(),
  );
}
get("/analysis/game/:id", async ({ userId, id }) => ({
  analysis: await reviewTags(
    userId,
    await Analysis.findOne({ userId, gameId: id }).lean(),
  ),
  job: await AnalysisJob.findOne({ userId, gameId: id }, "-sessionKey")
    .sort({ createdAt: -1 })
    .lean(),
}));
get("/analysis/jobs", ({ filter, q }) =>
  list(
    AnalysisJob,
    { ...filter, ...(q.active === "true" ? { active: true } : {}) },
    q,
    { createdAt: -1 },
    "-partial -sessionKey",
  ),
);
get("/analysis/jobs/:id", ({ filter }) =>
  one(AnalysisJob.findOne(filter, "-sessionKey").lean()),
);
post("/analysis/jobs/:id/cancel", ({ userId, id }) => cancel(userId, id));
get("/analysis/export", async ({ userId, filter, q }) => {
  const page = await list(Analysis, filter, q);
  page.items = await Promise.all(page.items.map((a) => reviewTags(userId, a)));
  return page;
});
del("/analysis/:id", async ({ userId, id, body }) => {
  if (await AnalysisJob.exists({ userId, active: true }))
    fail("Stop running jobs first.", 409);
  const all = id === "all";
  if (all && body.confirm !== "DELETE") fail("Confirmation required");
  const filter = all
    ? { userId }
    : {
        userId,
        gameId: (await one(Analysis.findOne({ userId, _id: id }))).gameId,
      };
  await Analysis.deleteMany(filter);
  await Game.updateMany(
    {
      userId,
      ...(all
        ? { "summary.accuracy": { $exists: true } }
        : { _id: filter.gameId }),
    },
    { $unset: { summary: 1 }, $set: { analysisStatus: "pending" } },
  );
  statCache.clear();
});
const mark = z
  .object({
    title: text,
    notes,
    tags: z.array(z.string().trim().min(1).max(60)).max(15),
  })
  .partial();
// Suggestions are derived from review labels. They never create or change
// a personal bookmark, even when a game is reanalyzed.
get("/brilliant-moves/detected", async ({ userId, q }) => {
  const { page, limit } = pageSchema.parse(q);
  const items = [];
  let total = 0;
  const cursor = Analysis.find({
    userId,
    $or: [
      { algorithmVersion: { $ne: algorithmVersion } },
      { "moveEvaluations.classification": "Brilliant" },
    ],
  })
    .sort({ analyzedAt: -1, _id: 1 })
    .populate({
      path: "gameId",
      select:
        "opponent playerColor endTime whitePlayer.rating blackPlayer.rating",
      match: { userId },
    })
    .lean()
    .cursor({ batchSize: 32 });
  for await (const record of cursor) {
    const game = record.gameId;
    if (!game) continue;
    const review = currentTags({ ...record, gameId: game._id }, game);
    for (const m of review.moveEvaluations) {
      if (m.color !== game.playerColor[0] || m.classification !== "Brilliant")
        continue;
      if (total++ < (page - 1) * limit || items.length >= limit) continue;
      items.push({
        gameId: game._id,
        opponent: game.opponent,
        gameDate: game.endTime,
        plyIndex: m.plyIndex,
        moveNumber: m.moveNumber,
        san: m.san,
        color: m.color,
        reason: m.reason,
      });
    }
  }
  return { page, limit, total, items };
});
post("/brilliant-moves", async ({ userId, body }) => {
  const { gameId, plyIndex } = z
    .object({ gameId: id, plyIndex: z.number().int().min(1) })
    .parse(body);
  const game = await one(Game.findOne({ userId, _id: gameId, rules: "chess" }));
  const m = parseGame(game.pgn).moves[plyIndex - 1];
  if (!m) fail("Select a move in the original game");
  const analysis = await Analysis.findOne({ userId, gameId }).lean(),
    row = analysis?.moveEvaluations[plyIndex - 1];
  const data = {
    ...mark.parse(body),
    userId,
    gameId,
    plyIndex,
    analysisId: analysis?._id,
    fenBefore: m.before,
    fenAfter: m.after,
    color: m.color,
    moveNumber: Number(m.before.split(" ")[5]),
    san: m.san,
    uci: uci(m),
    opponent: game.opponent,
    gameDate: game.endTime,
    opening: game.opening,
    source: "manual",
    evaluation: row?.evaluationAfter,
    bestLine: row?.bestLine,
  };
  statCache.clear();
  return BrilliantMove.create(data);
});
const pos = z.object({
  title: text.min(1),
  notes: notes.optional(),
  fen: z.string().max(120),
  pgn: z.string().max(200000).optional(),
  savedAnalysis: z
    .array(
      z.object({
        depth: z.number(),
        cp: z.number(),
        mate: z.number().optional(),
        san: z.array(text).max(200),
      }),
    )
    .max(5)
    .optional(),
});
function validatePosition(data) {
  position(data.fen);
  if (data.pgn && parseGame(data.pgn).board.fen() !== data.fen)
    fail("PGN and position disagree");
}
post("/positions", ({ body, userId }) => {
  const data = pos.parse(body);
  validatePosition(data);
  return SavedPosition.create({ ...data, userId });
});
for (const [path, model, schema] of [
  ["/positions", SavedPosition, pos],
  ["/brilliant-moves", BrilliantMove, mark],
]) {
  get(path, ({ filter, q }) =>
    list(
      model,
      {
        ...filter,
        ...(model === BrilliantMove && q.gameId
          ? { gameId: id.parse(q.gameId) }
          : {}),
        ...(model === BrilliantMove && q.tag
          ? { tags: text.parse(q.tag) }
          : {}),
      },
      q,
    ),
  );
  get(path + "/:id", ({ filter }) => one(model.findOne(filter)));
  patch(path + "/:id", async ({ filter, body }) => {
    const data = schema.partial().parse(body);
    if (model === SavedPosition)
      validatePosition({
        ...(await one(model.findOne(filter).lean())),
        ...data,
      });
    return one(model.findOneAndUpdate(filter, { $set: data }, { new: true }));
  });
  del(path + "/:id", ({ filter }) => {
    statCache.clear();
    return one(model.findOneAndDelete(filter));
  });
}
export default api;
