import { browserOnly } from "../services/api";
import { useState } from "react";
import { Activity, RotateCcw, Download, Trash2 } from "lucide-react";
import { useUI } from "../stores/ui";
import {
  api,
  client,
  useData,
  act,
  date,
  download,
  refresh,
  syncGames,
} from "../services/api";
import {
  Modal,
  State,
  Select,
  EngineConnection,
} from "../components/ui/common";
import { themes } from "../components/chess/BoardView";
const presets = {
  Quick: { depth: 14, threads: 4, hash: 128 },
  Balanced: { depth: 18, threads: 8, hash: 512 },
  Deep: { depth: 22, threads: 8, hash: 512 },
  Custom: {},
};
function EngineForm({ settings }) {
  const [form, update] = useState(settings);
  async function save(e) {
    e.preventDefault();
    await act(async () => {
      const { data } = await api.patch("/engine/settings", form);
      update(data);
      refresh("/engine/settings");
    }, "Engine settings saved");
  }
  return (
    <form className="stack" onSubmit={save}>
      <label>
        Preset
        <Select
          label="Analysis preset"
          options={Object.keys(presets)}
          value={form.preset}
          onChange={(preset) => update({ ...form, preset, ...presets[preset] })}
        />
      </label>
      {Object.entries({
        threads: ["Threads", 1, 8],
        hash: ["Hash memory (MB)", 16, 512],
        depth: ["Search depth", 1, 26],
        multiPV: ["Engine lines", 1, 5],
        timeMs: ["Max ms per position", 100, 120000],
      }).map(([k, [label, min, max]]) => (
        <label key={k}>
          {label}
          <input
            type="number"
            required
            min={min}
            max={max}
            value={form[k]}
            onChange={(e) =>
              update({
                ...form,
                [k]: e.target.value === "" ? "" : Number(e.target.value),
                ...(["depth", "threads", "hash"].includes(k)
                  ? { preset: "Custom" }
                  : {}),
              })
            }
          />
        </label>
      ))}
      <label>
        Move grading
        <Select
          label="Move grading"
          value={form.scoring}
          options={[
            ["expected", "Expected score"],
            ["centipawns", "Centipawn loss"],
          ]}
          onChange={(scoring) => update({ ...form, scoring })}
        />
      </label>
      <small>
        Tags use local Stockfish estimates. Reanalyze a game to apply changed
        settings.
      </small>
      {form.scoring === "centipawns" && (
        <>
          <small>
            Centipawn loss thresholds · good, inaccuracy, mistake, blunder
          </small>
          <div className="row">
            {form.thresholds.map((v, i) => (
              <input
                className="min-w-0 w-full"
                key={i}
                aria-label={"Threshold " + (i + 1)}
                type="number"
                min="1"
                max="800"
                value={v}
                onChange={(e) =>
                  update({
                    ...form,
                    thresholds: form.thresholds.map((n, j) =>
                      j === i ? +e.target.value : n,
                    ),
                  })
                }
              />
            ))}
          </div>
        </>
      )}
      <button className="primary">Save engine settings</button>
    </form>
  );
}
async function exportAll(path, name) {
  const items = [];
  for (let page = 1; page < 100000; page++) {
    const { data } = await api.get(path, { params: { page, limit: 10 } });
    items.push(...data.items);
    if (items.length >= data.total || !data.items.length) break;
  }
  download(name + ".json", JSON.stringify(items, null, 2));
}
export default function Settings({ user }) {
  const ui = useUI(),
    query = useData("/engine/settings"),
    status = useData("/engine/status"),
    [modal, open] = useState(false);
  return (
    <div className="duo settings">
      <section className="panel stack">
        <h2>Engine</h2>
        <small>
          {status.data?.version || "Stockfish"} ·{" "}
          <EngineConnection
            state={status.isError ? "unavailable" : status.data?.state}
          />{" "}
          · {status.data?.image}
        </small>
        {browserOnly ? (
          <small>Set depth and engine lines in the Analysis Board tools.</small>
        ) : (
          <>
            {query.data ? (
              <EngineForm settings={query.data} />
            ) : (
              <State query={query} />
            )}
            <div className="row wrap">
              <button
                onClick={() =>
                  act(async () => {
                    await api.post("/engine/restart");
                    refresh("/engine");
                  }, "Engine restarted")
                }
              >
                <RotateCcw />
                Restart
              </button>
              <button
                onClick={() => {
                  status.refetch();
                  open(true);
                }}
              >
                <Activity />
                Diagnostics
              </button>
            </div>
          </>
        )}
        {modal && (
          <Modal title="Engine diagnostics" close={() => open(false)}>
            {status.data ? (
              Object.entries(status.data).map(([k, v]) => (
                <div className="row between" key={k}>
                  <b>{k}</b>
                  {String(v)}
                </div>
              ))
            ) : (
              <State query={status} />
            )}
          </Modal>
        )}
      </section>
      <div className="stack">
        <section className="panel stack">
          <h2>Appearance</h2>
          {Object.entries({
            theme: ["Theme", ["dark", "light", "system"]],
            board: ["Board", Object.keys(themes)],
            pieces: ["Pieces", ["Sculpted", "Classic", "Type"]],
            orientation: ["Orientation", ["Automatic", "White", "Black"]],
          }).map(([k, [label, options]]) => (
            <label key={k}>
              {label}
              <Select
                label={label}
                options={options}
                value={ui[k]}
                onChange={(v) => ui.change({ [k]: v })}
              />
            </label>
          ))}
          {["animate", "sounds"].map((k) => (
            <label key={k}>
              {k === "animate" ? "Move animations" : "Move sounds"}
              <input
                type="checkbox"
                checked={ui[k]}
                onChange={() => ui.change({ [k]: !ui[k] })}
              />
            </label>
          ))}
        </section>
        <section className="panel stack">
          <h2>Data</h2>
          <small>Last sync · {date(user.lastSyncedAt, true)}</small>
          <button onClick={syncGames}>Sync Games</button>
          <button
            onClick={() => act(() => exportAll("/analysis/export", "reviews"))}
          >
            <Download />
            Export analyses
          </button>
          <button
            onClick={() =>
              act(() => exportAll("/brilliant-moves", "brilliant"))
            }
          >
            <Download />
            Export brilliant moves
          </button>
          <button
            onClick={() =>
              act(async () => {
                client.removeQueries({ type: "inactive" });
                await refresh();
              }, "Local query cache cleared")
            }
          >
            Clear local cache
          </button>
          <button
            className="bad"
            onClick={() =>
              confirm(
                "Permanently delete all saved analyses for " +
                  user.chessUsername +
                  "? Games and brilliant moves will remain.",
              ) &&
              act(async () => {
                await api.delete("/analysis/all", {
                  data: { confirm: "DELETE" },
                });
                refresh();
              }, "Saved analyses deleted")
            }
          >
            <Trash2 />
            Delete saved analyses
          </button>
        </section>
      </div>
    </div>
  );
}
