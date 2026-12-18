// Accuracy Lab run 0c3a6bbf82867c79b6a51df0375ffce7cce262fdc9f15a7c8c1023f21b44fb5f.
// Keep the frozen CommonJS export intact. Only adapt the engine's
// White-relative scores to the mover-relative input fields required by the fit.
import { accuracy } from "./accuracyLab.cjs";
export const accuracyVersion = "accuracy-lab-0c3a6bbf-js";

function relative({ cp, mate }, sign) {
  if (mate != null) {
    // The board reports mate 0 after checkmate. The export expects a signed
    // nonzero mate score. The sign of the terminal cp identifies the winner.
    const value = mate === 0 ? Math.sign(cp) : mate;
    return { cp: null, mate: sign * value };
  }
  return { cp: cp == null ? null : sign * cp, mate: null };
}

export function toLabInput(before, after, color, best, forced) {
  if (color !== "w" && color !== "b")
    throw new TypeError("Expected a move color");
  const sign = color === "w" ? 1 : -1;
  const from = relative(before, sign),
    to = relative(after, sign);
  return {
    best_eval_cp: from.cp,
    best_mate_score: from.mate,
    post_move_eval_cp: to.cp,
    post_mate: to.mate,
    is_best_move: best,
    is_forced_move: forced,
  };
}

export function moveAccuracy(before, after, color, best, forced = false) {
  return accuracy([toLabInput(before, after, color, best, forced)]).moves[0];
}

export function scoreSide(rows) {
  if (!rows.length) return { game: null, moves: [] };
  return accuracy(
    rows.map((row) => {
      const input = row.accuracyInput;
      return toLabInput(
        input?.before ?? row.evaluationBefore,
        input?.after ?? row.evaluationAfter,
        row.color,
        (input?.bestUci ?? row.bestUci) === row.uci,
        row.forced,
      );
    }),
  );
}
