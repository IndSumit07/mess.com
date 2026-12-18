const score = (line) => ({ cp: line.cp, mate: line.mate, depth: line.depth });
export function buildRow(
  { move, index, before, after, settings, rating, previous, alternative },
  gradeMove,
  scale,
) {
  const bestUci = before.pv[0];
  return {
    plyIndex: index + 1,
    moveNumber: Number(move.before.split(" ")[5]),
    color: move.color,
    san: move.san,
    uci: move.lan,
    fenBefore: move.before,
    fenAfter: move.after,
    evaluationBefore: score(before),
    evaluationAfter: score(after),
    bestMove: before.san[0],
    bestUci,
    bestLine: before.san,
    mateScore: after.mate,
    actualDepth: before.depth,
    alternative,
    ...gradeMove({
      scale,
      move,
      before,
      after,
      bestUci,
      previous,
      alternative,
      settings,
      rating,
    }),
  };
}

export async function collectTags({
  history,
  moves,
  from,
  settings,
  evaluate,
  moveRow,
  signal,
  onTag,
}) {
  let previous =
    from > 0
      ? {
          uci: moves[from - 1],
          evaluationBefore: score((await evaluate(from - 1))[0]),
        }
      : null;
  let lines = await evaluate(from);
  const rows = [];
  for (let i = from; i < history.length; i++) {
    signal.throwIfAborted();
    const next = await evaluate(i + 1);
    const row = moveRow({
      move: history[i],
      index: i,
      before: lines[0],
      after: next[0],
      settings,
      previous,
      alternative:
        lines[1] && lines[1].pv[0] !== lines[0].pv[0]
          ? { ...score(lines[1]), san: lines[1].san[0] }
          : undefined,
    });
    signal.throwIfAborted();
    rows.push(row);
    onTag(row);
    previous = row;
    lines = next;
  }
  return rows;
}
