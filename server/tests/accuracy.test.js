import test from "node:test";
import assert from "node:assert/strict";
import { moveAccuracy, scoreSide } from "../src/services/accuracy.js";
import {
  gradeMove,
  scaleFor,
  summarize,
} from "../src/services/classification.service.js";
import { Chess } from "chess.js";
const near = (v, expected) =>
  assert.ok(Math.abs(v - expected) < 1e-10, v + " vs " + expected);

// Independent numerical references from the supplied Accuracy Lab export.
test("fitted logistic loss, forced weights and power mean match the lab", () => {
  const sample = [
    [25, 30, true, false],
    [30, -120, false, false],
    [120, 118, true, true],
    [110, -5, false, false],
  ];
  for (const color of ["w", "b"]) {
    const sign = color === "w" ? 1 : -1;
    const rows = sample.map(([before, after, best, forced]) => ({
      evaluationBefore: { cp: before * sign },
      evaluationAfter: { cp: after * sign },
      bestUci: "e2e4",
      uci: best ? "e2e4" : "e2e3",
      forced,
      color,
      centipawnLoss: 0,
      classification: "Best",
    }));
    const expected = [100, 44.07749751225625, 100, 53.361020872949226];
    const result = scoreSide(rows);
    result.moves.forEach((value, i) => near(value, expected[i]));
    near(result.game, 56.33893769230957);
    near(
      scoreSide(rows.map((r) => ({ ...r, forced: false }))).game,
      65.88707105396844,
    );
    assert.equal(
      summarize(rows)[color === "w" ? "whiteAccuracy" : "blackAccuracy"],
      result.game,
    );
    assert.deepEqual(
      rows.map((m) => m.accuracy),
      result.moves,
    );
  }
});
test("floor applies after aggregation and the search inputs override tag scores", () => {
  assert.equal(scoreSide([]).game, null);
  const row = {
    color: "w",
    uci: "e2e4",
    forced: false,
    bestUci: "e2e4",
    evaluationBefore: { cp: 0 },
    evaluationAfter: { cp: 0 },
  };
  assert.equal(scoreSide([row]).game, 100);
  const accuracyInput = {
    before: { cp: 100 },
    after: { cp: -800 },
    bestUci: "d2d4",
  };
  assert.equal(scoreSide([{ ...row, accuracyInput }]).game, 0);
  assert.throws(() => moveAccuracy({}, { cp: 40 }, "w", true));
  assert.throws(() => scoreSide([{ accuracy: NaN }]));
});
test("best moves, mate signs, terminal checks and drawn positions", () => {
  const winning = { cp: 9998, mate: 2 };
  assert.equal(moveAccuracy(winning, { cp: 9996, mate: 4 }, "w", false), 100);
  assert.equal(moveAccuracy(winning, { cp: 600 }, "w", true), 100);
  near(moveAccuracy(winning, { cp: 600 }, "w", false), 4.939486034780062);
  assert.equal(
    moveAccuracy({ cp: 0 }, { cp: -10000, mate: 0 }, "b", false),
    100,
  );
  assert.ok(moveAccuracy({ cp: 0 }, { cp: 9999, mate: 1 }, "b", false) < 1);
  assert.ok(moveAccuracy({ cp: 200 }, { cp: 0 }, "w", false) < 100);
  assert.equal(moveAccuracy({ cp: 0 }, { cp: 0 }, "b", false), 100);
});
test("rating and centipawn adjustments for tags cannot alter the fitted curve", () => {
  const move = new Chess("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1").move("e3");
  const args = {
    move,
    before: { cp: 0 },
    after: { cp: -300 },
    bestUci: "e2e4",
  };
  const first = gradeMove({
    ...args,
    scale: scaleFor("Stockfish 19"),
    rating: 1200,
  });
  const second = gradeMove({ ...args, scale: 1, rating: 2100 });
  assert.equal(first.accuracy, second.accuracy);
  assert.notEqual(first.pointLoss, second.pointLoss);
  assert.equal(
    first.accuracy,
    moveAccuracy(args.before, args.after, "w", false),
  );
});
