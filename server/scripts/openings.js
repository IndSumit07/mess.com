// Public-domain opening sequences, https://github.com/lichess-org/chess-openings (CC0).
// Run with node server/scripts/openings.js to regenerate the local lookup table.
import { Chess } from "chess.js";
import { writeFile } from "node:fs/promises";
const revision = "48a8c0e733facfdc9a3723fe882e51ec28014074";
const book = new Map();
for (const volume of "abcde") {
  const url =
    "https://raw.githubusercontent.com/lichess-org/chess-openings/" +
    revision +
    "/" +
    volume +
    ".tsv";
  const response = await fetch(url);
  if (!response.ok) throw Error("Opening data unavailable: " + response.status);
  const rows = (await response.text()).trim().split(/\r?\n/).slice(1);
  for (const row of rows) {
    const [, , pgn] = row.split("\t");
    const game = new Chess();
    for (const san of pgn
      .replace(/\d+\.+/g, "")
      .trim()
      .split(/\s+/)) {
      const position = game.hash();
      const move = game.move(san);
      if (!book.has(position)) book.set(position, new Set());
      book.get(position).add(move.lan);
    }
  }
  console.log(volume, rows.length, "lines");
}
const data = [...book]
  .map(([key, moves]) => [key, ...moves].join(" "))
  .join("\n");
await writeFile(
  new URL("../../shared/openings.txt", import.meta.url),
  data + "\n",
);
console.log(book.size, "positions");
