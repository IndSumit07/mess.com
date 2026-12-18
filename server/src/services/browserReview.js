import { z } from "zod";

import { Game, User } from "../models/index.js";
import { fail } from "../config/index.js";
import { parseGame, sanLine, terminal } from "../utils/chess.js";
import { configure } from "../engine/engine.config.js";
import { moveRow, ratingFor } from "./moveTags.service.js";
import { saveReview } from "./analysis.service.js";

const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
const line = z
  .object({
    cp: z.number().int().min(-40000).max(40000),
    mate: z.number().int().min(-500).max(500).optional(),
    depth: z.number().int().min(0).max(256),
    nodes: z.number().int().nonnegative(),
    pv: z.array(uci).max(24),
  })
  .strict();
const payload = z
  .object({
    start: z.string().max(120),
    moves: z.array(uci).min(1).max(1200),
    depth: z.number().int().min(1).max(26),
    timeMs: z.number().int().min(100).max(1500),
    scores: z.array(line).max(1201),
    tags: z.array(line).max(1201),
    alternatives: z.array(line.nullable()).max(1200),
  })
  .strict();
const version = "Stockfish 19 Lite";

function verified(fen, entry, end) {
  if (end) {
    if (entry.cp !== end.cp || entry.mate !== end.mate || entry.pv.length)
      fail("Invalid terminal position");
    return { ...end, depth: 0, nodes: 0, san: [], pv: [] };
  }
  if (!entry.depth || !entry.nodes || !entry.pv.length || entry.mate === 0)
    fail("Incomplete position evaluation");
  const san = sanLine(fen, entry.pv);
  if (san.length !== entry.pv.length) fail("Illegal engine continuation");
  return { ...entry, san };
}
const score = ({ cp, mate, depth, nodes }) => ({ cp, mate, depth, nodes });

// Only accept bounded engine evidence. Derive the entire review from the
// authenticated user's original game, including legal moves, ratings and tags.
export function buildBrowserRows(game, body, preferences) {
  const input = payload.parse(body);
  const { moves, start, board } = parseGame(game.pgn);
  const n = moves.length;
  if (
    input.start !== start ||
    input.moves.length !== n ||
    input.tags.length !== n + 1 ||
    input.scores.length !== n + 1 ||
    input.alternatives.length !== n ||
    moves.some((move, i) => move.lan !== input.moves[i])
  )
    fail("Review does not match the saved game");
  const settings = configure(preferences, {
    preset: "Custom",
    depth: input.depth,
    timeMs: input.timeMs,
    threads: 1,
    hash: 16,
    multiPV: 1,
  });
  const tags = [],
    scores = [],
    rows = [];
  for (let i = 0; i <= n; i++) {
    const last = i === n;
    const fen = last ? board.fen() : moves[i].before;
    const end = last && terminal(board);
    tags.push(verified(fen, input.tags[i], end));
    scores.push(
      verified(
        fen,
        input.scores[i],
        last && terminal(board, board.getHeaders().Result === "1/2-1/2"),
      ),
    );
  }
  for (const [index, move] of moves.entries()) {
    const other = input.alternatives[index];
    let alternative;
    if (other) {
      const line = verified(move.before, other);
      if (
        line.pv[0] === move.lan ||
        line.depth < 8 ||
        tags[index].pv[0] !== move.lan
      )
        fail("Invalid alternative move");
      alternative = { ...score(line), san: line.san[0] };
    }
    const row = moveRow(
      {
        move,
        index,
        before: tags[index],
        after: tags[index + 1],
        settings,
        previous: rows.at(-1),
        rating: ratingFor(game, move),
        alternative,
      },
      version,
    );
    row.accuracyInput = {
      before: score(scores[index]),
      after: score(scores[index + 1]),
      bestUci: scores[index].pv[0],
    };
    rows.push(row);
  }
  return { rows, settings, version };
}

export async function storeBrowserReview({ userId, id, body }) {
  const game = await Game.findOne({ _id: id, userId }).lean();
  if (!game || game.analysisStatus === "unsupported")
    fail("Select a standard chess game", 404);
  const user = await User.findById(userId, "preferences").lean();
  const result = buildBrowserRows(game, body, user.preferences?.engine);
  return saveReview({ ...result, game, filter: { gameId: id, userId } });
}
