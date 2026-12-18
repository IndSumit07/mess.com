import { useEffect, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  X,
  Sun,
  Moon,
  Inbox,
  RefreshCw,
} from "lucide-react";
import { useUI } from "../../stores/ui";
import { message } from "../../services/api";
export function Logo() {
  return (
    <div className="logo">
      <img src="/mark.svg" alt="" />
      <span>
        mess<span>.com</span>
      </span>
    </div>
  );
}
export function EngineConnection({ state }) {
  const labels = {
    ready: "Connected",
    browser: "On device",
    connecting: "Connecting",
    offline: "Offline",
    unavailable: "Unavailable",
  };
  return (
    <>
      <i className={"dot " + (state || "connecting")} aria-hidden="true" />
      {labels[state] || "Connecting"}
    </>
  );
}
export function Theme() {
  const { change, theme } = useUI();
  const light =
    theme === "light" ||
    (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches);
  return (
    <button
      className="icon"
      title="Switch theme"
      onClick={() => change({ theme: light ? "dark" : "light" })}
    >
      {light ? <Moon /> : <Sun />}
    </button>
  );
}
export function Avatar({ user = {}, size = 36 }) {
  return user.avatar ? (
    <img
      className="avatar"
      width={size}
      height={size}
      src={user.avatar}
      alt=""
    />
  ) : (
    <span className="avatar" style={{ width: size, height: size }}>
      {(user.chessUsername || user.username || "?")[0].toUpperCase()}
    </span>
  );
}
export function Empty({
  children,
  title = "No games yet",
  icon: Icon = Inbox,
}) {
  return (
    <section className="empty">
      <Icon size={28} />
      <h3>{title}</h3>
      {children}
    </section>
  );
}
export function Loading() {
  return (
    <div role="status" aria-label="Loading" className="skeleton">
      <div />
      <div />
      <div />
    </div>
  );
}
export function State({ query }) {
  return query.error ? (
    <Empty title={message(query.error)}>
      <button onClick={() => query.refetch()}>
        <RefreshCw /> Retry
      </button>
    </Empty>
  ) : (
    <Loading />
  );
}
export function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="stack">
        <div className="row between">
          <h2>{title}</h2>
          <button className="icon" title="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Select({ value, onChange, options, label, empty, ...props }) {
  return (
    <select
      aria-label={label}
      title={label}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      {...props}
    >
      {empty && <option value="">{empty}</option>}
      {options.map((item) => {
        const [v, t] = Array.isArray(item) ? item : [item, item];
        return (
          <option key={v} value={v}>
            {t}
          </option>
        );
      })}
    </select>
  );
}
export function Pages({ data, go }) {
  const pages = Math.ceil(data.total / data.limit);
  return (
    pages > 1 && (
      <div className="row center">
        <button
          title="Previous page"
          disabled={data.page <= 1}
          onClick={() => go(data.page - 1)}
        >
          <ChevronLeft />
        </button>{" "}
        {data.page} / {pages}{" "}
        <button
          title="Next page"
          disabled={data.page >= pages}
          onClick={() => go(data.page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    )
  );
}
export function Metric({ label, value, detail }) {
  return (
    <div className="metric">
      <small>{label}</small>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}
