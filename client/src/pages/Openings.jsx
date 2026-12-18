import { useState } from "react";
import { Chess } from "chess.js";
import { Undo2, RotateCcw, FlipVertical2 } from "lucide-react";
import { BoardView } from "../components/chess/BoardView";
import { Empty, State, Select } from "../components/ui/common";
import { fmt, useData } from "../services/api";
export default function Openings() {
  const [moves, set] = useState([]),
    [opening, pick] = useState(""),
    [flip, rotate] = useState(false),
    [search, filter] = useState("");
  const all = useData("/stats/openings"),
    query = useData("/stats/openings", { moves: moves.join(" "), opening });
  const b = new Chess();
  moves.forEach((m) => b.move(m));
  function play(san) {
    if (moves.length < 40) set([...moves, san]);
  }
  return (
    <div className="stack">
      <div className="duo">
        <div className="stack">
          <BoardView
            fen={b.fen()}
            orientation={flip ? "black" : "white"}
            onMove={play}
          />
          <div className="row wrap">
            <button
              disabled={!moves.length}
              onClick={() => set(moves.slice(0, -1))}
            >
              <Undo2 />
              Back
            </button>
            <button onClick={() => set([])}>
              <RotateCcw />
              Reset
            </button>
            <button title="Flip board" onClick={() => rotate(!flip)}>
              <FlipVertical2 />
            </button>
            <small>{moves.join(" ")}</small>
          </div>
        </div>
        <section className="panel stack">
          <h2>Personal repertoire</h2>
          <Select
            label="Opening"
            value={opening}
            empty="All openings"
            options={(all.data?.openings || [])
              .filter((d) => d.name !== "Unclassified")
              .map((o) => o.name)}
            onChange={(v) => {
              pick(v);
              set([]);
            }}
          />
          {!query.data ? (
            <State query={query} />
          ) : (
            <>
              <small>
                {query.data.total.games} matching games · first 40 plies
              </small>
              {query.data.next.length ? (
                query.data.next.map((d) => (
                  <button
                    key={d.name}
                    className="line"
                    onClick={() => play(d.name)}
                  >
                    <b>{d.name}</b>
                    <small>
                      {d.games} ·{" "}
                      {Math.round((100 * d.games) / query.data.total.games)}%
                    </small>
                    <div className="wdl">
                      {["win", "draw", "loss"].map((k) => (
                        <span
                          key={k}
                          className={k}
                          style={{ width: (d[k] * 100) / d.games + "%" }}
                          title={k + " " + d[k]}
                        >
                          {d[k] || ""}
                        </span>
                      ))}
                    </div>
                  </button>
                ))
              ) : (
                <Empty title="No further moves in your games" />
              )}
            </>
          )}
        </section>
      </div>
      <section className="panel stack">
        <div className="row between wrap">
          <h2>Opening results</h2>
          <input
            value={search}
            onChange={(e) => filter(e.target.value)}
            placeholder="Filter by opening or ECO"
          />
        </div>
        <div className="tableBox">
          <table>
            <thead>
              <tr>
                {[
                  "Opening",
                  "Games",
                  "Win",
                  "White",
                  "Black",
                  "Accuracy",
                  "Most played lines",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {all.data?.openings
                .filter((o) =>
                  (o.name + " " + o.eco)
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((o) => (
                  <tr key={o.name}>
                    <td>
                      {o.eco} {o.name}
                    </td>
                    <td>{o.games}</td>
                    <td>{fmt(o.winRate, "%")}</td>
                    {["white", "black"].map((c) => (
                      <td key={c}>
                        {fmt(o.sides[c]?.winRate, "%")} (
                        {o.sides[c]?.games || 0})
                      </td>
                    ))}
                    <td>
                      {fmt(o.accuracy, "%")} ({o.analyzed})
                    </td>
                    <td>
                      {o.variations.map(([line, n]) => (
                        <button
                          key={line}
                          onClick={() => {
                            const b = new Chess();
                            try {
                              line.split(" ").forEach((m) => b.move(m));
                              set(b.history());
                              pick(o.name === "Unclassified" ? "" : o.name);
                              window.scrollTo(0, 0);
                            } catch {
                              set([]);
                            }
                          }}
                        >
                          {line} · {n}
                        </button>
                      ))}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
