import { readFileSync } from "node:fs";
import { createBook } from "../../../shared/tactics.mjs";
export { pieceOffer, trickyIdea, sacrifice } from "../../../shared/tactics.mjs";
export const isBook = createBook(
  readFileSync(
    new URL("../../../shared/openings.txt", import.meta.url),
    "utf8",
  ),
);
