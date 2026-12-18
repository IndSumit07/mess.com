import { currentTags } from "./moveTags.service.js";
import { algorithmVersion, accuracyVersion } from "./classification.service.js";
import { Game, BrilliantMove, Analysis } from "../models/index.js";
// Present the same locally re-scored result on every screen. Leave the
// archived document and its original cache key intact until reanalysis.
export async function previousReviews(userId, ids) {
  const older = new Map();
  if (ids && !ids.length) return older;
  const query = {
    userId,
    $or: [
      { accuracyVersion: { $ne: accuracyVersion } },
      { algorithmVersion: { $ne: algorithmVersion } },
    ],
  };
  if (ids) query.gameId = { $in: ids };
  for await (const record of Analysis.find(query)
    .populate({
      path: "gameId",
      select: "whitePlayer.rating blackPlayer.rating playerColor",
      match: { userId },
    })
    .lean()
    .cursor({ batchSize: 32 })) {
    const game = record.gameId;
    if (!game) continue;
    const review = currentTags({ ...record, gameId: game._id }, game);
    older.set(String(game._id), {
      accuracy: review[game.playerColor + "Accuracy"],
      counts: review.moveClassificationCounts[game.playerColor],
      accuracyVersion,
      algorithmVersion,
    });
  }
  return older;
}
export function updateSummary(row, older) {
  const result = older.get(String(row._id));
  if (row.summary && result) Object.assign(row.summary, result);
  return row;
}
export const statCache = new Map();
function group() {
  return {
    games: 0,
    win: 0,
    loss: 0,
    draw: 0,
    analyzed: 0,
    quality: {},
    points: 0,
    cp: 0,
    cpGames: 0,
  };
}
function add(g, row) {
  g.games++;
  g[row.result]++;
  if (row.summary?.accuracy != null) {
    g.analyzed++;
    g.points += row.summary.accuracy;
    if (row.summary.acpl != null) {
      g.cp += row.summary.acpl;
      g.cpGames++;
    }
    for (const [k, v] of Object.entries(row.summary.counts || {}))
      g.quality[k] = (g.quality[k] || 0) + v;
  }
  return g;
}
function format(g) {
  const { points, cp, cpGames, ...rest } = g;
  return {
    ...rest,
    winRate: g.games ? Math.round((1000 * g.win) / g.games) / 10 : null,
    accuracy: g.analyzed ? Math.round((points * 10) / g.analyzed) / 10 : null,
    acpl: cpGames ? Math.round((cp * 10) / cpGames) / 10 : null,
  };
}
function groups() {
  const map = new Map();
  return {
    get(key) {
      if (!map.has(key)) map.set(key, { name: key, ...group() });
      return map.get(key);
    },
    list() {
      return Array.from(map.values(), format);
    },
  };
}
export async function stats(userId, range = "all", prefix = [], opening) {
  const start = new Date();
  if (range === "year") start.setUTCMonth(0, 1);
  else if (range !== "all")
    start.setUTCDate(start.getUTCDate() - Number(range) + 1);
  start.setUTCHours(0, 0, 0, 0);
  const filter = {
    userId,
    rules: "chess",
    ...(range === "all" ? {} : { endTime: { $gte: start } }),
    ...(opening ? { opening } : {}),
  };
  prefix.forEach((san, i) => (filter["openingMoves." + i] = san));
  const total = group(),
    controls = groups(),
    colors = groups(),
    days = groups(),
    months = groups(),
    opponents = groups(),
    lengths = groups(),
    openings = groups(),
    next = groups();
  let streak = 0,
    longest = 0,
    current = 0;
  const cursor = Game.find(
    filter,
    "endTime result playerColor timeClass playerRating opponentRating opening eco summary moveCount rated openingMoves",
  )
    .sort({ endTime: 1, _id: 1 })
    .lean()
    .cursor();
  const older = await previousReviews(userId);
  for await (const row of cursor) {
    updateSummary(row, older);
    const date = row.endTime.toISOString().slice(0, 10),
      m = date.slice(0, 7);
    add(total, row);
    const control = add(controls.get(row.timeClass), row),
      day = add(days.get(date), row);
    if (row.rated && row.playerRating) {
      control.first ??= row.playerRating;
      control.last = row.playerRating;
      control.ratedGames = (control.ratedGames || 0) + 1;
      day[row.timeClass] = row.playerRating;
    }
    add(months.get(m), row);
    add(colors.get(row.playerColor), row);
    if (row.opponentRating && row.playerRating)
      add(
        opponents.get(
          row.opponentRating === row.playerRating
            ? "Equal"
            : row.opponentRating > row.playerRating
              ? "Higher"
              : "Lower",
        ),
        row,
      );
    add(
      lengths.get(
        row.moveCount <= 20
          ? "1–20"
          : row.moveCount <= 40
            ? "21–40"
            : row.moveCount <= 60
              ? "41–60"
              : "61+",
      ),
      row,
    );
    const op = add(openings.get(row.opening || "Unclassified"), row);
    op.eco ??= row.eco;
    op.sides ??= {};
    add((op.sides[row.playerColor] ??= group()), row);
    op.variations ??= {};
    const line = row.openingMoves.slice(0, 8).join(" ");
    if (line) op.variations[line] = (op.variations[line] || 0) + 1;
    const san = row.openingMoves[prefix.length];
    if (san) add(next.get(san), row);
    streak = row.result === "win" ? streak + 1 : 0;
    longest = Math.max(streak, longest);
    current = streak;
  }
  const byCount = (a, b) => b.games - a.games;
  const sorted = openings
    .list()
    .sort(byCount)
    .map((o) => ({
      ...o,
      sides: Object.fromEntries(
        Object.entries(o.sides).map(([k, v]) => [k, format(v)]),
      ),
      variations: Object.entries(o.variations)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3),
    }));
  const [imported, brilliant, lastAnalysis] = await Promise.all([
    Game.countDocuments({ userId }),
    BrilliantMove.countDocuments({
      userId,
      ...(filter.endTime ? { gameDate: filter.endTime } : {}),
    }),
    Analysis.findOne({ userId }, "gameId").sort({ analyzedAt: -1 }).lean(),
  ]);
  return {
    total: format(total),
    imported,
    brilliant,
    lastAnalysis,
    current,
    longest,
    controls: controls.list(),
    colors: colors.list(),
    days: days.list(),
    months: months.list(),
    opponents: opponents.list(),
    lengths: lengths.list(),
    openings: sorted,
    next: next.list().sort(byCount),
  };
}
