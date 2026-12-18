import { Chess } from "chess.js";
export function parseInfo(line, turn = "w", allowBounds = false) {
  const match = line.match(/\bscore (cp|mate) (-?\d+)\b/),
    pv = line.split(" pv ")[1]?.trim().split(/\s+/);
  if (!match || !pv || (!allowBounds && /upperbound|lowerbound/.test(line)))
    return;
  const tokens = line.split(/\s+/),
    n = (key) =>
      tokens.includes(key) ? Number(tokens[tokens.indexOf(key) + 1]) : 0;
  const value = Number(match[2]) * (turn === "w" ? 1 : -1);
  const score =
    match[1] === "mate"
      ? { mate: value, cp: Math.sign(value) * (10000 - Math.abs(value)) }
      : { cp: value };
  return {
    ...score,
    pv,
    depth: n("depth"),
    nodes: n("nodes"),
    nps: n("nps"),
    multiPV: n("multipv") || 1,
  };
}

export function sanLine(fen, pv) {
  const b = new Chess(fen),
    result = [];
  for (const m of pv) {
    try {
      result.push(b.move(m).san);
    } catch {
      break;
    }
  }
  return result;
}
export function terminal(b, allowClaim = true) {
  if (b.isCheckmate())
    return {
      cp: b.turn() === "w" ? -10000 : 10000,
      mate: 0,
      terminal: "Checkmate",
    };
  if (
    b.isStalemate() ||
    b.isInsufficientMaterial() ||
    (allowClaim && b.isDraw())
  )
    return { cp: 0, terminal: b.isStalemate() ? "Stalemate" : "Draw" };
}
