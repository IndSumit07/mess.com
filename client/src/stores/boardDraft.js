import { Chess } from "chess.js";
import { toast } from "sonner";

const keyFor = (profileId) => "mess.com:board:v1:" + profileId;
const memory = new Map();

function validateLine(start, moves) {
  if (!Array.isArray(moves)) throw Error("Missing moves");
  const game = new Chess(start);
  for (const move of moves) {
    if (typeof move !== "string" || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move))
      throw Error("Invalid move");
    game.move(move);
  }
}

export function readBoardDraft(profileId) {
  if (!profileId) return null;
  const key = keyFor(profileId);
  try {
    const raw = memory.get(key) ?? localStorage.getItem(key);
    if (!raw) return null;
    const { start, main, variation, ply, flip, orientation, live } =
      JSON.parse(raw);
    if (typeof start !== "string") return null;
    validateLine(start, main);
    if (variation) validateLine(start, variation);
    const line = variation || main;
    if (!Number.isInteger(ply) || ply < 0 || ply > line.length) return null;
    return {
      base: { start, moves: main },
      line,
      ply,
      flip: Boolean(flip),
      orientation,
      live: live !== false,
    };
  } catch {
    // An invalid browser draft must never prevent the board from opening.
    return null;
  }
}

export function writeBoardDraft(
  profileId,
  { base, line, ply, flip, orientation, live },
) {
  if (!profileId) return;
  const key = keyFor(profileId);
  const raw = JSON.stringify({
    start: base.start,
    main: base.moves,
    variation: line === base.moves ? undefined : line,
    ply,
    flip,
    orientation,
    live,
  });
  try {
    localStorage.setItem(key, raw);
    memory.delete(key);
  } catch {
    if (!memory.has(key))
      toast.warning(
        "Browser storage unavailable. Use Save position before refreshing.",
      );
    memory.set(key, raw);
  }
}
