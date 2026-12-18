import { MoveTag, tags } from "../components/analysis/MoveTag";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Zap, Timer, Rocket, Sun, ArrowRight, Play } from "lucide-react";
import { Avatar, Empty, Metric, Select, State } from "../components/ui/common";
import {
  Breakdown,
  Plot,
  Donut,
  Heatmap,
  modes,
  palette,
} from "../components/charts/Analytics";
import { date, fmt, useData } from "../services/api";
import { GameList } from "./Games";
import { Gallery } from "./Brilliant";
export default function Overview({ user, detailed }) {
  const [range, set] = useState("all"),
    query = useData("/dashboard", { range }),
    recent = useData("/games", { limit: 5 }),
    marks = useData("/brilliant-moves", { limit: 3 });
  if (!query.data) return <State query={query} />;
  const s = query.data,
    t = s.total,
    ranked = s.openings
      .filter((d) => d.name !== "Unclassified")
      .sort((a, b) => b.winRate - a.winRate);
  const metrics = [
    ["Games", t.games],
    ["Wins", t.win],
    ["Draws", t.draw],
    ["Losses", t.loss],
    ["Win rate", fmt(t.winRate, "%")],
    ["Reviewed", t.analyzed],
    ["Avg. accuracy", fmt(t.accuracy, "%")],
    ["Saved brilliants", s.brilliant],
    ["Blunders", t.analyzed ? t.quality.Blunder || 0 : "—"],
    ["Win streak", s.current],
    ["Best streak", s.longest],
  ];
  if (detailed)
    metrics.push(
      ["Avg. CPL", fmt(t.acpl)],
      ...["Blunder", "Mistake"].map((k) => [
        k + "s / review",
        t.analyzed ? ((t.quality[k] || 0) / t.analyzed).toFixed(2) : "—",
      ]),
    );
  return (
    <div className="stack dashboard">
      <div className="row wrap">
        <Avatar user={user} size={50} />
        <div className="grow">
          <h2>
            {detailed
              ? "Performance"
              : "Welcome, " + (user.displayName || user.chessUsername)}
          </h2>
          <small>
            @{user.chessUsername} {user.country && "· " + user.country} ·{" "}
            {s.imported} imported · Last played{" "}
            {date(recent.data?.items[0]?.endTime)}
          </small>
        </div>
        {s.lastAnalysis && (
          <Link className="btn" to={"/board/" + s.lastAnalysis.gameId}>
            <Play />
            Continue analysis
          </Link>
        )}
        <Select
          label="Period"
          value={range}
          onChange={set}
          options={[
            [7, "Last 7 days"],
            [30, "Last 30 days"],
            [90, "Last 90 days"],
            ["year", "This year"],
            ["all", "All time"],
          ]}
        />
      </div>
      <div className="sectionLabel">
        Chess.com ratings{" "}
        <small>Official current and peak · change from imported games</small>
      </div>
      <div className="ratings">
        {modes.map((name, i) => {
          const r = user.ratings?.[name],
            c = s.controls.find((d) => d.name === name),
            Icon = [Rocket, Zap, Timer, Sun][i],
            diff = c?.first && c?.ratedGames > 1 ? c.last - c.first : null;
          return (
            <section className="panel" key={name}>
              <div className="row capitalize">
                <Icon color={palette[i]} />
                {name}
                <small className="ml-auto">{c?.games || 0} games</small>
              </div>
              <div className="row">
                <strong>{fmt(r?.last?.rating)}</strong>
                {diff != null && (
                  <b className={diff < 0 ? "bad" : "accent"}>
                    {diff >= 0 ? "+" : ""}
                    {diff}
                  </b>
                )}
                <div className="grow min-w-0">
                  <Plot spark height={40} data={s.days} keys={[name]} />
                </div>
              </div>
              <small>Peak {fmt(r?.best?.rating)}</small>
            </section>
          );
        })}
      </div>
      <div className="sectionLabel">
        Personal performance{" "}
        <small>
          Standard games · {t.analyzed} local reviews in this period
        </small>
      </div>
      {!t.games ? (
        <Empty title="No standard games in this period">
          Choose another period or sync your Chess.com games.
        </Empty>
      ) : (
        <>
          <section className="panel metrics">
            {metrics.map(([label, value]) => (
              <Metric key={label} label={label} value={value} />
            ))}
          </section>
          <div className="duo wide">
            <section className="panel">
              <h3>Rating progression</h3>
              <div className="row wrap">
                {modes.map((m, i) => (
                  <small key={m} className="capitalize">
                    <i className="dot" style={{ background: palette[i] }} />
                    {m}
                  </small>
                ))}
              </div>
              <Plot data={s.days} keys={modes} />
            </section>
            <section className="panel">
              <h3>Results</h3>
              <Donut data={t} />
            </section>
          </div>
          {!detailed && (
            <>
              <div className="row between">
                <h2>Recent games</h2>
                <Link to="/games">
                  All games <ArrowRight />
                </Link>
              </div>
              {recent.data && <GameList compact items={recent.data.items} />}
              {!!marks.data?.total && (
                <>
                  <h2>Personal highlights</h2>
                  <Gallery items={marks.data.items} compact />
                </>
              )}
            </>
          )}
          <div className="duo">
            {[
              ["Time control", s.controls],
              ["Playing color", s.colors],
              ...(detailed
                ? [
                    ["Opponent strength", s.opponents],
                    ["Monthly trends", s.months.slice().reverse()],
                  ]
                : []),
            ].map(([label, rows]) => (
              <section className="panel" key={label}>
                <h3>{label}</h3>
                <Breakdown data={rows} />
              </section>
            ))}
            <section className="panel">
              <h3>Games by {s.days.length > 50 ? "month" : "day"}</h3>
              <Plot bar data={s.days.length > 50 ? s.months : s.days} />
            </section>
            <section className="panel">
              <h3>Local accuracy over time</h3>
              <Plot data={s.months} keys={["accuracy"]} />
            </section>
            <section className="panel">
              <h3>Move quality</h3>
              {t.analyzed ? (
                <div className="qualityTotals">
                  {Object.keys(tags).map((k) => (
                    <div key={k}>
                      <MoveTag value={k} label />
                      <b>{fmt(t.quality[k] || 0)}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <small>Analyze a game to see your move tags.</small>
              )}
            </section>
            {detailed && (
              <section className="panel">
                <h3>Game length · moves</h3>
                <Plot bar data={s.lengths} />
              </section>
            )}
            <section className="panel">
              <h3>Activity · past 52 weeks</h3>
              <Heatmap days={s.days} />
              <small>Only games within the selected period are counted.</small>
            </section>
          </div>
          {detailed && (
            <section className="panel">
              <h3>Openings by win rate</h3>
              {ranked.length > 0 && (
                <p>
                  Highest · {ranked[0].name} ({ranked[0].games})　 Lowest ·{" "}
                  {ranked.at(-1).name} ({ranked.at(-1).games})
                </p>
              )}
              <Breakdown data={ranked} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
