import { chromium } from "playwright-core";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { origins } from "../src/config/index.js";
import { engine } from "../src/engine/stockfish.manager.js";
import { shutdown } from "../src/services/analysis.service.js";
import assert from "node:assert/strict";
const db = "scope_ui_" + randomUUID().replaceAll("-", "");
await mongoose.connect("mongodb://127.0.0.1:27017/" + db, {
  serverSelectionTimeoutMS: 5000,
});
await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
const { io, server } = createApp();
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
origins.push(base);
let browser, page;
try {
  await engine.ready();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(err.message);
    console.log(err.message);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 250));
  });
  page.setDefaultTimeout(20000);
  const snap = async (name) => {
    await page.waitForTimeout(600);
    await page.screenshot({
      path: "../screens/" + name + ".png",
      fullPage: true,
    });
    console.log(
      name,
      await page.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
      ]),
    );
  };
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const visit = async (path, title) => {
    await page.goto(base + path);
    await page
      .getByText(title, { exact: false })
      .first()
      .waitFor({ state: "visible" });
  };
  await page.goto(base);
  await page.locator("#username").waitFor();
  assert.match(await page.title(), /^mess\.com ·/);
  assert.equal(await page.locator(".logo").textContent(), "mess.com");
  await page.evaluate(() =>
    localStorage.setItem(
      "chessscope-ui",
      JSON.stringify({
        version: 0,
        state: { pieces: "Classic", board: "Forest" },
      }),
    ),
  );
  await page.reload();
  await snap("welcome");
  await page.setViewportSize({ width: 390, height: 844 });
  await snap("mobile");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.fill("#username", "chesscom");
  await click("Continue");
  await page.locator(".dashboard").waitFor();
  await page.locator(".gameList article").first().waitFor({ timeout: 50000 });
  await snap("overview");
  await visit("/games", "Filters");
  await page.locator(".gameList article").first().waitFor();
  await snap("games");
  await page.locator(".gameList a.btn").first().click();
  await page.locator(".boardView").first().waitFor();
  assert.equal(await page.locator(".boardView .sculpted").count(), 32);
  await page
    .locator(".boardView")
    .first()
    .screenshot({ path: "../screens/pieces.png" });
  await click("Next move");
  await snap("review");
  await page.getByText("Save as Brilliant", { exact: false }).first().click();
  await click("Save move");
  await page
    .getByText("Saved as Brilliant", { exact: false })
    .first()
    .waitFor();
  await page.locator(".leftTools input[type=number]").fill("4");
  assert.equal(await page.locator("aside .logo").textContent(), "mess.com");
  const indicator = page.locator(".engineStatus small");
  await indicator.filter({ hasText: "Connected" }).waitFor();
  await indicator.evaluate((element) => {
    window.connectionLabels = [element.textContent];
    const observer = new MutationObserver(() => {
      window.connectionLabels.push(element.textContent);
    });
    observer.observe(element, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await click("Analyze game");
  await page.getByText("Avg. CPL", { exact: true }).waitFor({ timeout: 65000 });
  assert.deepEqual(
    await page.evaluate(() => [...new Set(window.connectionLabels)]),
    ["Connected"],
  );
  assert.equal(await page.locator(".review table [data-tag]").count(), 11);
  await snap("complete");
  await page.locator(".tagCount").first().click();
  await click("Moves");
  assert.equal(
    await page.locator(".notation button").count(),
    await page.locator(".notation [data-tag]").count(),
  );
  const badge = page.locator(".boardRow .squareTag [data-tag]");
  const name = await badge.getAttribute("data-tag");
  assert.equal(
    name,
    await page.locator(".notation .here [data-tag]").getAttribute("data-tag"),
  );
  await click("Flip board");
  assert.equal(await badge.getAttribute("data-tag"), name);
  await snap("move-tags");
  await page.reload();
  await click("Review");
  await page.getByText("Avg. CPL", { exact: true }).waitFor();
  await page.locator(".graph").click();
  assert.ok(
    Number(await page.locator(".graph").getAttribute("aria-valuenow")) > 0,
  );
  await snap("reopened");
  await visit("/brilliant", "Replay");
  await snap("collection");
  const png = page.waitForEvent("download");
  await page.getByTitle("Export PNG").click();
  assert.match((await png).suggestedFilename(), /\.png$/);
  await visit("/board", "Position tools");
  await page.locator('[data-square="e2"]').first().click();
  await page.locator('[data-square="e4"]').first().click();
  await page
    .locator('.boardRow [data-square-tag="e4"] [data-tag="Book"]')
    .waitFor({ timeout: 35000 });
  await snap("board");
  const pieceAt = (square, code) =>
    page
      .locator(`.boardRow [data-square="${square}"] [data-piece="${code}"]`)
      .waitFor();
  const playMove = async (from, to, code) => {
    for (const square of [from, to]) {
      await page.locator(`.boardRow [data-square="${square}"]`).click();
    }
    await pieceAt(to, code);
  };
  await click("Stop live analysis");
  await page.reload();
  await pieceAt("e4", "wP");
  await page.getByRole("button", { name: "Analyze position" }).waitFor();
  await playMove("c7", "c5", "bP");
  await click("Previous move");
  await playMove("e7", "e5", "bP");
  await playMove("g1", "f3", "wN");
  await click("Previous move");
  await click("Flip board");
  await page.locator('aside a[href="/settings"]').click();
  await page.getByText("Appearance", { exact: true }).waitFor();
  await page.locator('aside a[href="/board"]').click();
  await pieceAt("e5", "bP");
  await pieceAt("g1", "wN");
  await page.reload();
  await pieceAt("e5", "bP");
  assert.equal(
    await page
      .locator(".boardRow [data-square]")
      .first()
      .getAttribute("data-square"),
    "h1",
  );
  await click("Next move");
  await pieceAt("f3", "wN");
  await click("Tag moves");
  await page
    .locator('.boardRow [data-square-tag="f3"] [data-tag="Book"]')
    .waitFor();
  await click("Moves");
  assert.equal(await page.locator(".notation [data-tag]").count(), 3);
  await click("Return to main line");
  await click("Next move");
  await pieceAt("c5", "bP");
  assert.equal(await page.locator(".boardRow .squareTag").count(), 0);
  await click("Import FEN or PGN");
  await page
    .locator('textarea[name="source"]')
    .fill("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1");
  await click("Import");
  await playMove("e2", "e3", "wP");
  await visit("/games", "Filters");
  await page.locator(".gameList a.btn").first().click();
  await page.locator(".boardView").first().waitFor();
  await visit("/board", "Position tools");
  await pieceAt("e3", "wP");
  assert.equal(await page.locator(".boardRow [data-piece]").count(), 3);
  await click("New board");
  await page.reload();
  await pieceAt("e2", "wP");
  assert.equal(await page.locator(".boardRow [data-piece]").count(), 32);
  await click("Flip board");
  await playMove("e2", "e4", "wP");
  console.log(
    "Board restored across refresh and navigation. Variation, history, flip, import, review isolation and reset passed.",
  );
  await click("Save position");
  await page.locator("input[name=title]").fill("Training");
  await click("Save");
  await page.getByText("Position saved").first().waitFor();
  await click("Position editor");
  await snap("editor");
  await click("Use position");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await visit("/settings", "Appearance");
  await snap("settings");
  await visit("/openings", "Personal repertoire");
  await snap("openings");
  await visit("/stats", "Performance");
  assert.equal(await page.locator(".qualityTotals [data-tag]").count(), 11);
  await snap("stats");
  await page.setViewportSize({ width: 375, height: 812 });
  for (const [p, selector] of [
    ["/", ".dashboard"],
    ["/games", ".gameList"],
    ["/board", ".boardView"],
    ["/brilliant", ".gallery"],
    ["/openings", ".boardView"],
    ["/settings", ".settings"],
  ]) {
    await page.goto(base + p);
    await page.locator(selector).first().waitFor();
    await snap("phone" + p.slice(1));
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      375,
    );
  }
  assert.deepEqual(errors, []);
} catch (e) {
  if (page) await page.screenshot({ path: "../screens/failure.png" });
  throw e;
} finally {
  await browser?.close();
  shutdown();
  io.close();
  server.closeAllConnections();
  if (mongoose.connection.name === db) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
