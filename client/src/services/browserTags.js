import { Chess } from "chess.js";
import { createBook } from "../../../shared/tactics.mjs";
import openings from "../../../shared/openings.txt?raw";
import { gradeMove, scaleFor } from "../../../shared/grading.mjs";
import { buildRow, collectTags } from "../../../shared/quickTags.mjs";
import { browserSearch } from "./browserEngine";

export const isBook = createBook(openings);
const grade = (input) => gradeMove({ ...input, isBook });
function moveRow(input) {
  if (!input.before.pv[0]) throw Error("No legal continuation for this move.");
  return buildRow(input, grade, scaleFor("Stockfish 19"));
}
export function browserTags({ fen, moves, from, settings, signal, onTag }) {
  signal.throwIfAborted();
  const board = new Chess(fen);
  const history = new Array(moves.length);
  // collectTags visits successive positions in order. Advance a single
  // board to maintain repetition history in linear time.
  let ply = 0;
  const evaluate = (i) => {
    while (ply < i) {
      history[ply] = board.move(moves[ply]);
      ply++;
    }
    return browserSearch({
      board,
      fen,
      moves: moves.slice(0, i),
      settings,
      signal,
      quick: true,
      allowClaim: i === moves.length,
    });
  };
  return collectTags({
    history,
    moves,
    from,
    settings,
    evaluate,
    moveRow,
    signal,
    onTag,
  });
}
