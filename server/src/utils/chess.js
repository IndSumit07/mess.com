import { Chess, DEFAULT_POSITION, validateFen } from "chess.js";
import { fail } from "../config/index.js";
export const uci = (m) => m.from + m.to + (m.promotion || "");
export function position(fen = DEFAULT_POSITION) {
  if (
    typeof fen !== "string" ||
    fen.length > 120 ||
    fen.trim() !== fen ||
    fen.includes("  ") ||
    !/^[prnbqkPRNBQK1-8/]+ [wb] (?:-|K?Q?k?q?) (?:-|[a-h][36]) \d{1,5} [1-9]\d{0,4}$/.test(
      fen,
    ) ||
    !validateFen(fen).ok
  )
    fail("Invalid FEN");
  const board = new Chess(fen),
    turn = board.turn(),
    pieces = board.board().flat().filter(Boolean);
  for (const side of ["b", "w"]) {
    const group = pieces.filter((x) => x.color === side);
    if (
      group.length > 16 ||
      group.filter((x) => x.type === "p").length > 8 ||
      (side !== turn &&
        board.isAttacked(group.find((x) => x.type === "k").square, turn))
    )
      fail("Illegal position. Check kings and side to move.");
  }
  for (const [flag, square] of Object.entries({
    K: "h1",
    Q: "a1",
    k: "h8",
    q: "a8",
  })) {
    const c = square[1] === "1" ? "w" : "b",
      rook = board.get(square),
      king = board.get("e" + square[1]);
    if (
      fen.split(" ")[2].includes(flag) &&
      (rook?.type !== "r" ||
        rook.color !== c ||
        king?.type !== "k" ||
        king.color !== c)
    )
      fail("Invalid castling rights");
  }
  const ep = fen.split(" ")[3];
  if (ep !== "-") {
    const passed = board.get(ep[0] + (turn === "w" ? "5" : "4"));
    if (board.get(ep) || passed?.type !== "p" || passed.color === turn)
      fail("Invalid en passant square");
  }
  return board;
}
export function parseGame(pgn) {
  if (!pgn || pgn.length > 200000) fail("Missing or oversized PGN");
  const board = new Chess();
  try {
    board.loadPgn(pgn);
  } catch {
    fail("PGN contains an illegal move or invalid headers");
  }
  const moves = board.history({ verbose: true }),
    start = moves[0]?.before || board.fen();
  position(start);
  return { board, moves, start };
}
export function replay(start, moves) {
  const board = position(start);
  for (const m of moves) {
    try {
      board.move(m);
    } catch {
      fail("Invalid move sequence");
    }
  }
  return board;
}
export { sanLine, terminal } from "../../../shared/position.mjs";
