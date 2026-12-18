import { SquareTag } from "../analysis/MoveTag";
import { useId, useState, useMemo } from "react";
import { Chessboard } from "react-chessboard";
import { Chess } from "chess.js";
import { useUI } from "../../stores/ui";
import { Modal } from "../ui/common";
import { Sculpted, sculptedPieces } from "./Sculpted";
export const themes = {
  Forest: ["#ebecd0", "#759656"],
  Ocean: ["#e0e7ef", "#59809c"],
  Walnut: ["#f1d7af", "#ad7c56"],
  Slate: ["#d6dbda", "#747e83"],
};
export const glyphs = {
  wP: "♙",
  wK: "♔",
  wQ: "♕",
  wB: "♗",
  wN: "♘",
  wR: "♖",
  bP: "♟",
  bK: "♚",
  bQ: "♛",
  bB: "♝",
  bN: "♞",
  bR: "♜",
};
const typePieces = Object.fromEntries(
  Object.keys(glyphs).map((k) => [
    k,
    () => <span className={"piece " + k[0]}>{glyphs["b" + k[1]]}</span>,
  ]),
);
export function BoardView({
  fen,
  orientation = "white",
  last,
  tag,
  onMove,
  arrows = [],
  mini = false,
  editing,
}) {
  const id = useId(),
    { board, pieces, animate } = useUI();
  const [selected, select] = useState(null),
    [marked, mark] = useState([]),
    [promotion, promote] = useState(null);
  const [light, dark] = themes[board];
  const game = useMemo(() => (editing ? null : new Chess(fen)), [fen, editing]);
  const active = selected && selected.fen === fen ? selected.square : null;
  const styles = {};
  if (last)
    for (const sq of [last.slice(0, 2), last.slice(2, 4)])
      styles[sq] = { backgroundColor: mini ? "#26c2c5" : "#c8d94c" };
  if (game?.inCheck()) {
    const king = game
      .board()
      .flat()
      .find((p) => p?.type === "k" && p.color === game.turn());
    styles[king.square] = {
      background: "radial-gradient(#f33 5%,#e63636a0 40%,transparent 75%)",
    };
  }
  if (active) {
    styles[active] = { backgroundColor: "#f1da5d" };
    for (const move of game.moves({ square: active, verbose: true }))
      styles[move.to] = {
        backgroundImage: move.captured
          ? "radial-gradient(transparent 56%,#1116 58%)"
          : "radial-gradient(#1115 21%,transparent 23%)",
      };
  }
  for (const s of marked) styles[s] = { backgroundColor: "#eb875c" };
  function attempt(from, to) {
    if (!onMove || !from || !to) return false;
    const m = game
      .moves({ square: from, verbose: true })
      .find((x) => x.to === to);
    if (!m) return false;
    select(null);
    mark([]);
    if (m.promotion) {
      promote({ from, to });
      return false;
    }
    onMove(m.san);
    return true;
  }
  const options = {
    id,
    position: editing?.map || fen,
    boardOrientation: orientation,
    showNotation: !mini,
    allowDragging: !!onMove,
    showAnimations: animate && !editing,
    animationDurationInMs: 150,
    allowDrawingArrows: !!onMove,
    arrows,
    lightSquareStyle: { backgroundColor: light },
    darkSquareStyle: { backgroundColor: dark },
    squareStyles: styles,
    boardStyle: { borderRadius: "5px" },
    ...(pieces === "Sculpted"
      ? { pieces: sculptedPieces }
      : pieces === "Type"
        ? { pieces: typePieces }
        : {}),
    onSquareClick: ({ square }) => {
      if (editing) return editing.place(square);
      if (!onMove || attempt(active, square)) return;
      select(
        active !== square && game.get(square)?.color === game.turn()
          ? { square, fen }
          : null,
      );
    },
    onSquareRightClick: ({ square }) => {
      if (onMove)
        mark((p) =>
          p.includes(square) ? p.filter((s) => s !== square) : [...p, square],
        );
    },
    onPieceDrop: ({ sourceSquare, targetSquare }) =>
      attempt(sourceSquare, targetSquare),
  };
  return (
    <div className="boardView">
      <Chessboard options={options} />
      <SquareTag last={last} value={tag} orientation={orientation} />
      {promotion && (
        <Modal title="Choose promotion" close={() => promote(null)}>
          <div className="row center">
            {["q", "r", "b", "n"].map((p) => (
              <button
                key={p}
                onClick={() => {
                  onMove(
                    new Chess(fen).move({ ...promotion, promotion: p }).san,
                  );
                  promote(null);
                }}
              >
                <PieceIcon code={game.turn() + p.toUpperCase()} />
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
export function PieceIcon({ code }) {
  const style = useUI((s) => s.pieces);
  return style === "Sculpted" ? (
    <span className="pieceIcon">
      <Sculpted code={code} />
    </span>
  ) : (
    glyphs[code]
  );
}
export function Editor({ fen, apply }) {
  const b = new Chess(fen);
  const [map, setMap] = useState(() =>
    Object.fromEntries(
      b
        .board()
        .flat()
        .filter(Boolean)
        .map((p) => [p.square, { pieceType: p.color + p.type.toUpperCase() }]),
    ),
  );
  const [piece, choose] = useState("wP"),
    [turn, side] = useState(b.turn()),
    [rights, castle] = useState(fen.split(" ")[2]);
  function place(s) {
    const next = { ...map };
    if (!piece || map[s]?.pieceType === piece) delete next[s];
    else next[s] = { pieceType: piece };
    setMap(next);
  }
  function save() {
    const rows = Array.from({ length: 8 }, (_, i) =>
      Array.from("abcdefgh", (f) => {
        const p = map[f + (8 - i)]?.pieceType;
        return !p ? "1" : p[0] === "w" ? p[1] : p[1].toLowerCase();
      })
        .join("")
        .replace(/1+/g, (s) => s.length),
    ).join("/");
    apply(
      rows +
        " " +
        turn +
        " " +
        ("KQkq"
          .split("")
          .filter((k) => rights.includes(k))
          .join("") || "-") +
        " - 0 1",
    );
  }
  return (
    <>
      <div className="row wrap palette">
        {[...Object.keys(glyphs), ""].map((k) => (
          <button
            key={k}
            className={piece === k ? "active" : ""}
            onClick={() => choose(k)}
          >
            {k ? <PieceIcon code={k} /> : "Erase"}
          </button>
        ))}
        <button onClick={() => setMap({})}>Clear</button>
      </div>
      <BoardView editing={{ map, place }} />
      <div className="row wrap">
        <select value={turn} onChange={(e) => side(e.target.value)}>
          <option value="w">White to move</option>
          <option value="b">Black to move</option>
        </select>
        Castling{" "}
        {Array.from("KQkq", (k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={rights.includes(k)}
              onChange={() =>
                castle(rights.includes(k) ? rights.replace(k, "") : rights + k)
              }
            />
            {k}
          </label>
        ))}
      </div>
      <button className="primary" onClick={save}>
        Use position
      </button>
    </>
  );
}
