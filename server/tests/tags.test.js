import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  gradeMove,
  pointGrade,
  algorithmVersion,
  accuracyVersion,
} from "../src/services/classification.service.js";
import { currentTags } from "../src/services/moveTags.service.js";
import { sacrifice, pieceOffer } from "../src/services/tactics.js";

const score = (cp) => ({ cp, depth: 14 });
const move = new Chess("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1").move("e3");
const grade = (cp, options = {}) =>
  gradeMove({
    move,
    before: score(0),
    after: score(cp),
    bestUci: "e2e4",
    ...options,
  });
test("expected-score boundaries and all ordinary tags, including Black", () => {
  const grades = [
    "Best",
    "Excellent",
    "Good",
    "Inaccuracy",
    "Mistake",
    "Blunder",
  ];
  assert.deepEqual([0, 0.001, 0.02, 0.05, 0.1, 0.2].map(pointGrade), grades);
  assert.deepEqual(
    [0, -10, -35, -80, -160, -300].map((cp) => grade(cp).classification),
    grades,
  );
  const black = new Chess("4k3/4p3/8/8/8/8/8/4K3 b - - 0 1").move("e6");
  assert.deepEqual(
    [0, 10, 35, 80, 160, 300].map(
      (cp) => grade(cp, { move: black, bestUci: "e7e5" }).classification,
    ),
    grades,
  );
  assert.equal(grade(-300, { bestUci: move.lan }).classification, "Best");
  assert.equal(
    grade(-20, { settings: { scoring: "centipawns" } }).classification,
    "Good",
  );
  assert.ok(
    grade(-50, { rating: 2300 }).pointLoss >
      grade(-50, { rating: 700 }).pointLoss,
  );
});
test("opening, unique defense, missed opportunity and tactical tags", () => {
  const e4 = new Chess().move("e4");
  assert.equal(grade(0, { move: e4, bestUci: e4.lan }).classification, "Book");
  assert.equal(
    grade(0, { bestUci: move.lan, alternative: score(-230) }).classification,
    "Great",
  );
  assert.equal(
    grade(0, { before: score(350), previous: { evaluationBefore: score(0) } })
      .classification,
    "Miss",
  );
  assert.equal(grade(0, { before: score(350) }).classification, "Blunder");
  const offer = new Chess("6k1/5ppp/8/8/2B5/8/8/4K3 w - - 0 1").move("Bxf7+");
  assert.equal(
    grade(0, { move: offer, bestUci: offer.lan }).classification,
    "Brilliant",
  );
  assert.equal(
    grade(-300, { move: offer, bestUci: "e1f1" }).classification,
    "Blunder",
  );
  const trade = new Chess("6k1/5bpp/8/8/2B5/8/8/4K3 w - - 0 1").move("Bxf7+");
  assert.equal(sacrifice(trade), null);
  const fork = new Chess("3k3r/8/8/4N3/8/8/8/4K3 w - - 0 1").move("Nf7+");
  assert.equal(
    grade(-40, { move: fork, bestUci: "e1d1" }).classification,
    "Tricky",
  );
});
test("legacy scores get fresh labels without rewriting the original review", () => {
  const e4 = new Chess().move("e4");
  const review = {
    algorithmVersion: "scope-1.0",
    moveEvaluations: [
      {
        fenBefore: e4.before,
        uci: e4.lan,
        bestUci: e4.lan,
        evaluationBefore: score(0),
        evaluationAfter: score(0),
        accuracy: 99,
        color: "w",
        classification: "Best",
      },
    ],
  };
  const projected = currentTags(review);
  assert.equal(projected.tagVersion, algorithmVersion);
  assert.equal(projected.moveClassificationCounts.white.Book, 1);
  assert.equal(projected.moveEvaluations[0].accuracy, 100);
  assert.equal(projected.whiteAccuracy, 100);
  assert.equal(review.moveEvaluations[0].accuracy, 99);
  assert.equal(review.moveEvaluations[0].classification, "Best");
});

const bishopPosition =
  "rnbqr1k1/ppbn3p/2p1pppB/2P5/3P4/2NB1N2/PPQ2PPP/R3K2R w KQ - 2 13";
const bishopOffer = new Chess(bishopPosition).move("Bxg6");
const bishopArgs = {
  move: bishopOffer,
  bestUci: bishopOffer.lan,
  before: score(588),
  after: score(589),
  alternative: score(449),
  scale: 0.8,
  rating: 1000,
};
test("a bishop offered for two pawns with a checking recapture qualifies for either side", () => {
  assert.deepEqual(pieceOffer(bishopOffer), {
    piece: "bishop",
    loss: 1,
    line: ["hxg6", "Qxg6+"],
  });
  const white = gradeMove(bishopArgs);
  assert.equal(white.classification, "Brilliant");
  assert.match(white.reason, /hxg6.*Qxg6[+]/);
  const black = new Chess(
    "r3k2r/ppq2ppp/2nb1n2/3p4/2p5/2P1PPPb/PPBN3P/RNBQR1K1 b kq - 1 13",
  ).move("Bxg3");
  const mirrored = gradeMove({
    ...bishopArgs,
    move: black,
    bestUci: black.lan,
    before: score(-588),
    after: score(-589),
    alternative: score(-449),
  });
  assert.equal(mirrored.classification, "Brilliant");
  assert.match(mirrored.reason, /hxg3.*Qxg3[+]/);
});
test("partial sacrifices require tactical evidence and a competitive evaluation", () => {
  const quiet = new Chess(bishopPosition.replace("rnbqr1k1", "rnbqr2k")).move(
    "Bxg6",
  );
  assert.equal(pieceOffer(quiet), null);
  for (const patch of [
    { after: score(-350), bestUci: "e1g1" },
    { alternative: score(800) },
    { after: score(-450) },
    { before: { cp: 588, depth: 5 } },
  ]) {
    assert.notEqual(
      gradeMove({ ...bishopArgs, ...patch }).classification,
      "Brilliant",
    );
  }
});
test("a tag-only update preserves every saved accuracy value", () => {
  const record = {
    algorithmVersion: "mess-3.0",
    accuracyVersion,
    engineVersion: "Stockfish 19",
    whiteAccuracy: 78.1234,
    blackAccuracy: 66.77,
    moveEvaluations: [
      {
        color: "w",
        uci: bishopOffer.lan,
        bestUci: bishopOffer.lan,
        fenBefore: bishopPosition,
        classification: "Best",
        evaluationBefore: score(588),
        evaluationAfter: score(589),
        alternative: score(449),
        accuracy: 93.8123,
      },
    ],
  };
  const fresh = currentTags(record, { whitePlayer: { rating: 1000 } });
  assert.equal(fresh.moveClassificationCounts.white.Brilliant, 1);
  assert.equal(fresh.moveEvaluations[0].accuracy, 93.8123);
  assert.equal(fresh.whiteAccuracy, record.whiteAccuracy);
  assert.equal(fresh.blackAccuracy, record.blackAccuracy);
  assert.equal(record.moveEvaluations[0].classification, "Best");
});
