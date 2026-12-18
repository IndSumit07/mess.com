import { Star, ThumbsUp, Check, BookOpen, X, WandSparkles } from "lucide-react";
export const tags = {
  Brilliant: [
    "#15a8a8",
    "!!",
    "Potential Brilliant · a sound material sacrifice",
  ],
  Great: ["#388dda", "!", "A critical move that saves or wins the game"],
  Tricky: [
    "#9655cd",
    WandSparkles,
    "A surprising tactical threat or sacrifice",
  ],
  Best: ["#6b9c34", Star, "The best move or no estimated loss"],
  Excellent: ["#77a84a", ThumbsUp, "Very close to the best move"],
  Good: ["#658774", Check, "A small loss of expected score"],
  Book: ["#ae8056", BookOpen, "A known opening move"],
  Inaccuracy: ["#d9a124", "?!", "A noticeable loss of expected score"],
  Mistake: ["#e47b22", "?", "A significant loss of expected score"],
  Miss: ["#cf5154", X, "A missed opportunity after an opponent's error"],
  Blunder: ["#e03442", "??", "A severe loss of expected score"],
};
export function MoveTag({ value, reason, label = false }) {
  if (!tags[value]) return null;
  const [color, Symbol, detail] = tags[value];
  return (
    <span
      className="moveTag"
      data-tag={value}
      title={value + " · " + (reason || detail)}
      aria-label={value}
      role="img"
    >
      <span
        className="tagIcon"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      >
        {typeof Symbol === "string" ? (
          Symbol
        ) : (
          <Symbol
            strokeWidth={3}
            fill={value === "Best" ? "currentColor" : "none"}
          />
        )}
      </span>
      {label && value}
    </span>
  );
}
export function SquareTag({ value, last, orientation }) {
  if (!last || !value) return null;
  const file = last.charCodeAt(2) - 97,
    rank = Number(last[3]) - 1;
  const [col, row] =
    orientation === "white" ? [file, 7 - rank] : [7 - file, rank];
  return (
    <span
      className="squareTag"
      data-square-tag={last.slice(2, 4)}
      style={{
        left: (col + 1) * 12.5 + "%",
        top: row * 12.5 + "%",
        transform:
          "translate(" +
          (col === 7 ? "-100%" : "-62%") +
          "," +
          (row === 0 ? "0%" : "-38%") +
          ")",
      }}
    >
      <MoveTag value={value} />
    </span>
  );
}
