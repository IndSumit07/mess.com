import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { fmt } from "../../services/api";
import { Empty } from "../ui/common";
export const palette = ["#91c65b", "#26c2c5", "#eca44d", "#a999ee"];
export const modes = ["bullet", "blitz", "rapid", "daily"];
export const tip = {
  contentStyle: {
    background: "var(--elev)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    color: "var(--text)",
  },
  itemStyle: { color: "var(--text)" },
  cursor: { fill: "var(--border)" },
};
export function Plot({
  data,
  keys = ["games"],
  bar = false,
  spark = false,
  height = 200,
}) {
  const Chart = bar ? BarChart : LineChart,
    Series = bar ? Bar : Line;
  if (!data.some((d) => keys.some((k) => d[k] != null)))
    return spark ? null : <Empty title="No data in this period" />;
  return (
    <ResponsiveContainer width="100%" height={height} minWidth={0}>
      <Chart
        data={data}
        margin={{ left: 0, right: spark ? 0 : 12, top: 6, bottom: 2 }}
      >
        {!spark && (
          <>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="name"
              tickLine={false}
              axisLine={false}
              minTickGap={30}
              tickFormatter={(s) => (/^\d{4}-\d\d-/.test(s) ? s.slice(5) : s)}
            />
            <YAxis
              width={44}
              tickLine={false}
              axisLine={false}
              domain={bar ? [0, "auto"] : ["auto", "auto"]}
            />
            <Tooltip {...tip} />
          </>
        )}
        {keys.map((k, i) => (
          <Series
            key={k}
            dataKey={k}
            type="monotone"
            stroke={palette[i]}
            fill={palette[i]}
            strokeWidth={bar ? 0 : 2}
            dot={!bar && data.length === 1}
            connectNulls
            isAnimationActive={false}
          />
        ))}
      </Chart>
    </ResponsiveContainer>
  );
}
export function Donut({ data }) {
  const rows = ["win", "draw", "loss"].map((k, i) => ({
    name: k,
    value: data[k],
    color: ["#81b64c", "#848f83", "#e56861"][i],
  }));
  return (
    <div className="row center wrap">
      <div className="resultRing">
        <PieChart width={174} height={174}>
          <Pie
            isAnimationActive={false}
            data={rows}
            dataKey="value"
            outerRadius={80}
            innerRadius={65}
            stroke="none"
            paddingAngle={2}
          >
            {rows.map((r) => (
              <Cell key={r.name} fill={r.color} />
            ))}
          </Pie>
        </PieChart>
        <strong>
          {fmt(data.winRate, "%")}
          <small>Win rate</small>
        </strong>
      </div>
      <div className="stack">
        {rows.map((r) => (
          <div key={r.name} className="row capitalize">
            <i className="dot" style={{ background: r.color }} />
            {r.name === "loss" ? "Losses" : r.name + "s"} <b>{r.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
export function Heatmap({ days }) {
  const map = new Map(days.map((d) => [d.name, d.games])),
    last = Date.now();
  return (
    <div className="heat">
      {Array.from({ length: 364 }, (_, i) => {
        const d = new Date(last - (363 - i) * 86400000)
            .toISOString()
            .slice(0, 10),
          n = map.get(d) || 0;
        return (
          <i
            key={d}
            title={d + " · " + n + " games"}
            style={{
              background: n
                ? "color-mix(in srgb, var(--green) " +
                  Math.min(100, 25 + n * 8) +
                  "%,var(--border))"
                : "var(--border)",
            }}
          />
        );
      })}
    </div>
  );
}
export function Breakdown({ data }) {
  return (
    <div className="tableBox">
      <table>
        <thead>
          <tr>
            {[
              "Group",
              "Games",
              "Win %",
              "Reviewed",
              "Accuracy",
              "Avg. CPL",
            ].map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.name}>
              <td className="capitalize">{d.name}</td>
              <td>{d.games}</td>
              <td>{fmt(d.winRate, "%")}</td>
              <td>{d.analyzed}</td>
              <td>{fmt(d.accuracy, "%")}</td>
              <td>{fmt(d.acpl)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
