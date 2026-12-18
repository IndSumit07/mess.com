import { Chess } from "chess.js";

export function createBook(text) {
  const book = new Map(
    text
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const [key, ...moves] = line.split(" ");
        return [key, new Set(moves)];
      }),
  );
  return function isBook(move) {
    return (
      Number(move.before.split(" ")[5]) <= 20 &&
      !!book.get(new Chess(move.before).hash())?.has(move.lan)
    );
  };
}
const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const names = { n: "knight", b: "bishop", r: "rook", q: "queen" };
const gain = (move) =>
  (value[move.captured] || 0) +
  (move.promotion ? value[move.promotion] - 1 : 0);

// Follow legal captures on the offered square. Each side can stop the
// exchange. Keep the actual line so a check after a recapture is visible.
function exchange(board, square, depth) {
  let best = { score: 0, line: [] };
  if (!depth) return best;
  for (const m of board.moves({ verbose: true })) {
    if (m.to !== square || !m.captured) continue;
    board.move(m);
    const reply = exchange(board, square, depth - 1);
    board.undo();
    const score = gain(m) - reply.score;
    if (score > best.score) best = { score, line: [m.san, ...reply.line] };
  }
  return best;
}

export function pieceOffer(move) {
  const start = new Chess(move.before),
    end = new Chess(move.after);
  const opponent = end.turn();
  for (const target of end.board().flat()) {
    if (!target || target.color !== move.color || !names[target.type]) continue;
    if (
      value[target.type] - gain(move) < 2 ||
      !end.isAttacked(target.square, opponent)
    )
      continue;
    if (target.square !== move.to && start.isAttacked(target.square, opponent))
      continue;
    const { score, line } = exchange(end, target.square, 5);
    const loss = score - gain(move);
    // A piece for two pawns can expose the king. Require a forcing
    // continuation for these smaller offers, excluding even exchanges.
    const checkingReply = line[1] && /[+#]$/.test(line[1]);
    if (loss >= 2 || (loss === 1 && target.square === move.to && checkingReply))
      return { piece: names[target.type], loss, line };
  }
  return null;
}
export function sacrifice(move) {
  return pieceOffer(move)?.piece ?? null;
}
function threat(move) {
  if (move.san.endsWith("#")) return null;
  const end = new Chess(move.after);
  const attacked = end
    .board()
    .flat()
    .filter(
      (piece) =>
        piece &&
        piece.color !== move.color &&
        value[piece.type] >= 3 &&
        end.attackers(piece.square, move.color).includes(move.to),
    );
  if (attacked.length >= 2) return "fork";
  // Test whether passing would allow mate. A null move while in check is illegal.
  if (!end.inCheck()) {
    const parts = move.after.split(" ");
    parts[1] = move.color;
    parts[3] = "-";
    if (new Chess(parts.join(" ")).moves().some((m) => m.endsWith("#")))
      return "mate threat";
  }
  return sacrifice(move) ? "sacrifice" : null;
}
export function trickyIdea(move, bestUci, previous) {
  const step = Number(move.to[1]) - Number(move.from[1]);
  if (
    (move.color === "w" ? step : -step) < 0 ||
    (move.captured && previous?.uci?.slice(2, 4) === move.to)
  )
    return null;
  const idea = threat(move);
  if (!idea || !bestUci) return null;
  const best = new Chess(move.before).move(bestUci);
  return threat(best) === idea ? null : idea;
}
