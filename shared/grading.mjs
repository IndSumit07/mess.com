import { Chess } from "chess.js";
import { pieceOffer, trickyIdea } from "./tactics.mjs";
// The move tag model is separate from the fitted accuracy model.
export const probability = (cp) => 1 / (1 + Math.exp(-0.00368208 * cp));
export const scaleFor = (version) =>
  /Stockfish\s+19\b/i.test(version || "") ? 0.8 : 1;
export function classify(
  before,
  after,
  color,
  best,
  forced,
  thresholds = [16, 50, 100, 200],
) {
  const sign = color === "w" ? 1 : -1,
    a = sign * before.cp,
    b = sign * after.cp;
  const exact = best || forced;
  const winLoss = exact ? 0 : Math.max(0, probability(a) - probability(b));
  const lostMate = before.mate != null && a > 0 && after.mate == null;
  const allowsMate = after.mate != null && b < 0 && before.mate == null;
  const retainsMate = before.mate != null && after.mate != null && a * b > 0;
  const centipawnLoss =
    exact || retainsMate
      ? 0
      : Math.max(0, Math.min(1000, Math.min(1000, a) - Math.max(-1000, b)));
  const rank = thresholds.filter((x) => centipawnLoss >= x).length;
  const severity = Math.max(
    rank,
    winLoss >= 0.3 || allowsMate ? 4 : winLoss >= 0.18 ? 3 : lostMate ? 2 : 0,
  );
  return {
    centipawnLoss,
    winLoss,
    classification: exact
      ? "Best"
      : ["Excellent", "Good", "Inaccuracy", "Mistake", "Blunder"][severity],
    missedWin: !exact && probability(a) > 0.8 && probability(b) < 0.6,
    forced,
  };
}
// Published expected-point bands, with an independent rating curve.
export function pointGrade(loss) {
  if (loss <= 0) return "Best";
  if (loss < 0.02) return "Excellent";
  if (loss < 0.05) return "Good";
  if (loss < 0.1) return "Inaccuracy";
  if (loss < 0.2) return "Mistake";
  return "Blunder";
}
export function gradeMove({
  move,
  before,
  after,
  bestUci,
  previous,
  alternative,
  rating,
  settings = {},
  scale = 1,
  isBook,
}) {
  const sign = move.color === "w" ? 1 : -1;
  const strength = Math.min(2600, Math.max(400, Number(rating) || 1500));
  const points = (cp) =>
    probability(cp * scale * sign * (1 + (strength - 1500) / 5000));
  const a = points(before.cp),
    b = points(after.cp);
  const forced = new Chess(move.before).moves().length === 1,
    best = bestUci === move.lan;
  const base = classify(
    before,
    after,
    move.color,
    best,
    forced,
    settings.thresholds,
  );
  const pointLoss = forced || best ? 0 : Math.max(0, a - b);
  const baseClassification =
    settings.scoring === "centipawns"
      ? base.classification
      : pointGrade(pointLoss);
  const result = (classification, reason) => ({
    ...base,
    baseClassification,
    classification,
    pointLoss,
    reason,
  });
  if (forced) return result("Best", "The only legal move.");
  if (move.san.endsWith("#")) return result("Best", "Delivers checkmate.");
  if (pointLoss < 0.05 && after.mate == null && isBook(move))
    return result("Book", "This position and move appear in the opening book.");
  const previousScore = previous?.evaluationBefore?.cp;
  const swing = previousScore == null ? 0 : a - points(previousScore);
  const opportunity = swing >= 0.1 && a >= 0.7 && points(previousScore) <= 0.62;
  if (!best && opportunity && b < 0.6 && pointLoss >= 0.12)
    return result(
      "Miss",
      "The opponent gave you a winning chance, but this move let it slip.",
    );
  const depth = Math.min(before.depth || 0, after.depth || 0);
  const runnerUp =
    best && alternative?.depth >= 8 ? points(alternative.cp) : null;
  const gap = runnerUp == null ? 0 : a - runnerUp;
  // Require a sound position and an actual choice. In winning positions
  // the sacrifice must offer more than another simple winning move.
  const strong = best || (pointLoss < 0.02 && a < 0.8);
  const viable =
    b >= 0.44 &&
    !(before.mate != null && before.cp * sign > 0 && after.mate == null);
  const obviousWin = runnerUp != null ? runnerUp >= 0.8 : a >= 0.88;
  if (strong && viable && !obviousWin && depth >= 10 && !move.promotion) {
    const offer = pieceOffer(move);
    if (
      offer &&
      (gap >= 0.04 ||
        a < 0.8 ||
        after.mate != null ||
        (runnerUp == null && offer.loss === 1 && best))
    ) {
      const [accept, reply] = offer.line;
      const idea =
        reply && /[+#]$/.test(reply)
          ? "If " + accept + ", " + reply + " attacks the king."
          : "After " +
            accept +
            ", the position stays sound despite the material cost.";
      return result(
        "Brilliant",
        "Potential Brilliant · Offers a " + offer.piece + ". " + idea,
      );
    }
  }
  if (best && depth >= 8 && b >= 0.4) {
    if (gap >= 0.12 && runnerUp < 0.66)
      return result(
        "Great",
        "The next engine choice gives up a substantial part of your advantage or defense.",
      );
    if (opportunity && b >= 0.7)
      return result(
        "Great",
        "Converts the opponent’s mistake into a winning advantage.",
      );
    if (
      previousScore != null &&
      points(previousScore) < 0.28 &&
      swing >= 0.16 &&
      b >= 0.46
    )
      return result("Great", "Takes the chance to escape a losing position.");
  }
  if (
    ["Good", "Inaccuracy"].includes(baseClassification) &&
    depth >= 8 &&
    b >= 0.28
  ) {
    const idea = trickyIdea(move, bestUci, previous);
    if (idea)
      return result(
        "Tricky",
        "Creates a " + idea + " that the engine’s first choice does not.",
      );
  }
  if (!best && after.mate != null && after.cp * sign < 0 && before.mate == null)
    return result("Blunder", "Allows a forced checkmate.");
  if (best) return result("Best", "Stockfish’s first choice.");
  if (
    before.mate != null &&
    before.cp * sign > 0 &&
    after.mate == null &&
    pointLoss < 0.05
  )
    return result("Inaccuracy", "Gives up a forced mate.");
  const reason =
    settings.scoring === "centipawns"
      ? base.centipawnLoss + " centipawns lost."
      : pointLoss === 0
        ? "No estimated expected points lost."
        : (pointLoss * 100).toFixed(1) +
          " percentage points of expected score lost.";
  return result(baseClassification, reason);
}
