import { lazy, Suspense, useEffect, useState } from "react";
import {
  Routes,
  Route,
  NavLink,
  useLocation,
  useNavigate,
  Navigate,
} from "react-router-dom";
import {
  LayoutDashboard,
  Settings,
  ChartNoAxesCombined,
  History,
  Grid2x2,
  BookOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  Search,
  RefreshCw,
  ChevronsUpDown,
  LogOut,
  Cpu,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { motion } from "motion/react";
import {
  api,
  client,
  date,
  refresh,
  socket,
  syncGames,
  useData,
  act,
} from "./services/api";
import { useUI } from "./stores/ui";
import {
  Logo,
  Theme,
  Avatar,
  Loading,
  Modal,
  EngineConnection,
} from "./components/ui/common";
import Welcome from "./pages/Welcome";
const Overview = lazy(() => import("./pages/Overview")),
  Games = lazy(() => import("./pages/Games")),
  Board = lazy(() => import("./pages/Board")),
  Brilliant = lazy(() => import("./pages/Brilliant")),
  Openings = lazy(() => import("./pages/Openings")),
  Preferences = lazy(() => import("./pages/Settings"));
const pages = [
  ["/", "Overview", LayoutDashboard, Overview],
  ["/games", "My Games", History, Games],
  ["/board", "Analysis Board", Grid2x2, Board],
  ["/brilliant", "Brilliant Moves", () => <b className="gem">!!</b>, Brilliant],
  ["/stats", "Statistics", ChartNoAxesCombined, Overview],
  ["/openings", "Opening Explorer", BookOpen, Openings],
  ["/settings", "Settings", Settings, Preferences],
];
export default function App() {
  const theme = useUI((s) => s.theme);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: light)");
    function update() {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "light" : "dark") : theme;
    }
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  const auth = useData("/auth/profile", {}, { staleTime: Infinity });
  if (auth.isPending) return <Loading />;
  return auth.data?.profile ? (
    <Shell user={auth.data.profile} />
  ) : (
    <Welcome
      error={auth.error}
      retry={auth.refetch}
      remote={auth.data?.remote}
    />
  );
}
function Shell({ user }) {
  const { pathname } = useLocation(),
    nav = useNavigate(),
    { collapsed, change } = useUI();
  const [menu, setMenu] = useState(false),
    [account, setAccount] = useState(false);
  const analysis = pathname.startsWith("/board");
  const title = pages.find(([p]) => p === pathname)?.[1] || "Game Review";
  const health = useData("/engine/status", {}, { refetchInterval: 30000 });
  const engine = health.data;
  const syncing = useData(
    "/games/sync/status",
    {},
    {
      refetchInterval: (q) =>
        ["started", "progress"].includes(q.state.data?.status) ? 3000 : 20000,
    },
  ).data;
  const active = ["started", "progress"].includes(syncing?.status);
  useEffect(() => {
    let timer;
    const update = () => {
      if (!timer)
        timer = setTimeout(() => {
          refresh("/dashboard", "/stats", "/games", "/auth", "/analysis");
          timer = null;
        }, 1200);
    };
    function handler(event, d) {
      if (event === "engine:status")
        client.setQueryData(["/engine/status", {}], d);
      if (event.startsWith("sync:")) {
        client.setQueryData(["/games/sync/status", {}], d);
        update();
        if (event === "sync:completed") {
          toast.success(d.message);
        }
        if (event === "sync:error") toast.error(d.message);
      }
      if (event.startsWith("analysis:")) {
        if (event === "analysis:completed") {
          toast.success("Game review ready");
          refresh("/brilliant");
        }
        if (event === "analysis:error") toast.error(d.message);
        if (event !== "analysis:move-completed") update();
      }
    }
    socket.onAny(handler);
    socket.connect();
    return () => {
      socket.offAny(handler);
      socket.disconnect();
      clearTimeout(timer);
    };
  }, []);
  async function logout() {
    if (await act(() => api.post("/auth/logout"))) {
      socket.disconnect();
      client.clear();
      nav("/");
      location.reload();
    }
  }
  const links = pages.map(([p, t, Icon]) => (
    <NavLink
      key={p}
      to={p}
      end={p === "/"}
      title={t}
      aria-label={t}
      onClick={() => setMenu(false)}
    >
      <Icon />
      <span>{t}</span>
    </NavLink>
  ));
  return (
    <div
      className={
        "shell " +
        (collapsed ? "collapsed " : "") +
        (menu ? "menu " : "") +
        (analysis ? "workspace" : "")
      }
    >
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <aside>
        <div className="row between">
          <Logo />
          <button
            className="icon collapse"
            title="Toggle sidebar"
            onClick={() => change({ collapsed: !collapsed })}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
          <button
            className="icon mobile"
            title="Close menu"
            onClick={() => setMenu(false)}
          >
            <X />
          </button>
        </div>
        <nav>{links}</nav>
        <div className="grow" />
        <button
          className="engineStatus"
          title={engine?.reason || engine?.version || "Engine"}
          onClick={() => {
            nav("/settings");
            setMenu(false);
          }}
        >
          <Cpu />
          <span>
            {engine?.version || "Stockfish"}
            <small>
              <EngineConnection
                state={health.isError ? "unavailable" : engine?.state}
              />
            </small>
          </span>
        </button>
        <button
          className="account"
          title="Switch profile"
          onClick={() => setAccount(true)}
        >
          <Avatar user={user} />
          <span>
            {user.chessUsername}
            <small>Switch profile</small>
          </span>
          <ChevronsUpDown />
        </button>
      </aside>
      <div className="body">
        <header className="top row">
          <h1>{title}</h1>
          <div className="grow" />
          <form
            className="input"
            onSubmit={(e) => {
              e.preventDefault();
              nav("/games?search=" + encodeURIComponent(e.target.search.value));
            }}
          >
            <Search />
            <input
              name="search"
              aria-label="Search games"
              placeholder="Search games…"
            />
          </form>
          <small>
            {user.lastSyncedAt
              ? "Synced " + date(user.lastSyncedAt, true)
              : "First sync"}
          </small>
          <button title="Sync Games" onClick={syncGames} disabled={active}>
            <RefreshCw className={active ? "spin" : ""} />
            <span>Sync Games</span>
          </button>
          <Theme />
          <button
            className="icon"
            title="Profile"
            onClick={() => setAccount(true)}
          >
            <Avatar size={32} user={user} />
          </button>
        </header>
        {(active || syncing?.status === "error") && (
          <div className={"banner " + (active ? "" : "bad")}>
            {syncing.message}
            {active && syncing.total > 0 && (
              <progress max={syncing.total} value={syncing.processed} />
            )}
          </div>
        )}
        <motion.main
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16 }}
          key={pathname}
        >
          <Suspense fallback={<Loading />}>
            <Routes>
              {pages.map(([p, t, i, Page]) => (
                <Route
                  key={p}
                  path={p}
                  element={<Page user={user} detailed={p === "/stats"} />}
                />
              ))}
              <Route path="/board/:id" element={<Board user={user} />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </Suspense>
        </motion.main>
      </div>
      <nav className="bottom" aria-label="Main navigation">
        {links.slice(0, 3)}
        {links[4]}
        <button
          onClick={() => setMenu(true)}
          aria-label="More"
          title="More"
          aria-expanded={menu}
        >
          <Menu />
        </button>
      </nav>
      {account && (
        <Modal title="Current profile" close={() => setAccount(false)}>
          <div className="row">
            <Avatar user={user} size={52} />
            <div>
              <h3>{user.displayName || user.chessUsername}</h3>
              <small>
                @{user.chessUsername} · {user.country}
              </small>
            </div>
          </div>
          <p>
            Profile selection uses public Chess.com data and does not verify
            ownership. Saved reviews stay in your workspace.
          </p>
          <button onClick={logout}>
            <LogOut />
            Log out or switch profile
          </button>
        </Modal>
      )}
    </div>
  );
}
