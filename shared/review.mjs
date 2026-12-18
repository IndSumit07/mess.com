export const accuracyProfile = Object.freeze({
  nodes: 4000,
  threads: 1,
  hash: 256,
  multiPV: 1,
  showWdl: true,
  timeoutMs: 120000,
});

// Keep the main full-game search at MultiPV 1. Use a bounded two-line check
// only where a comparison could affect a special classification.
export async function compareMove({ move, before, isBook, search, settings }) {
  if (
    before.depth < 10 ||
    before.pv[0] !== move.lan ||
    isBook(move) ||
    move.san.endsWith("#")
  )
    return;
  const [first, second] = await search({
    ...settings,
    depth: Math.min(12, before.depth),
    multiPV: 2,
    timeMs: Math.min(settings.timeMs, 350),
  });
  if (
    first.pv[0] === move.lan &&
    second?.pv[0] !== move.lan &&
    second?.depth >= 8
  )
    return second;
}
