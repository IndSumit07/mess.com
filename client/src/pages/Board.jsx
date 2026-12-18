import { useBrowserReview } from "../hooks/useBrowserReview";
import { browserOnly } from "../services/api";
import { MoveTag } from "../components/analysis/MoveTag";
import { useLineTags } from "../hooks/useLineTags";
import { useState, useMemo, useEffect, useLayoutEffect, useRef } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { Chess, DEFAULT_POSITION } from "chess.js";
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Play,
  Pause,
  FlipVertical2,
  Maximize,
  Minimize,
  Ellipsis,
  Volume2,
  VolumeX,
  Undo2,
  Settings2,
  Copy,
  Square,
  BookOpen,
  Trash2,
  Save,
  Download,
  ArrowLeft,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import {
  api,
  act,
  copy,
  date,
  download,
  gamePGN,
  refresh,
  score,
  useData,
} from "../services/api";
import { BoardView, Editor, PieceIcon } from "../components/chess/BoardView";
import { useUI } from "../stores/ui";
import { readBoardDraft, writeBoardDraft } from "../stores/boardDraft";
import { useSearch } from "../hooks/useSearch";
import {
  Modal,
  State,
  Select,
  Pages,
  EngineConnection,
  Empty,
} from "../components/ui/common";
import { Graph, Review } from "../components/analysis/Review";
import { SaveMark } from "./Brilliant";
const coord = (m) => m.from + m.to + (m.promotion || "");
function read(text = DEFAULT_POSITION) {
  const b = new Chess(),
    raw = text.trim();
  if (!raw || raw.length > 200000)
    throw Error("Enter FEN or PGN up to 200,000 characters");
  if (
    raw.includes("/") &&
    !raw.includes("[") &&
    raw.split(/\s+/).length === 6 &&
    raw.split(" ")[0].split("/").length === 8
  )
    b.load(raw);
  else b.loadPgn(raw);
  const moves = b.history({ verbose: true });
  return {
    start: moves[0]?.before || b.fen(),
    moves: moves.map(coord),
    headers: b.getHeaders(),
  };
}
function make(start, list) {
  const b = new Chess(start),
    moves = list.map((m) => b.move(m));
  return { b, moves };
}
let audio;
function sound() {
  try {
    audio ??= new AudioContext();
    const osc = audio.createOscillator(),
      gain = audio.createGain();
    osc.frequency.value = 380;
    osc.frequency.exponentialRampToValueAtTime(100, audio.currentTime + 0.065);
    gain.gain.value = 0.12;
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.085);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.09);
  } catch {}
}
export default function Board({ user }) {
  const { id } = useParams(),
    game = useData("/games/" + id, {}, { enabled: !!id });
  const initial = useMemo(() => {
    try {
      return read(game.data?.pgn || DEFAULT_POSITION);
    } catch {
      return null;
    }
  }, [game.data?.pgn]);
  if (id && !game.data) return <State query={game} />;
  if (!initial || game.data?.analysisStatus === "unsupported")
    return (
      <Empty title="This game cannot be replayed as standard chess">
        <Link to="/games">Return to games</Link>
      </Empty>
    );
  return (
    <Workspace
      key={user._id + ":" + (id || "free")}
      game={game.data}
      initial={initial}
      profileId={user._id}
    />
  );
}
function Workspace({ game, initial, profileId }) {
  const id = game?._id,
    [params] = useSearchParams(),
    prefs = useUI(),
    panel = useRef(),
    boardBox = useRef();
  // Load before the first render so Stockfish only sees the resumed position.
  const [draft] = useState(() => (id ? null : readBoardDraft(profileId)));
  const [base, setBase] = useState(draft?.base ?? initial),
    [line, setLine] = useState(draft?.line ?? initial.moves),
    [ply, jump] = useState(
      draft?.ply ??
        Math.min(
          initial.moves.length,
          Math.max(0, parseInt(params.get("ply")) || 0),
        ),
    );
  const [flip, rotate] = useState(
    draft?.orientation === prefs.orientation
      ? draft.flip
      : (prefs.orientation === "Automatic"
          ? game?.playerColor
          : prefs.orientation.toLowerCase()) === "black",
  );
  const [auto, playback] = useState(false),
    [speed, setSpeed] = useState(1000),
    [size, resize] = useState(640),
    [modal, open] = useState(""),
    [tab, tabTo] = useState(id ? "Moves" : "Engine"),
    [live, enable] = useState(draft?.live ?? (!id || browserOnly)),
    [custom, setCustom] = useState({}),
    [page, goPage] = useState(1),
    [full, expand] = useState(false);
  useLayoutEffect(() => {
    if (!id) {
      writeBoardDraft(profileId, {
        base,
        line,
        ply,
        flip,
        orientation: prefs.orientation,
        live,
      });
    }
  }, [id, profileId, base, line, ply, flip, prefs.orientation, live]);
  const lite = useBrowserReview(id);
  const settings = useData("/engine/settings"),
    status = useData("/engine/status"),
    saved = useData("/positions", { page, limit: 8 }, { enabled: !id });
  const review = useData(
    "/analysis/game/" + id,
    {},
    {
      enabled: !!id,
      refetchInterval: (q) => (q.state.data?.job?.active ? 3000 : false),
    },
  );
  const marks = useData(
    "/brilliant-moves",
    { gameId: id, limit: 100 },
    { enabled: !!id },
  );
  const { job, analysis } = review.data || {},
    rows =
      job?.active && job.partial.length
        ? job.partial
        : analysis?.moveEvaluations || [];
  const { moves } = useMemo(() => make(base.start, line), [base, line]);
  const current = moves[ply - 1],
    fen = current?.after || base.start,
    orientation = flip ? "black" : "white";
  const branch = line.findIndex((m, i) => m !== base.moves[i]),
    original = branch < 0 || ply <= branch;
  const tagStart =
    id && !(browserOnly && !analysis && review.data)
      ? branch < 0
        ? line.length
        : branch
      : 0;
  const local = browserOnly || prefs.liveEngine === "browser";
  const liveSettings = (local || settings.data) && {
    ...settings.data,
    ...custom,
  };
  const liveName = local
    ? "Stockfish 19 Lite"
    : status.data?.version || "Stockfish";
  const tags = useLineTags(
    base.start,
    line,
    tagStart,
    liveSettings,
    live,
    local,
  );
  const rowAt = (i) => (i < tagStart ? rows[i] : tags.rowAt(i));
  const savedRow = rowAt(ply - 1),
    next = rowAt(ply);
  const search = useSearch(
    live && !!liveSettings,
    base.start,
    line.slice(0, ply),
    local ? liveSettings : custom,
    local,
  );
  const lines = search.lines || [],
    top = lines[0],
    evaluation = top || savedRow?.evaluationAfter || next?.evaluationBefore;
  const arrows = (lines.length ? lines.map((l) => l.pv[0]) : [next?.bestUci])
    .filter(Boolean)
    .slice(0, 3)
    .reverse()
    .map((m, i, ls) => ({
      startSquare: m.slice(0, 2),
      endSquare: m.slice(2, 4),
      color:
        i === ls.length - 1 ? "rgba(114,177,53,.85)" : "rgba(45,168,221,.52)",
    }));
  const chances = evaluation
    ? Math.max(2, Math.min(98, 100 / (1 + Math.exp(-evaluation.cp / 230))))
    : 50;
  const marked = marks.data?.items.map((m) => m.plyIndex) || [];
  function go(to, restore = false) {
    const seq = restore ? base.moves : line;
    if (restore) setLine(seq);
    const target = Math.max(0, Math.min(seq.length, to));
    if (prefs.sounds && target !== ply) sound();
    jump(target);
    playback(false);
  }
  function add(seq, from = ply) {
    const path = line.slice(0, from);
    try {
      const { b } = make(base.start, path);
      for (const san of seq) path.push(coord(b.move(san)));
      const matches = path.every((v, i) => v === line[i]);
      const updated = matches ? line : path;
      if (!id && base.moves.length === from && branch < 0)
        setBase({ ...base, moves: updated });
      setLine(updated);
      jump(path.length);
      playback(false);
      if (prefs.sounds) sound();
    } catch {
      toast.error("Illegal continuation");
    }
  }
  useEffect(() => {
    function key(e) {
      if (modal || ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName))
        return;
      if (e.key === "Escape") expand(false);
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        go(
          {
            ArrowLeft: ply - 1,
            ArrowRight: ply + 1,
            Home: 0,
            End: line.length,
          }[e.key],
        );
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => {
    if (!auto) return;
    if (ply === line.length) {
      playback(false);
      return;
    }
    const timer = setTimeout(() => {
      jump((p) => p + 1);
      if (prefs.sounds) sound();
    }, speed);
    return () => clearTimeout(timer);
  }, [auto, ply, speed, line]);
  useEffect(() => {
    const box = panel.current,
      el = box?.querySelector(".here");
    if (el) {
      const delta =
        el.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (delta < 0 || delta > box.clientHeight - 38)
        box.scrollTop += delta - box.clientHeight / 2;
    }
  }, [ply, tab]);
  function apply(text) {
    try {
      const value = read(text);
      const b = new Chess(value.start);
      for (const flag of value.start.split(" ")[2].replace("-", "")) {
        const rank = flag === flag.toUpperCase() ? "1" : "8",
          c = rank === "1" ? "w" : "b",
          k = b.get("e" + rank),
          r = b.get((flag.toLowerCase() === "k" ? "h" : "a") + rank);
        if (
          k?.type !== "k" ||
          k.color !== c ||
          r?.type !== "r" ||
          r.color !== c
        )
          throw Error("Check castling rights for this position");
      }
      for (const color of ["w", "b"]) {
        const sidePieces = b
          .board()
          .flat()
          .filter((p) => p?.color === color);
        if (
          sidePieces.length > 16 ||
          sidePieces.filter((p) => p.type === "p").length > 8
        )
          throw Error("Too many pieces of one color");
      }
      const side = b.turn() === "w" ? "b" : "w";
      if (
        b.isAttacked(
          b
            .board()
            .flat()
            .find((p) => p?.type === "k" && p.color === side).square,
          b.turn(),
        )
      )
        throw Error("The side that just moved cannot be in check");
      setBase(value);
      setLine(value.moves);
      jump(value.moves.length);
      playback(false);
      open("");
    } catch (e) {
      toast.error(e.message);
    }
  }
  function pgn() {
    const { b } = make(base.start, line.slice(0, ply));
    return b.pgn();
  }
  function save(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    act(async () => {
      await api.post("/positions", {
        ...body,
        fen,
        pgn: pgn(),
        savedAnalysis: search.pending ? undefined : search.lines,
      });
      open("");
      refresh("/positions");
    }, "Position saved");
  }
  function run() {
    if (browserOnly) {
      enable(false);
      playback(false);
      return lite.run(initial, liveSettings, () => {
        setLine(initial.moves);
        jump((p) => Math.min(p, initial.moves.length));
        tabTo("Review");
      });
    }
    act(async () => {
      enable(false);
      await api.post("/analysis/game/" + id, {
        force: !!analysis,
        settings: custom,
      });
      refresh("/analysis", "/games");
      tabTo("Review");
    }, "Game queued");
  }
  const controls = [
    { title: "First move", Icon: ChevronsLeft, action: () => go(0) },
    {
      title: "Previous move",
      Icon: ChevronLeft,
      step: true,
      action: () => go(ply - 1),
    },
    {
      title: "Playback",
      label: auto ? "Pause" : "Play",
      Icon: auto ? Pause : Play,
      action: () => {
        if (ply === line.length) jump(0);
        playback(!auto);
      },
    },
    {
      title: "Next move",
      Icon: ChevronRight,
      step: true,
      action: () => go(ply + 1),
    },
    { title: "Last move", Icon: ChevronsRight, action: () => go(line.length) },
    { title: "Flip board", Icon: FlipVertical2, action: () => rotate(!flip) },
    {
      title: "Toggle sounds",
      label: prefs.sounds ? "Mute" : "Unmute",
      Icon: prefs.sounds ? Volume2 : VolumeX,
      action: () => prefs.change({ sounds: !prefs.sounds }),
    },
    {
      title: "Fullscreen board",
      label: full ? "Exit fullscreen" : "Fullscreen",
      Icon: full ? Minimize : Maximize,
      action: () => expand(!full),
    },
    {
      title: "Board tools",
      Icon: Settings2,
      opensTools: true,
      action: () => open("tools"),
    },
  ];
  const player = (color, bottom = false) => {
    const c = color[0],
      p = game?.[color + "Player"],
      taken = moves
        .slice(0, ply)
        .filter((m) => m.color === c && m.captured)
        .map((m, i) => (
          <PieceIcon
            key={i}
            code={(c === "w" ? "b" : "w") + m.captured.toUpperCase()}
          />
        ));
    return (
      <div className="row playerBar">
        <i className={"stone " + color} />
        <b>{p?.username || color}</b>
        <small>{p?.rating}</small>
        <span className="taken">{taken}</span>
        {fen.split(" ")[1] === c && <i className="dot ready ml-auto" />}
        {bottom && (
          <div className="mobileBoardTools">
            {auto && (
              <button
                title="Pause playback"
                aria-label="Pause playback"
                onClick={() => playback(false)}
              >
                <Pause />
              </button>
            )}
            <button
              title="Board tools"
              aria-label="Board tools"
              aria-haspopup="dialog"
              onClick={() => open("tools")}
            >
              <Ellipsis />
            </button>
          </div>
        )}
      </div>
    );
  };
  const tools = (
    <>
      <label>
        Board size
        <input
          type="range"
          min="310"
          max="880"
          step="10"
          value={size}
          onChange={(e) => resize(+e.target.value)}
        />
      </label>
      <label>
        Playback
        <Select
          label="Playback speed"
          options={[
            [2000, "0.5×"],
            [1000, "1×"],
            [500, "2×"],
            [250, "4×"],
          ]}
          value={speed}
          onChange={(v) => setSpeed(+v)}
        />
      </label>
      <label>
        Depth
        <input
          type="number"
          min="1"
          max="26"
          value={custom.depth ?? settings.data?.depth ?? 18}
          onChange={(e) =>
            setCustom({
              ...custom,
              preset: "Custom",
              depth: Math.min(26, Math.max(1, +e.target.value)),
            })
          }
        />
      </label>
      <label>
        Engine lines
        <Select
          label="MultiPV"
          options={[1, 2, 3, 4, 5]}
          value={custom.multiPV ?? settings.data?.multiPV ?? 3}
          onChange={(v) => setCustom({ ...custom, multiPV: +v })}
        />
      </label>
      <Link to="/settings">
        All settings <Settings2 />
      </Link>
    </>
  );
  const info = (
    <>
      {game ? (
        <>
          <Link to="/games">
            <ArrowLeft /> My Games
          </Link>
          <h3>{game.opening || "Standard chess"}</h3>
          <small>
            {game.eco} · {game.timeClass} · {game.timeControl}
          </small>
          <small>{date(game.endTime, true)}</small>
          <span className={"pill " + game.result}>
            {game.result} · {game.playerColor}
          </span>
          <small>{game.termination}</small>
          <a href={game.chessGameUrl} target="_blank" rel="noreferrer">
            Original game <ExternalLink />
          </a>
          <div className="row">
            <button onClick={() => gamePGN(game)}>
              <Copy />
              PGN
            </button>
            <button title="Download PGN" onClick={() => gamePGN(game, true)}>
              <Download />
            </button>
          </div>
        </>
      ) : (
        <>
          <h3>Position tools</h3>
          <button onClick={() => apply(DEFAULT_POSITION)}>New board</button>
          <button onClick={() => open("import")}>Import FEN or PGN</button>
          <button onClick={() => open("editor")}>Position editor</button>
          <button onClick={() => open("save")}>
            <Save />
            Save position
          </button>
          <button onClick={() => open("saved")}>
            <BookOpen />
            Saved ({saved.data?.total ?? 0})
          </button>
          <div className="row wrap">
            <button onClick={() => copy(fen)}>Copy FEN</button>
            <button onClick={() => download("position.pgn", pgn())}>
              PGN <Download />
            </button>
          </div>
          <small>For training and completed games only.</small>
        </>
      )}
    </>
  );
  const engineDetails = (
    <div className="stack">
      <div className="row between">
        <h3>{liveName}</h3>
        <small>
          {local ? (
            "On device"
          ) : (
            <EngineConnection
              state={status.isError ? "unavailable" : status.data?.state}
            />
          )}
        </small>
      </div>
      {!browserOnly && (
        <div
          className="enginePicker"
          role="group"
          aria-label="Live analysis engine"
        >
          {[
            ["browser", "Browser · Lite"],
            ["server", "Server · Full"],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={prefs.liveEngine === value}
              onClick={() => prefs.change({ liveEngine: value })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <button
        disabled={!!lite.stage}
        className={live ? "active" : ""}
        onClick={() => enable(!live)}
      >
        {live ? (
          <>
            <Square />
            Stop live analysis
          </>
        ) : (
          <>
            <Play />
            Analyze position
          </>
        )}
      </button>
      {search.error && (
        <>
          <p className="bad">{search.error}</p>
          <button onClick={search.retry}>Retry analysis</button>
        </>
      )}
      {search.pending && !top && <small>Analyzing position…</small>}
      {top && (
        <>
          <div className="row wrap">
            <strong>{score(top)}</strong>
            <b>{top.san[0] || top.terminal}</b>
            <small>Depth {top.depth}</small>
          </div>
          {!top.terminal && (
            <small>
              {top.nodes?.toLocaleString()} nodes · {top.nps?.toLocaleString()}{" "}
              nps
            </small>
          )}
        </>
      )}
      {lines.map(
        (l) =>
          l.san.length > 0 && (
            <div className="pv" key={l.multiPV}>
              <b>{score(l)}</b>
              {l.san.slice(0, 14).map((m, i) => (
                <button key={i} onClick={() => add(l.san.slice(0, i + 1))}>
                  {m}
                </button>
              ))}
            </div>
          ),
      )}
      {local && (
        <small>
          Fast local analysis · up to 0.75 s per position.{" "}
          {!browserOnly && "Full game reviews use the server."}
        </small>
      )}
      {!live && next && (
        <div>
          <small>Saved best line · depth {next.actualDepth}</small>
          <button className="pv" onClick={() => add(next.bestLine.slice(0, 6))}>
            {next.bestLine.slice(0, 6).join(" ")}
          </button>
        </div>
      )}
    </div>
  );
  return (
    <div className={"analysisGrid " + (full ? "fullscreen" : "")}>
      <section className="panel stack leftTools">
        {info}
        <hr />
        {tools}
      </section>
      <div
        className="boardColumn"
        ref={boardBox}
        style={{ "--size": size + "px" }}
      >
        {player(flip ? "white" : "black")}
        <div className="boardRow">
          <div
            className="eval"
            role="meter"
            aria-label={"White evaluation " + score(evaluation)}
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(chances)}
          >
            <div
              style={{ height: chances + "%", [flip ? "top" : "bottom"]: 0 }}
            />
            <span>{score(evaluation)}</span>
          </div>
          <BoardView
            fen={fen}
            last={current && coord(current)}
            tag={savedRow?.classification}
            onMove={(m) => add([m])}
            orientation={orientation}
            arrows={arrows}
          />
        </div>
        {player(flip ? "black" : "white", true)}
        <div
          className="controls row between"
          role="group"
          aria-label="Move navigation"
        >
          {controls.map(({ title, Icon, step, action }) => (
            <button
              key={title}
              title={title}
              aria-label={title}
              className={step ? "moveStep" : "secondaryControl"}
              onClick={action}
            >
              <Icon />
            </button>
          ))}
        </div>
        {branch >= 0 && (
          <div className="row center wrap">
            <button onClick={() => go(ply - 1)}>
              <Undo2 />
              Undo variation
            </button>
            <button onClick={() => go(branch, true)}>
              Return to main line
            </button>
          </div>
        )}
        {!!id && (
          <Graph
            rows={
              browserOnly && !analysis
                ? line.map((_, i) => tags.rowAt(i)).filter(Boolean)
                : rows
            }
            marks={marked}
            ply={ply}
            critical={analysis?.criticalMoments[0]}
            go={(p) => go(p, true)}
          />
        )}
      </div>
      <section className="panel stack rightTools">
        {id && (
          <>
            {browserOnly && lite.stage ? (
              <>
                <div role="status" className="row between">
                  <b>
                    {lite.stage}{" "}
                    {lite.total ? lite.done + " / " + lite.total : ""}
                  </b>
                  {lite.percent < 100 && (
                    <button onClick={lite.stop}>Stop</button>
                  )}
                </div>
                <progress value={lite.percent} max="100" />
                <small>
                  Stockfish 19 Lite · Keep this board open until the review is
                  saved.
                </small>
              </>
            ) : !browserOnly && job?.active ? (
              <>
                <div className="row between">
                  <b>
                    {job.status} · {job.progress}%
                  </b>
                  <button
                    onClick={() =>
                      act(async () => {
                        await api.post("/analysis/jobs/" + job._id + "/cancel");
                        refresh("/analysis");
                      })
                    }
                  >
                    Stop
                  </button>
                </div>
                <progress value={job.progress} max="100" />
              </>
            ) : (
              <>
                <button
                  className="primary"
                  onClick={run}
                  disabled={browserOnly && !review.data}
                >
                  <Play />
                  {lite.retrySave
                    ? "Retry save"
                    : analysis
                      ? "Reanalyze game"
                      : "Analyze game"}
                </button>
                {browserOnly && (
                  <small>
                    Stockfish 19 Lite ·{" "}
                    {analysis
                      ? "Reanalysis replaces the saved review."
                      : "Full game review on this device."}
                  </small>
                )}
                {lite.error && <small className="bad">{lite.error}</small>}
              </>
            )}
            {!browserOnly && job?.error && (
              <small className="bad">{job.error}</small>
            )}
            {review.error && <State query={review} />}
          </>
        )}
        <div className="tabs">
          {[
            "Moves",
            "Engine",
            ...(id && (!browserOnly || analysis) ? ["Review"] : []),
          ].map((t) => (
            <button
              key={t}
              className={tab === t ? "active" : ""}
              onClick={() => tabTo(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {!lite.stage &&
          tags.from < line.length &&
          liveSettings &&
          (tags.pending ? (
            <small role="status">
              Tagging moves · {tags.from - tagStart} / {line.length - tagStart}
            </small>
          ) : (
            <>
              {tags.error && <small className="bad">{tags.error}</small>}
              <button onClick={tags.run}>
                {tags.error ? "Retry move tags" : "Tag moves"}
              </button>
            </>
          ))}
        {savedRow && (
          <div className="stack feedback">
            <div className="row between">
              <b>{savedRow.san}</b>
              <MoveTag
                label
                value={savedRow.classification}
                reason={savedRow.reason}
              />
              <small>
                {savedRow.centipawnLoss > 0 ? "−" : ""}
                {savedRow.centipawnLoss} cp
              </small>
            </div>
            <small>
              {ply > tagStart
                ? "Quick tag · depth " + savedRow.actualDepth + " · "
                : ""}
              {savedRow.reason}
            </small>
            {savedRow.bestMove !== savedRow.san && (
              <button
                onClick={() => add(savedRow.bestLine.slice(0, 5), ply - 1)}
              >
                Try {savedRow.bestLine.slice(0, 5).join(" ")}
              </button>
            )}
          </div>
        )}
        {id && (
          <button
            disabled={!ply || !original || marked.includes(ply)}
            onClick={() => open("mark")}
          >
            <b className="gem">!!</b>
            {original && marked.includes(ply)
              ? "Saved as Brilliant"
              : "Save as Brilliant"}
          </button>
        )}
        <div className="scrollPanel" ref={panel}>
          {tab === "Moves" ? (
            <>
              {!moves.length && (
                <Empty title="Your move">
                  Play on the board or import a game.
                </Empty>
              )}
              <div className="notation">
                {moves.map((m, i) => {
                  const n = m.before.split(" ")[5],
                    r = rowAt(i);
                  return (
                    <button
                      className={ply === i + 1 ? "here" : ""}
                      key={i}
                      onClick={() => go(i + 1)}
                    >
                      <small>
                        {n}
                        {m.color === "w" ? "." : "…"}
                      </small>
                      {m.san}
                      {i < tagStart && marked.includes(i + 1) && (
                        <Bookmark
                          className="savedMark"
                          fill="currentColor"
                          aria-label="Saved as Brilliant"
                        />
                      )}
                      {r && (
                        <MoveTag value={r.classification} reason={r.reason} />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          ) : tab === "Engine" ? (
            engineDetails
          ) : (
            <Review analysis={analysis} ply={ply} go={(p) => go(p, true)} />
          )}
        </div>
        {tab === "Moves" && (
          <button onClick={() => tabTo("Engine")}>
            {live ? liveName : analysis?.engineVersion || liveName} ·{" "}
            {score(evaluation)} <ChevronRight />
          </button>
        )}
      </section>
      {modal === "tools" && (
        <Modal title="Board tools" close={() => open("")}>
          <div className="mobileBoardActions">
            {controls
              .filter((c) => !c.step && !c.opensTools)
              .map(({ title, label, Icon, action }) => (
                <button
                  key={title}
                  title={title}
                  onClick={() => {
                    open("");
                    action();
                  }}
                >
                  <Icon />
                  {label || title}
                </button>
              ))}
          </div>
          {info}
          {tools}
        </Modal>
      )}
      {modal === "mark" && (
        <SaveMark
          gameId={id}
          plyIndex={ply}
          san={current?.san}
          close={() => open("")}
        />
      )}
      {modal === "editor" && (
        <Modal title="Position editor" close={() => open("")}>
          <Editor fen={fen} apply={apply} />
        </Modal>
      )}
      {modal === "save" && (
        <Modal title="Save position" close={() => open("")}>
          <form className="stack" onSubmit={save}>
            <input name="title" placeholder="Title" required maxLength={120} />
            <textarea name="notes" placeholder="Notes" />
            <button className="primary">Save</button>
          </form>
        </Modal>
      )}
      {modal === "import" && (
        <Modal title="Import FEN or PGN" close={() => open("")}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              apply(e.target.elements.source.value);
            }}
          >
            <textarea
              name="source"
              required
              placeholder="Paste a position or game here"
              rows={7}
            />
            <button className="primary">Import</button>
          </form>
        </Modal>
      )}
      {modal === "saved" && (
        <Modal title="Saved positions" close={() => open("")}>
          {saved.data?.items.map((p) => (
            <div className="row" key={p._id}>
              <button className="grow" onClick={() => apply(p.pgn || p.fen)}>
                {p.title} {p.notes && " · " + p.notes}
              </button>
              <button
                title="Remove position"
                onClick={() =>
                  confirm("Delete this position?") &&
                  act(async () => {
                    await api.delete("/positions/" + p._id);
                    refresh("/positions");
                  })
                }
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {saved.data ? (
            <>
              <Pages data={saved.data} go={goPage} />
              {!saved.data.total && <Empty title="No saved positions yet" />}
            </>
          ) : (
            <State query={saved} />
          )}
        </Modal>
      )}
    </div>
  );
}
