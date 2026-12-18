import { Game, User, Archive } from "../models/index.js";
import { profile, chesscom } from "./chesscom.service.js";
import { statCache } from "./statistics.service.js";
import { send } from "../sockets/index.js";
import { DEFAULT_POSITION } from "chess.js";
const running = new Set();
function openingName(url) {
  if (!url) return;
  const slug = url.split("/openings/")[1]?.split(/[?#]/)[0];
  if (!slug) return;
  try {
    return decodeURIComponent(slug)
      .replace(/-/g, " ")
      .replace(/\s+\d+\..*$/, "")
      .trim();
  } catch {
    return slug;
  }
}
export function mapGame(g, user) {
  const name = user.normalizedUsername;
  if (
    !g.end_time ||
    !g.url ||
    !g.white ||
    !g.black ||
    !["white", "black"].some((c) => g[c].username?.toLowerCase() === name)
  )
    return;
  const playerColor =
      g.white.username.toLowerCase() === name ? "white" : "black",
    me = g[playerColor],
    other = g[playerColor === "white" ? "black" : "white"];
  const pgn = g.pgn || "",
    tags = Object.fromEntries(
      Array.from(pgn.matchAll(/^\[(\w+) "([^"]*)"\]/gm), (m) => [m[1], m[2]]),
    );
  if (tags.Result === "*") return;
  const moves = pgn
    .replace(/^\[.*$/gm, "")
    .replace(/\{[^}]*\}|\d+\.+|\$\d+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((x) => x && !["1-0", "0-1", "1/2-1/2", "*"].includes(x));
  const start = g.start_time
    ? g.start_time * 1000
    : Date.parse(
        (tags.UTCDate || tags.StartDate || tags.Date || "").replaceAll(
          ".",
          "-",
        ) +
          "T" +
          (tags.UTCTime || tags.StartTime) +
          "Z",
      );
  const delta =
    tags[playerColor === "white" ? "WhiteRatingDiff" : "BlackRatingDiff"];
  if (!URL.canParse(g.url)) return;
  const gameURL = new URL(g.url);
  if (
    gameURL.protocol !== "https:" ||
    !/(^|\.)chess\.com$/.test(gameURL.hostname)
  )
    return;
  return {
    userId: user._id,
    externalGameId: g.uuid || gameURL.pathname,
    chessGameUrl: g.url,
    pgn,
    finalFEN: g.fen,
    initialFEN: tags.FEN || g.initial_setup || DEFAULT_POSITION,
    whitePlayer: g.white,
    blackPlayer: g.black,
    opponent: other.username,
    playerColor,
    playerRating: me.rating,
    ratingChange: /^[+-]?\d+$/.test(delta) ? Number(delta) : undefined,
    opponentRating: other.rating,
    result:
      me.result === "win" ? "win" : other.result === "win" ? "loss" : "draw",
    termination: tags.Termination || me.result,
    timeControl: g.time_control,
    timeClass: g.time_class,
    rated: !!g.rated,
    rules: g.rules,
    opening: tags.Opening || openingName(tags.ECOUrl || g.eco),
    eco: tags.ECO,
    startTime: Number.isFinite(start) ? new Date(start) : undefined,
    endTime: new Date(g.end_time * 1000),
    moveCount: Math.ceil(moves.length / 2),
    openingMoves: moves.slice(0, 40),
    analysisStatus:
      g.rules === "chess" && moves.length ? "pending" : "unsupported",
  };
}
export async function sync(user, room, connected = false) {
  const key = String(user._id);
  if (running.has(key)) return;
  running.add(key);
  const name = user.normalizedUsername;
  let imported = 0,
    processed = 0,
    total = 0;
  async function report(status, message) {
    statCache.clear();
    const sync = { status, message, imported, processed, total };
    await User.updateOne(
      { _id: key },
      {
        $set: {
          sync,
          ...(status === "completed" ? { lastSyncedAt: new Date() } : {}),
        },
      },
    );
    send(room, "sync:" + status, sync);
  }
  try {
    await report("started", "Fetching your game archives…");
    const info = connected ? {} : await profile(name);
    const { data: stats } = await chesscom(name + "/stats");
    const ratings = Object.fromEntries(
      ["bullet", "blitz", "rapid", "daily"].map((c) => [
        c,
        stats["chess_" + c],
      ]),
    );
    await User.updateOne(
      { _id: key },
      { $set: { ...info, ratings, officialStats: stats } },
    );
    const { data } = await chesscom(name + "/games/archives");
    const months = [
      ...new Set(
        data.archives
          .map((a) => a.match(/\d{4}\/(?:0[1-9]|1[0-2])$/)?.[0])
          .filter(Boolean),
      ),
    ]
      .sort()
      .reverse();
    const cache = new Map(
      (await Archive.find({ userId: key }).lean()).map((a) => [a.month, a]),
    );
    const todo = months.filter((m, i) => i < 2 || !cache.has(m));
    total = todo.length;
    for (const month of todo) {
      const result = await chesscom(name + "/games/" + month, cache.get(month));
      if (result) {
        const games = result.data.games
          .map((g) => mapGame(g, user))
          .filter(Boolean)
          .reverse();
        for (let i = 0; i < games.length; i += 300) {
          const batch = games
            .slice(i, i + 300)
            .map((game) => ({
              updateOne: {
                filter: {
                  userId: user._id,
                  externalGameId: game.externalGameId,
                },
                update: { $setOnInsert: game },
                upsert: true,
              },
            }));
          const write = await Game.bulkWrite(batch, { ordered: false });
          imported += write.upsertedCount;
        }
        await Archive.updateOne(
          { userId: key, month },
          { $set: { etag: result.etag, modified: result.modified } },
          { upsert: true },
        );
      }
      processed++;
      await report(
        "progress",
        "Imported " +
          imported +
          " new games · " +
          processed +
          " of " +
          total +
          " archives",
      );
    }
    await report("completed", imported + " new games synchronized.");
  } catch (e) {
    await report(
      "error",
      e.publicMessage || "Synchronization interrupted. Retry to continue.",
    ).catch(() => {});
  } finally {
    running.delete(key);
  }
}
