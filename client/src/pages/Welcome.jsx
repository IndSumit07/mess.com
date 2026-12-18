import { useState } from "react";
import {
  ArrowRight,
  UserRound,
  LockKeyhole,
  LoaderCircle,
  ShieldCheck,
  ChartNoAxesCombined,
  Cpu,
  BookOpen,
} from "lucide-react";
import { motion } from "motion/react";
import { useNavigate } from "react-router-dom";
import { Logo, Theme } from "../components/ui/common";
import { api, client, message } from "../services/api";
export default function Welcome({ remote, error, retry }) {
  const [busy, setBusy] = useState(false),
    [problem, setProblem] = useState(""),
    navigate = useNavigate();
  async function connect(e) {
    e.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      const { data } = await api.post(
        "/auth/connect",
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      navigate("/");
      client.setQueryData(["/auth/profile", {}], { profile: data, remote });
    } catch (err) {
      setProblem(message(err));
      setBusy(false);
    }
  }
  return (
    <div className="welcome">
      <header className="row between">
        <Logo />
        <div className="row">
          <span className="private">
            <LockKeyhole />
            Private workspace
          </span>
          <Theme />
        </div>
      </header>
      <main>
        <motion.div
          className="intro"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <h1>
            Every move
            <br />
            tells a <em>story.</em>
          </h1>
          <p>Connect your Chess.com profile and understand your game.</p>
          <form onSubmit={connect} className="stack">
            <label htmlFor="username">Chess.com username</label>
            <div className="input">
              <UserRound />
              <input
                id="username"
                name="username"
                autoComplete="username"
                required
                placeholder="Enter your username"
                minLength={2}
                maxLength={50}
                pattern="[a-zA-Z0-9_\-]+"
              />
            </div>
            {remote && (
              <input
                name="accessKey"
                type="password"
                required
                aria-label="Private network access key"
                placeholder="Private network access key"
              />
            )}
            {error ? (
              <button type="button" onClick={retry}>
                Server unavailable · Retry connection
              </button>
            ) : (
              <button className="primary" disabled={busy}>
                {busy ? (
                  <>
                    <LoaderCircle className="spin" />
                    Connecting…
                  </>
                ) : (
                  <>
                    Continue
                    <ArrowRight />
                  </>
                )}
              </button>
            )}
            {problem && (
              <span role="alert" className="bad">
                {problem}
              </span>
            )}
            <small title="Username selection does not verify account ownership.">
              <ShieldCheck />
              Public profile only. No password required.
            </small>
          </form>
        </motion.div>
        <div className="hero">
          <img src="/knight.png" alt="Ivory knight on a green chessboard" />
        </div>
      </main>
      <footer>
        <span>
          <BookOpen />
          Game history
        </span>
        <i />
        <span>
          <Cpu />
          Local Stockfish analysis
        </span>
        <i />
        <span>
          <ChartNoAxesCombined />
          Personal insights
        </span>
      </footer>
    </div>
  );
}
