import { accuracyVersion, moveAccuracy, scoreSide } from "./accuracy.js";
export { accuracyVersion };
import { isBook } from "./tactics.js";
import {
  classify as classifyTag,
  gradeMove as gradeTag,
} from "../../../shared/grading.mjs";
export { pointGrade, probability, scaleFor } from "../../../shared/grading.mjs";

export const algorithmVersion = "mess-3.1";
export const average = (xs) =>
  xs.length
    ? Math.round((100 * xs.reduce((a, b) => a + b, 0)) / xs.length) / 100
    : null;
export function classify(before, after, color, best, forced, thresholds) {
  return {
    ...classifyTag(before, after, color, best, forced, thresholds),
    accuracy: moveAccuracy(before, after, color, best, forced),
  };
}
export function gradeMove(input) {
  const tag = gradeTag({ ...input, isBook });
  const { before, after, move, bestUci } = input;
  return {
    ...tag,
    accuracy: moveAccuracy(
      before,
      after,
      move.color,
      bestUci === move.lan,
      tag.forced,
    ),
  };
}

export function summarize(rows, { preserveAccuracy = false } = {}) {
  const summary = {
    moveClassificationCounts: {},
    criticalMoments: rows
      .filter((r) => r.winLoss > 0.05)
      .sort((a, b) => b.winLoss - a.winLoss)
      .map((r) => r.plyIndex),
  };
  for (const name of ["white", "black"]) {
    const side = rows.filter((m) => m.color === name[0]),
      counts = {};
    for (const m of side)
      counts[m.classification] = (counts[m.classification] || 0) + 1;
    summary.moveClassificationCounts[name] = counts;
    if (preserveAccuracy) continue;
    const scored = scoreSide(side);
    summary[name + "Accuracy"] = scored.game;
    side.forEach((m, i) => {
      m.accuracy = scored.moves[i];
    });
    summary[name + "AverageCentipawnLoss"] = average(
      side.map((m) => m.centipawnLoss),
    );
  }
  return summary;
}
