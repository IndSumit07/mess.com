import {
  AreaChart,
  Area,
  ResponsiveContainer,
  ReferenceLine,
  Tooltip,
  YAxis,
  XAxis,
} from "recharts";
import { score, fmt, accuracyText } from "../../services/api";
import { tip } from "../charts/Analytics";
import { Empty } from "../ui/common";
import { MoveTag, tags } from "./MoveTag";
const highlights = [
  "Brilliant",
  "Great",
  "Tricky",
  "Miss",
  "Mistake",
  "Inaccuracy",
  "Blunder",
];
export function Graph({ rows, marks, go, ply, critical }) {
  if (!rows.length) return null;
  const data = [
    { plyIndex: 0, evaluationAfter: rows[0].evaluationBefore },
    ...rows,
  ].map((m) => ({
    ...m,
    value: Math.max(-8, Math.min(8, m.evaluationAfter.cp / 100)),
  }));
  return (
    <div
      className="graph"
      title="Click to go to a position"
      role="slider"
      aria-label="Game position"
      tabIndex={0}
      aria-valuemin={0}
      aria-valuemax={rows.length}
      aria-valuenow={Math.min(rows.length, ply)}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = (e.clientX - rect.left - 6) / (rect.width - 12);
        go(Math.min(rows.length, Math.max(0, Math.round(ratio * rows.length))));
      }}
    >
      <ResponsiveContainer width="100%" height={86} minWidth={0}>
        <AreaChart
          data={data}
          margin={{ left: 5, right: 5, top: 6, bottom: 6 }}
        >
          <XAxis dataKey="plyIndex" hide />
          <YAxis domain={[-8, 8]} hide />
          <Tooltip
            {...tip}
            labelFormatter={(p) => "Ply " + p}
            formatter={(_, k, item) => [
              score(item.payload.evaluationAfter),
              item.payload.san || "Start",
            ]}
          />
          <ReferenceLine y={0} stroke="#757f77" />
          <ReferenceLine x={ply} stroke="#81b64c" strokeWidth={2} />
          {critical && (
            <ReferenceLine
              x={critical}
              stroke="#efa95d"
              strokeDasharray="3 3"
            />
          )}
          <Area
            dataKey="value"
            stroke="#c9d6c7"
            fill="#e4ecdf"
            fillOpacity={0.28}
            baseValue={0}
            isAnimationActive={false}
            dot={({ cx, cy, payload, index }) => {
              const name = payload.classification,
                marked = marks.includes(index);
              const fill = highlights.includes(name)
                ? tags[name][0]
                : marked
                  ? "#26c2c5"
                  : null;
              return fill ? (
                <circle
                  key={index}
                  cx={cx}
                  cy={cy}
                  fill={fill}
                  stroke={marked ? "#fff" : "none"}
                  r={3}
                />
              ) : (
                <g key={index} />
              );
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
export function Review({ analysis: a, go, ply }) {
  if (!a)
    return (
      <Empty title="No saved review">
        Run a game analysis to see accuracy and turning points.
      </Empty>
    );
  const rows = a.moveEvaluations,
    bad = rows.filter((m) =>
      ["Blunder", "Mistake", "Inaccuracy", "Miss"].includes(m.classification),
    ),
    critical = a.criticalMoments[0];
  const jump = bad.find((m) => m.plyIndex > ply) || bad[0];
  return (
    <div className="stack review">
      <small>
        {a.engineVersion} · Target depth {a.depth} · Accuracy Lab
      </small>
      <table>
        <thead>
          <tr>
            <th>Summary</th>
            <th>White</th>
            <th>Black</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Accuracy</td>
            <td>{accuracyText(a.whiteAccuracy)}</td>
            <td>{accuracyText(a.blackAccuracy)}</td>
          </tr>
          <tr>
            <td>Avg. CPL</td>
            <td>{fmt(a.whiteAverageCentipawnLoss)}</td>
            <td>{fmt(a.blackAverageCentipawnLoss)}</td>
          </tr>
          {Object.keys(tags).map((k) => (
            <tr key={k}>
              <td>
                <MoveTag value={k} label />
              </td>
              {["white", "black"].map((c) => {
                const matching = rows.filter(
                  (r) => r.classification === k && r.color === c[0],
                );
                const next =
                  matching.find((r) => r.plyIndex > ply) || matching[0];
                return (
                  <td key={c}>
                    {next ? (
                      <button
                        className="tagCount"
                        title={"Next " + c + " " + k + " move"}
                        onClick={() => go(next.plyIndex)}
                      >
                        {matching.length}
                      </button>
                    ) : (
                      <span className="zeroCount">0</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {critical && (
        <button onClick={() => go(critical)}>
          Turning point · {rows[critical - 1].san} (ply {critical})
        </button>
      )}
      {jump && (
        <button className="primary" onClick={() => go(jump.plyIndex)}>
          Review mistakes · {bad.length}
        </button>
      )}
      {bad.map((m) => (
        <button
          key={m.plyIndex}
          onClick={() => go(m.plyIndex)}
          className={"between " + (ply === m.plyIndex ? "active" : "")}
        >
          {m.moveNumber}
          {m.color === "b" ? "… " : ". "}
          {m.san} <MoveTag label value={m.classification} reason={m.reason} />{" "}
          {m.centipawnLoss} cp
        </button>
      ))}
      <small>
        {a.accuracySearch?.nodes
          ? "Accuracy uses a separate 4,000-node search per position. Move tags use the selected review depth."
          : "Accuracy uses saved evaluations. Reanalyze this game to use the fitted 4,000-node search."}
      </small>
    </div>
  );
}
