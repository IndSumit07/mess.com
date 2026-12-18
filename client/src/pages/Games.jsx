import { browserOnly } from "../services/api";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bookmark,
  Copy,
  Download,
  ExternalLink,
  Rows3,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  ArrowDownUp,
  Play,
  RotateCcw,
  ChevronRight,
} from "lucide-react";
import {
  api,
  act,
  date,
  accuracyText,
  gamePGN,
  refresh,
  useData,
} from "../services/api";
import { Avatar, Empty, Pages, Select, State } from "../components/ui/common";
const fields = [
  ["timeClass", "Time control", ["bullet", "blitz", "rapid", "daily"]],
  ["result", "Result", ["win", "loss", "draw"]],
  ["playerColor", "Color", ["white", "black"]],
  [
    "rated",
    "Format",
    [
      ["true", "Rated"],
      ["false", "Unrated"],
    ],
  ],
  [
    "analyzed",
    "Review",
    [
      ["true", "Analyzed"],
      ["false", "Not analyzed"],
    ],
  ],
  ["isBookmarked", "All games", [["true", "Bookmarks"]]],
];
export function GameList({
  items,
  compact = false,
  cards = false,
  selected = [],
  toggle,
}) {
  if (!items.length)
    return (
      <Empty title="No matching games">
        Try changing your filters or syncing your archive.
      </Empty>
    );
  return (
    <div className={"gameList " + (cards ? "gameCards" : "")}>
      {items.map((g) => {
        const url = "/board/" + g._id,
          can = g.analysisStatus !== "unsupported",
          opp = g[g.playerColor === "white" ? "blackPlayer" : "whitePlayer"],
          duration = g.startTime
            ? (Date.parse(g.endTime) - Date.parse(g.startTime)) / 1000
            : null;
        return (
          <article key={g._id}>
            <div className="row gameRow">
              {!compact && !browserOnly && (
                <input
                  aria-label={"Select game against " + g.opponent}
                  type="checkbox"
                  disabled={!can}
                  checked={selected.includes(g._id)}
                  onChange={() => toggle(g._id)}
                />
              )}
              <Avatar user={opp} />
              <div className="player">
                <strong>
                  {g.opponent} <small>{g.opponentRating}</small>
                </strong>
                <small>
                  {g.playerColor === "white" ? "○" : "●"}{" "}
                  {g[g.playerColor + "Player"].username} · {g.playerRating}{" "}
                  {g.ratingChange != null && "(" + g.ratingChange + ")"}
                </small>
              </div>
              <span className={"pill " + g.result}>{g.result}</span>
              <div className="opening">
                <strong>{g.opening || g.rules}</strong>
                <small>
                  {g.eco} {g.moveCount} moves · {g.rated ? "Rated" : "Unrated"}
                </small>
              </div>
              <div>
                <strong className="capitalize">
                  {g.timeClass} · {g.timeControl}
                </strong>
                <small>
                  {date(g.endTime)}
                  {duration > 0
                    ? " · " +
                      (duration < 60
                        ? duration + "s"
                        : Math.round(duration / 60) + "m")
                    : ""}
                </small>
              </div>
              <div className="accuracy">
                {accuracyText(g.summary?.accuracy)}
                <small>{g.analysisStatus}</small>
              </div>
              {can ? (
                <Link className="btn" to={url}>
                  {g.summary ? "Review" : "Analyze"}
                  <ChevronRight />
                </Link>
              ) : (
                <a
                  className="btn"
                  href={g.chessGameUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Original
                </a>
              )}
            </div>
            {!compact && (
              <div className="row tools">
                <button
                  title="Bookmark game"
                  className={g.isBookmarked ? "accent" : ""}
                  onClick={() =>
                    act(async () => {
                      await api.patch("/games/" + g._id + "/bookmark", {
                        isBookmarked: !g.isBookmarked,
                      });
                      refresh("/games");
                    })
                  }
                >
                  <Bookmark fill={g.isBookmarked ? "currentColor" : "none"} />
                </button>
                <a
                  title="View on Chess.com"
                  href={g.chessGameUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink />
                </a>
                <button title="Copy PGN" onClick={() => gamePGN(g)}>
                  <Copy />
                </button>
                <button title="Download PGN" onClick={() => gamePGN(g, true)}>
                  <Download />
                </button>
                {!browserOnly && g.summary && (
                  <button
                    disabled={g.summary.depth >= 26}
                    onClick={() =>
                      act(async () => {
                        await api.post("/analysis/game/" + g._id, {
                          settings: {
                            preset: "Custom",
                            depth: Math.min(
                              26,
                              Math.max(22, g.summary.depth + 2),
                            ),
                          },
                          force: true,
                        });
                        refresh("/games", "/analysis");
                      }, "Deeper review queued")
                    }
                  >
                    <RotateCcw /> Deeper review
                  </button>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
export default function Games() {
  const [params, set] = useSearchParams(),
    q = Object.fromEntries(params);
  const [cards, setCards] = useState(false),
    [show, setShow] = useState(false),
    [selected, select] = useState([]);
  const games = useData("/games", q, { refetchInterval: 12000 }),
    jobs = useData(
      "/analysis/jobs",
      { active: true, limit: 50 },
      { refetchInterval: 5000 },
    );
  function update(k, v) {
    const next = new URLSearchParams(params);
    if (k !== "page") next.delete("page");
    if (v) next.set(k, v);
    else next.delete(k);
    set(next, { replace: true });
  }
  function toggle(id) {
    select((s) =>
      s.includes(id) ? s.filter((i) => i !== id) : [...s, id].slice(0, 50),
    );
  }
  function queue() {
    act(async () => {
      await api.post("/analysis/batch", { ids: selected });
      select([]);
      refresh("/analysis", "/games");
    }, "Selection submitted for review");
  }
  return (
    <div className="stack">
      <div className="row wrap">
        <div className="input grow">
          <Search />
          <input
            placeholder="Opponent, opening or ECO"
            value={q.search || ""}
            onChange={(e) => update("search", e.target.value)}
          />
        </div>
        <button className={show ? "active" : ""} onClick={() => setShow(!show)}>
          <SlidersHorizontal />
          Filters
        </button>
        <Select
          label="Sort by"
          value={q.sort || "endTime"}
          onChange={(v) => update("sort", v)}
          options={Object.entries({
            endTime: "Date",
            playerRating: "Rating",
            opponent: "Opponent",
            opponentRating: "Opponent rating",
            moveCount: "Length",
            "summary.accuracy": "Accuracy",
          })}
        />
        <button
          title="Reverse sort"
          onClick={() => update("order", q.order === "asc" ? "desc" : "asc")}
        >
          <ArrowDownUp />
        </button>
        <button title="Change view" onClick={() => setCards(!cards)}>
          {cards ? <Rows3 /> : <LayoutGrid />}
        </button>
      </div>
      {show && (
        <section className="panel row wrap">
          {fields.map(([k, t, opts]) => (
            <Select
              key={k}
              label={t}
              value={q[k]}
              options={opts}
              empty={t}
              onChange={(v) => update(k, v)}
            />
          ))}
          {["opponent", "opening", "from", "to"].map((k) => (
            <label className="row capitalize" key={k}>
              {k}
              <input
                value={q[k] || ""}
                onChange={(e) => update(k, e.target.value)}
                type={["from", "to"].includes(k) ? "date" : "text"}
              />
            </label>
          ))}
          <button onClick={() => set({})}>Clear filters</button>
        </section>
      )}
      {!!jobs.data?.items.length && (
        <section className="panel stack">
          <h3>Analysis queue · {jobs.data.total}</h3>
          {jobs.data.items.map((j) => (
            <div key={j._id} className="row">
              <Link to={"/board/" + j.gameId}>
                {j.analysisSettings.preset} · {j.status}
              </Link>
              <progress max="100" value={j.progress} />
              {j.progress}%
              <button
                onClick={() =>
                  act(async () => {
                    await api.post("/analysis/jobs/" + j._id + "/cancel");
                    refresh("/analysis");
                  })
                }
              >
                Cancel
              </button>
            </div>
          ))}
        </section>
      )}
      {games.data ? (
        <>
          <div className="row between">
            <small>{games.data.total} games</small>
            {!browserOnly && (
              <button
                onClick={() =>
                  select(
                    selected.length
                      ? []
                      : games.data.items
                          .filter((g) => g.analysisStatus !== "unsupported")
                          .map((g) => g._id),
                  )
                }
              >
                {selected.length ? "Clear selection" : "Select page"}
              </button>
            )}
            {!!selected.length && (
              <button className="primary" onClick={queue}>
                <Play />
                Analyze {selected.length}
              </button>
            )}
          </div>
          <GameList
            items={games.data.items}
            cards={cards}
            selected={selected}
            toggle={toggle}
          />
          <Pages data={games.data} go={(p) => update("page", p)} />
        </>
      ) : (
        <State query={games} />
      )}
    </div>
  );
}
