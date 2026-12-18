import { useState, useRef } from "react";
import { Link } from "react-router-dom";
import {
  Pencil,
  Trash2,
  Copy,
  Download,
  Play,
  ArrowUpRight,
  Star,
} from "lucide-react";
import { BoardView } from "../components/chess/BoardView";
import { Empty, Modal, Pages, Select, State } from "../components/ui/common";
import {
  api,
  act,
  date,
  gamePGN,
  refresh,
  score,
  useData,
  copy,
} from "../services/api";
const types = [
  "Queen sacrifice",
  "Rook sacrifice",
  "Tactical combination",
  "Checkmate",
  "Positional masterpiece",
  "Defensive resource",
  "Endgame technique",
];
export function SaveMark({ mark = {}, close, gameId, plyIndex, san }) {
  const [tags, set] = useState(mark.tags || []);
  async function save(e) {
    e.preventDefault();
    const values = { ...Object.fromEntries(new FormData(e.target)), tags };
    await act(async () => {
      if (mark._id) await api.patch("/brilliant-moves/" + mark._id, values);
      else await api.post("/brilliant-moves", { gameId, plyIndex, ...values });
      refresh("/brilliant", "/dashboard");
      close();
    }, "Brilliant move saved");
  }
  return (
    <Modal
      title={
        "!!  " +
        (san || mark.san) +
        " · " +
        (mark._id ? "Edit moment" : "Save as Brilliant")
      }
      close={close}
    >
      <form className="stack" onSubmit={save}>
        <input
          name="title"
          placeholder="Personal title"
          defaultValue={mark.title}
          maxLength={120}
        />
        <textarea
          name="notes"
          placeholder="What made this move special?"
          defaultValue={mark.notes}
          maxLength={5000}
        />
        <div className="row wrap">
          {types.map((t) => (
            <button
              type="button"
              key={t}
              className={tags.includes(t) ? "active" : ""}
              onClick={() =>
                set(
                  tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t],
                )
              }
            >
              {t}
            </button>
          ))}
        </div>
        <button className="primary">Save move</button>
      </form>
    </Modal>
  );
}
function Card({ m, compact }) {
  const [edit, set] = useState(false),
    [before, replay] = useState(false),
    ref = useRef();
  const link = "/board/" + m.gameId + "?ply=" + m.plyIndex;
  function png() {
    act(async () => {
      const { toPng } = await import("html-to-image");
      const a = document.createElement("a");
      a.href = await toPng(ref.current, { pixelRatio: 2, skipFonts: true });
      a.download = m.san + ".png";
      a.click();
    });
  }
  return (
    <section className="panel stack">
      <div className="row between">
        <h3>
          {m.moveNumber}
          {m.color === "w" ? ". " : "… "}
          {m.san} <b className="gem">!!</b>
        </h3>
        <span>{score(m.evaluation)}</span>
      </div>
      <Link to={link}>
        <div ref={ref} className="w-full">
          <BoardView
            mini
            fen={before ? m.fenBefore : m.fenAfter}
            last={before ? null : m.uci}
            orientation={m.color === "w" ? "white" : "black"}
          />
        </div>
      </Link>
      <div>
        <Link to={link}>
          <strong>{m.title || "vs " + m.opponent}</strong>
          <ArrowUpRight />
        </Link>
        <small>
          {m.title && "vs " + m.opponent + " · "}
          {date(m.gameDate)} · {m.opening || "Unclassified"}
        </small>
      </div>
      {!compact && (
        <>
          <p>{m.notes}</p>
          <div className="row wrap">
            {m.tags.map((t) => (
              <small key={t} className="pill">
                {t}
              </small>
            ))}
          </div>
          <div className="row wrap tools">
            <button
              onClick={() => {
                replay(true);
                setTimeout(() => replay(false), 750);
              }}
            >
              <Play />
              Replay
            </button>
            <button title="Edit move" onClick={() => set(true)}>
              <Pencil />
            </button>
            <button title="Copy FEN" onClick={() => copy(m.fenAfter)}>
              <Copy />
              FEN
            </button>
            <button onClick={() => gamePGN(m)}>PGN</button>
            <button title="Export PNG" onClick={png}>
              <Download />
            </button>
            <button
              title="Remove"
              onClick={() =>
                confirm("Remove this move from your collection?") &&
                act(async () => {
                  await api.delete("/brilliant-moves/" + m._id);
                  refresh("/brilliant", "/dashboard");
                })
              }
            >
              <Trash2 />
            </button>
          </div>
        </>
      )}
      {edit && <SaveMark mark={m} close={() => set(false)} />}
    </section>
  );
}
export function Gallery({ items, compact }) {
  return (
    <div className="gallery">
      {items.map((m) => (
        <Card key={m._id} m={m} compact={compact} />
      ))}
    </div>
  );
}
function DetectedMoves() {
  const [page, go] = useState(1);
  const query = useData("/brilliant-moves/detected", { page, limit: 6 });
  if (!query.data) return <State query={query} />;
  const { items, total } = query.data;
  return (
    <section className="panel stack detectedMoves">
      <div className="row between">
        <h3>
          <b className="gem">!!</b> Detected in your reviews
        </h3>
        <b>{total}</b>
      </div>
      {total === 0 && (
        <small>
          No Brilliant tags on your moves yet. Analyze a completed game to check
          for sound sacrifices.
        </small>
      )}
      {items.map((m) => (
        <Link
          className="row between"
          key={m.gameId + "-" + m.plyIndex}
          to={"/board/" + m.gameId + "?ply=" + m.plyIndex}
        >
          <div className="grow">
            <strong>
              {m.moveNumber}
              {m.color === "w" ? ". " : "… "}
              {m.san} <b className="gem">!!</b> vs {m.opponent}
            </strong>
            <small>{m.reason}</small>
          </div>
          <ArrowUpRight />
        </Link>
      ))}
      <Pages data={query.data} go={go} />
    </section>
  );
}
export default function Brilliant() {
  const [page, go] = useState(1),
    [tag, set] = useState(""),
    query = useData("/brilliant-moves", { page, tag, limit: 12 });
  return (
    <div className="stack">
      <DetectedMoves />
      <div className="row between wrap">
        <h2>
          <b className="gem">!!</b> Your collection
        </h2>
        <Select
          label="Move type"
          value={tag}
          onChange={(v) => {
            set(v);
            go(1);
          }}
          options={types}
          empty="All move types"
        />
      </div>
      {!query.data ? (
        <State query={query} />
      ) : query.data.items.length ? (
        <>
          <Gallery items={query.data.items} />
          <Pages data={query.data} go={go} />
        </>
      ) : (
        <Empty icon={Star} title="No saved moves yet">
          Open a game, select a move and choose Save as Brilliant.
          <Link className="btn" to="/games">
            Browse games
          </Link>
        </Empty>
      )}
    </div>
  );
}
