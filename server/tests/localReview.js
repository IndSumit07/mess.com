// A completely offline review test. Uses a disposable local database and
// synthetic account data. No external URLs are reachable through fetch.
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createApp } from "../src/app.js";
import { Game, Analysis } from "../src/models/index.js";
import { engine } from "../src/engine/stockfish.manager.js";
import { shutdown } from "../src/services/analysis.service.js";
import { env, origins, browserOnly } from "../src/config/index.js";
import { statCache } from "../src/services/statistics.service.js";
import { accuracyVersion } from "../src/services/accuracy.js";
const db = "scope_offline_" + randomUUID().replaceAll("-", "");
await mongoose.connect("mongodb://127.0.0.1:27017/" + db, {
  serverSelectionTimeoutMS: 5000,
});
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
const { io, server } = createApp();
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
origins.push(base);
const calls = [];
const fixtures = {
  "": { username: "sample" },
  "/stats": {},
  "/games/archives": { archives: ["2025/03"] },
  "/games/2025/03": {
    games: [
      {
        end_time: 1742980000,
        url: "https://www.chess.com/game/live/1234",
        white: { username: "sample", rating: 1500, result: "checkmated" },
        black: { username: "test", rating: 1500, result: "win" },
        pgn: "1. f3 e5 2. g4 Qh4# 0-1",
        rules: "chess",
        accuracies: { white: 99.99, black: 0 },
        time_class: "rapid",
        rated: true,
        time_control: "600",
      },
    ],
  },
};
env.CHESSCOM_API_URL = "http://fixture.invalid";
globalThis.fetch = async (url) => {
  calls.push(url);
  const suffix = url.slice((env.CHESSCOM_API_URL + "/player/sample").length);
  assert.ok(
    url.startsWith(env.CHESSCOM_API_URL + "/player/sample") &&
      suffix in fixtures,
  );
  return Response.json(fixtures[suffix]);
};
let browser;
try {
  if (!browserOnly) await engine.ready();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    hasTouch: true,
  });
  await page.route("**/*", (route) =>
    route
      .request()
      .url()
      .startsWith(base + "/")
      ? route.continue()
      : route.abort(),
  );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await page.fill("#username", "sample");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator(".gameList article").first().waitFor();
  const game = await Game.collection.findOne({});
  assert.equal("officialAccuracies" in game, false);
  await Game.collection.updateOne(
    { _id: game._id },
    { $set: { officialAccuracies: { white: 99.99, black: 0 } } },
  );
  const callCount = calls.length;
  const get = async (path) =>
    (await page.request.get(base + "/api/" + path)).json();
  const id = String(game._id);
  await page.goto(base + "/board/" + id);
  await page.locator(".leftTools input[type=number]").fill("12");
  await page.getByRole("button", { name: "Analyze game", exact: true }).click();
  await page
    .getByText("Avg. CPL", { exact: true })
    .waitFor({ timeout: 45000 })
    .catch(async (e) => {
      console.log(errors, await page.locator(".rightTools").innerText());
      throw e;
    });
  const { analysis: a } = await get("analysis/game/" + id);
  assert.equal(
    a.engineVersion,
    browserOnly ? "Stockfish 19 Lite" : "Stockfish 19",
  );
  assert.equal(a.accuracyVersion, accuracyVersion);
  assert.deepEqual(a.accuracySearch, {
    nodes: 4000,
    threads: 1,
    hash: 256,
    multiPV: 1,
    showWdl: true,
    timeoutMs: 120000,
  });
  assert.ok(
    a.moveEvaluations.every(
      (m) => m.accuracyInput.before.nodes >= 4000 && m.accuracyInput.bestUci,
    ),
  );
  assert.equal(a.moveEvaluations.at(-1).accuracyInput.after.mate, 0);
  console.log(
    "Input checks",
    a.moveEvaluations.map((m) => [
      m.accuracyInput.before.nodes,
      m.accuracyInput.before.cp,
      m.accuracy,
    ]),
  );
  assert.ok(a.whiteAccuracy < 80 && a.blackAccuracy > 90);
  assert.equal(a.moveEvaluations[2].classification, "Blunder");
  assert.equal(a.moveEvaluations[3].classification, "Best");
  assert.ok(
    (await page.locator(".review table").innerText()).includes(
      a.whiteAccuracy.toLocaleString(undefined, { maximumFractionDigits: 2 }) +
        "%",
    ),
  );

  if (browserOnly) {
    const press = (name) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 8000 });
    const prior = (await get("analysis/game/" + id)).analysis;
    await press("Reanalyze game");
    await press("Stop");
    await page.getByRole("button", { name: "Reanalyze game" }).waitFor();
    assert.equal(
      (await get("analysis/game/" + id)).analysis.analyzedAt,
      prior.analyzedAt,
    );
    const pgn =
      "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. c4 c6 12. cxb5 axb5 13. Nc3 Bb7 14. Bg5 b4 15. Nb1 1-0";
    const longer = await Game.create({
      ...game,
      _id: undefined,
      externalGameId: "longer",
      pgn,
      analysisStatus: "pending",
    });
    const key = String(longer._id);
    await page.goto(base + "/board/" + key);
    await page.locator(".leftTools input[type=number]").fill("12");
    let payload;
    await page.route(
      "**/analysis/game/" + key + "/browser",
      async (route) => {
        payload = route.request().postDataJSON();
        await route.fulfill({
          status: 503,
          json: { error: "Test failed save" },
        });
      },
      { times: 1 },
    );
    await press("Analyze game");
    await page
      .getByRole("button", { name: "Retry save" })
      .waitFor({ timeout: 60000 })
      .catch(async (e) => {
        console.log(errors, await page.locator(".rightTools").innerText());
        throw e;
      });
    assert.ok(!(await get("analysis/game/" + key)).analysis);
    await press("Retry save");
    await page
      .getByText("Avg. CPL", { exact: true })
      .waitFor({ timeout: 10000 });
    const saved = (await get("analysis/game/" + key)).analysis;
    assert.equal(saved.moveEvaluations.length, 29);
    assert.ok(
      saved.moveEvaluations.every(
        (row) => row.classification && Number.isFinite(row.accuracy),
      ),
    );
    const { scoreSide } = await import("../src/services/accuracy.js");
    for (const side of ["white", "black"])
      assert.equal(
        saved[side + "Accuracy"],
        scoreSide(saved.moveEvaluations.filter((row) => row.color === side[0]))
          .game,
      );
    const url = base + "/api/analysis/game/" + key + "/browser";
    assert.equal(
      (
        await page.request.put(url, {
          data: { ...payload, whiteAccuracy: 100 },
        })
      ).status(),
      400,
    );
    payload.moves[0] = "d2d4";
    assert.equal(
      (await page.request.put(url, { data: payload })).status(),
      400,
    );
    assert.equal(
      (await get("analysis/game/" + key)).analysis.analyzedAt,
      saved.analyzedAt,
    );
    await page.reload();
    await press("Review");
    await page.getByText("Avg. CPL", { exact: true }).waitFor();
    await Game.deleteOne({ _id: longer._id });
    await Analysis.deleteOne({ gameId: longer._id });
    statCache.clear();
    console.log(
      "Cancelled replacement, 29 plies, retry, both accuracy scores, validation and reload passed",
    );
  }
  const verify = async () => {
    const row = await get("games/" + id);
    assert.equal(row.summary.accuracy, a.whiteAccuracy);
    assert.equal("officialAccuracies" in row, false);
    for (const sort of ["endTime", "summary.accuracy"]) {
      const games = await get("games?sort=" + sort);
      assert.equal(games.items[0].summary.accuracy, a.whiteAccuracy);
    }
    assert.equal(
      (await get("dashboard")).total.accuracy,
      Math.round(a.whiteAccuracy * 10) / 10,
    );
  };
  await verify();
  await Analysis.collection.updateOne(
    { _id: a._id ? new mongoose.Types.ObjectId(a._id) : null },
    {
      $set: {
        accuracyVersion: "logistic-1",
        algorithmVersion: "mess-2.0",
        whiteAccuracy: 99.99,
        "moveEvaluations.2.accuracy": 100,
      },
    },
  );
  await Game.collection.updateOne(
    { _id: game._id },
    {
      $set: {
        "summary.accuracy": 99.99,
        "summary.accuracyVersion": "logistic-1",
      },
    },
  );
  statCache.clear();
  await verify();
  const prior = (await get("analysis/game/" + id)).analysis;
  assert.equal(prior.whiteAccuracy, a.whiteAccuracy);
  assert.equal(prior.blackAccuracy, a.blackAccuracy);
  assert.equal((await Analysis.collection.findOne({})).whiteAccuracy, 99.99);
  // Replay an older depth-14 review of a declined piece sacrifice.
  const fen =
    "rnbqr1k1/ppbn3p/2p1pppB/2P5/3P4/2NB1N2/PPQ2PPP/R3K2R w KQ - 2 13";
  const pgn = '[SetUp "1"]\n[FEN "' + fen + '"]\n\n13. Bxg6 *';
  const summary = {
    accuracy: 78.1234,
    counts: { Best: 1 },
    algorithmVersion: "mess-3.0",
    accuracyVersion,
  };
  const example = await Game.create({
    userId: game.userId,
    externalGameId: "brilliant-test",
    whitePlayer: { username: "sample", rating: 1000 },
    blackPlayer: { username: "test", rating: 1000 },
    playerColor: "white",
    rules: "chess",
    result: "win",
    timeClass: "rapid",
    opponent: "test",
    pgn,
    summary,
    endTime: new Date(),
    analysisStatus: "completed",
  });
  await Analysis.create({
    userId: game.userId,
    gameId: example._id,
    engineVersion: "Stockfish 19",
    depth: 14,
    algorithmVersion: "mess-3.0",
    accuracyVersion,
    whiteAccuracy: summary.accuracy,
    analyzedAt: new Date(),
    moveEvaluations: [
      {
        color: "w",
        plyIndex: 1,
        moveNumber: 13,
        uci: "d3g6",
        bestUci: "d3g6",
        bestMove: "Bxg6",
        san: "Bxg6",
        fenBefore: fen,
        classification: "Best",
        evaluationBefore: { cp: 588, depth: 14 },
        evaluationAfter: { cp: 589, depth: 14 },
        alternative: { cp: 449, depth: 12 },
        accuracy: 93.8123,
        centipawnLoss: 0,
      },
    ],
  });
  statCache.clear();
  assert.equal((await get("games/" + example._id)).summary.counts.Brilliant, 1);
  assert.equal((await get("dashboard")).total.quality.Brilliant, 1);
  assert.equal((await get("brilliant-moves")).total, 0);
  await page.goto(base + "/brilliant");
  await page.locator(".detectedMoves a").filter({ hasText: "Bxg6" }).click();
  await page
    .locator('.boardRow [data-square-tag="g6"] [data-tag="Brilliant"]')
    .waitFor({ timeout: 8000 });
  assert.match(await page.locator(".feedback").innerText(), /hxg6.*Qxg6[+]/);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  assert.equal(
    await page.getByTitle("Next white Brilliant move").innerText(),
    "1",
  );
  assert.equal(
    (await get("analysis/game/" + example._id)).analysis.whiteAccuracy,
    summary.accuracy,
  );
  console.log(
    "Brilliant detection, replay, counts and bookmark isolation passed",
  );

  const mobileButton = (name) =>
    page.getByRole("button", { name, exact: true });
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    const nav = page.locator("nav.bottom");
    assert.equal((await nav.innerText()).trim(), "");
    assert.ok(
      await nav.getByRole("link", { name: "Analysis Board" }).isVisible(),
    );
    assert.equal(await page.locator(".controls button:visible").count(), 2);
    for (const name of ["Previous move", "Next move"]) {
      const bounds = await mobileButton(name).boundingBox();
      assert.ok(
        bounds.height >= 56 && bounds.width >= 125,
        JSON.stringify(bounds),
      );
    }
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (width === 390 && process.env.MOBILE_PREVIEW)
      await page.screenshot({ path: process.env.MOBILE_PREVIEW });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await mobileButton("Previous move").tap();
  await page
    .locator('.boardRow [data-square="d3"] [data-piece="wB"]')
    .waitFor({ timeout: 3000 });
  await mobileButton("Next move").tap();
  await page
    .locator('.boardRow [data-square="g6"] [data-piece="wB"]')
    .waitFor({ timeout: 3000 });
  await mobileButton("Board tools").tap();
  const sheet = page.locator("dialog .mobileBoardActions");
  assert.equal(await sheet.locator("button").count(), 6);
  if (process.env.MOBILE_PREVIEW)
    await page.screenshot({
      path: process.env.MOBILE_PREVIEW.replace(".png", "-tools.png"),
    });
  await sheet.getByTitle("Fullscreen board").tap();
  await page.locator(".analysisGrid.fullscreen").waitFor({ timeout: 3000 });
  await mobileButton("Board tools").tap();
  await sheet.getByTitle("Fullscreen board").tap();
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await page.locator(".controls button:visible").count(), 9);
  console.log(
    "Mobile icon navigation, large touch targets, board menu, fullscreen and desktop controls passed",
  );
  if (!browserOnly) {
    const requests = [];
    page.on("request", (req) => {
      if (/\/api\/analysis\/(position|tags)/.test(req.url()))
        requests.push(req.url());
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const square = (name) =>
      page.locator('.boardRow [data-square="' + name + '"]');
    const pvs = page.locator(".pv button");
    const hint = page.locator(".rightTools .bad");
    const waitForLines = async () => {
      await pvs.first().or(hint.first()).first().waitFor({ timeout: 12000 });
      assert.deepEqual(await hint.allTextContents(), []);
    };
    const start = Date.now();
    await page.goto(base + "/board");
    await page
      .getByRole("heading", { name: "Stockfish 19 Lite" })
      .waitFor({ timeout: 7000 });
    await waitForLines();
    console.log(
      "First browser line including navigation",
      Date.now() - start,
      "ms",
    );
    await square("e2").click();
    await square("e4").click();
    await page
      .locator('.boardRow [data-square-tag="e4"] [data-tag="Book"]')
      .waitFor({ timeout: 10000 });
    await waitForLines();
    await page.locator(".pv").nth(2).waitFor({ timeout: 6000 });
    if (process.env.BOARD_PREVIEW)
      await page.screenshot({ path: process.env.BOARD_PREVIEW });
    await button("Stop live analysis").click();
    await square("e7").click();
    await square("e5").click();
    await button("Tag moves").click();
    await page
      .locator('.boardRow [data-square-tag="e5"] [data-tag="Book"]')
      .waitFor({ timeout: 10000 });
    await button("Analyze position").click();
    await waitForLines();
    await button("Previous move").click();
    await button("Next move").click();
    await waitForLines();
    await page
      .locator('.boardRow [data-square="e5"] [data-piece="bP"]')
      .waitFor();
    await page.locator(".leftTools input[type=number]").fill("7");
    await page.getByText("Depth 7", { exact: true }).waitFor({ timeout: 8000 });
    assert.deepEqual(requests, []);
    await button("Server · Full").click();
    await waitForLines();
    assert.ok(requests.some((url) => url.endsWith("/position")));
    await page.reload();
    assert.equal(
      await button("Server · Full").getAttribute("aria-pressed"),
      "true",
    );
    await button("Browser · Lite").click();
    await waitForLines();
    await page
      .locator('.boardRow [data-square="e5"] [data-piece="bP"]')
      .waitFor();
    console.log(
      "Browser Stockfish, MultiPV, local tags, cancellation and server switching passed",
    );

    const loadMoves = async (text) => {
      await button("Import FEN or PGN").click();
      await page.locator('textarea[name="source"]').fill(text);
      await button("Import").click();
    };
    await loadMoves("1. f3 e5 2. g4 Qh4# 0-1");
    await page
      .getByText("Checkmate", { exact: true })
      .waitFor({ timeout: 6000 });
    await page
      .locator('.boardRow [data-square-tag="h4"] [data-tag="Best"]')
      .waitFor({ timeout: 8000 });
    assert.equal(await pvs.count(), 0);
    await loadMoves("1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 *");
    await page.getByText("Draw", { exact: true }).waitFor({ timeout: 6000 });
    await button("Previous move").click();
    await waitForLines();
    await button("New board").click();
    await waitForLines();
    const beforeFailure = requests.length;
    const scriptGlob = "**/stockfish-19-lite-single.js";
    await page.route(scriptGlob, (route) => route.abort());
    await page.reload();
    await button("Retry analysis").waitFor({ timeout: 8000 });
    await page.unroute(scriptGlob);
    await button("Retry analysis").click();
    await waitForLines();
    assert.equal(requests.length, beforeFailure);
    console.log(
      "Browser checkmate, repetition, load failure and local retry passed",
    );
  }
  assert.equal(calls.length, callCount);
  assert.deepEqual(errors, []);
  console.log(
    "Offline review, UI, score isolation, archive projection, game lists and dashboard passed",
    a.whiteAccuracy,
    a.blackAccuracy,
    a.moveEvaluations.map((r) => r.classification),
  );
} finally {
  await browser?.close();
  shutdown();
  io.close();
  server.closeAllConnections();
  if (mongoose.connection.name === db) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
