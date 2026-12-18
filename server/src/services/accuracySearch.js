import { Stockfish } from "../engine/stockfish.manager.js";
import { fail } from "../config/index.js";
import { uci } from "../utils/chess.js";

export const accuracyProfile = Object.freeze({
  nodes: 4000,
  threads: 1,
  hash: 256,
  multiPV: 1,
  showWdl: true,
  timeoutMs: 120000,
});
const evaluation = ({ cp, mate, depth, nodes }) => ({ cp, mate, depth, nodes });

// Match the lab's ordering and hash state without allowing live searches or
// MultiPV comparisons to interfere. A single worker is scoped to this pass.
export async function accuracyInputs({ moves, start, board }, signal) {
  const worker = new Stockfish(accuracyProfile);
  const history = moves.map(uci);
  const search = async (index, rootMove) => {
    signal.throwIfAborted();
    const [line] = await worker.search({
      fen: start,
      moves: history.slice(0, index),
      newGame: index === 0 && !rootMove,
      signal,
      rootMove,
      allowClaim:
        index === history.length && board.getHeaders().Result === "1/2-1/2",
    });
    return line;
  };
  try {
    const inputs = [];
    let before = await search(0);
    for (let i = 0; i < history.length; i++) {
      if (!before.pv[0]) fail("Game continues after a terminal position");
      // The fitted run also searched the played move at the root. Its value
      // is not the post-move evaluation, but the search primes the next position.
      await search(i, history[i]);
      const after = await search(i + 1);
      inputs.push({
        before: evaluation(before),
        after: evaluation(after),
        bestUci: before.pv[0],
      });
      before = after;
    }
    return inputs;
  } finally {
    worker.close();
  }
}
