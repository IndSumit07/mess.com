import { accuracyVersion } from "./accuracy.js";
import { Chess } from "chess.js";
import { engine } from "../engine/stockfish.manager.js";
import { configure } from "../engine/engine.config.js";
import { replay } from "../utils/chess.js";
import { fail } from "../config/index.js";
import {
  gradeMove,
  scaleFor,
  algorithmVersion,
  summarize,
} from "./classification.service.js";
import { isBook } from "./tactics.js";

import { buildRow, collectTags } from "../../../shared/quickTags.mjs";
const score = (line) => ({ cp: line.cp, mate: line.mate, depth: line.depth });
export const ratingFor = (game, move) =>
  game?.[move.color === "w" ? "whitePlayer" : "blackPlayer"]?.rating;

// Keep the main full-game search at MultiPV 1. Use a bounded two-line check
// only where a comparison could affect a special classification.
export async function comparison({
  move,
  before,
  fen,
  moves,
  settings,
  signal,
}) {
  if (
    before.depth < 10 ||
    before.pv[0] !== move.lan ||
    isBook(move) ||
    move.san.endsWith("#")
  )
    return;
  const [first, second] = await engine.search({
    fen,
    moves,
    signal,
    settings: {
      ...settings,
      depth: Math.min(12, before.depth),
      multiPV: 2,
      timeMs: Math.min(settings.timeMs, 350),
    },
  });
  if (
    first.pv[0] === move.lan &&
    second?.pv[0] !== move.lan &&
    second?.depth >= 8
  )
    return { ...score(second), san: second.san[0] };
}
export function moveRow(input) {
  if (!input.before.pv[0])
    fail("No legal continuation at move " + (input.index + 1));
  return buildRow(input, gradeMove, scaleFor(engine.version));
}

// Standalone boards and variations reuse short searches across consecutive moves.
// A separate queue item per position lets the live engine interrupt this work.
export async function tagLine({ fen, moves, from, config, signal, onTag }) {
  const board = replay(fen, moves);
  const history = board.history({ verbose: true });
  if (from >= history.length) fail("Invalid first move to tag");
  const settings = configure(config, {
    preset: "Custom",
    depth: Math.min(config.depth, 12),
    timeMs: Math.min(config.timeMs, 500),
    multiPV: 2,
  });
  const evaluate = (i) =>
    engine.search({
      fen,
      moves: moves.slice(0, i),
      settings,
      signal,
      allowClaim: i === history.length,
    });
  return collectTags({
    history,
    moves,
    from,
    settings,
    evaluate,
    moveRow,
    signal,
    onTag,
  });
}

// Older reviews use only their saved engine evaluations. Re-score them on
// read without writing to the archive or running another engine search.
const projected = new Map();
export function currentTags(analysis, game) {
  if (
    !analysis ||
    (analysis.algorithmVersion === algorithmVersion &&
      analysis.accuracyVersion === accuracyVersion)
  )
    return analysis;
  const key =
    analysis._id &&
    String(analysis._id) + ":" + String(+new Date(analysis.analyzedAt));
  if (key && projected.has(key)) return projected.get(key);
  const preserveAccuracy = analysis.accuracyVersion === accuracyVersion;
  const rows = analysis.moveEvaluations.map((r, i) => {
    const move = new Chess(r.fenBefore).move(r.uci);
    const tags = gradeMove({
      move,
      scale: scaleFor(analysis.engineVersion),
      before: r.evaluationBefore,
      after: r.evaluationAfter,
      bestUci: r.bestUci,
      previous: analysis.moveEvaluations[i - 1],
      alternative: r.alternative,
      rating: ratingFor(game, move),
      settings: analysis.settings,
    });
    if (preserveAccuracy) tags.accuracy = r.accuracy;
    return { ...r, ...tags };
  });
  const result = {
    ...analysis,
    tagVersion: algorithmVersion,
    originalAccuracyVersion: analysis.accuracyVersion,
    accuracyVersion,
    moveEvaluations: rows,
    ...summarize(rows, { preserveAccuracy }),
  };
  if (key) {
    projected.set(key, result);
    if (projected.size > 64) projected.delete(projected.keys().next().value);
  }
  return result;
}
