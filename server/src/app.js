import express from "express";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import session from "express-session";
import MongoStore from "connect-mongo";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { Server } from "socket.io";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import {
  apiOrigin,
  renderHost,
  browserOnly,
  env,
  origins,
  local,
} from "./config/index.js";
import { sockets } from "./sockets/index.js";
import { engine } from "./engine/stockfish.manager.js";
import router from "./routes/api.js";

export function createApp() {
  const app = express(),
    server = createServer(app);
  if (apiOrigin) app.set("trust proxy", renderHost ? 1 : "loopback");
  const allowed = (host) =>
    apiOrigin
      ? new URL(apiOrigin).host === host
      : origins.some((o) => new URL(o).host === host);
  const trusted = (req) =>
    allowed(req.headers.host) &&
    (!apiOrigin ||
      ((renderHost || local(req.socket.remoteAddress)) &&
        req.headers["x-forwarded-proto"] === "https")) &&
    (!req.headers.origin || origins.includes(req.headers.origin)) &&
    (local(req.socket.remoteAddress) || env.LAN_ACCESS_KEY?.length >= 20);
  const corsOptions = { origin: origins, credentials: true };
  const cookies = session({
    name: "scope.sid",
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
      client: mongoose.connection.getClient(),
      dbName: mongoose.connection.name,
    }),
    cookie: {
      httpOnly: true,
      sameSite: "strict",
      secure: env.SECURE_COOKIE === "true",
      maxAge: 90 * 86400000,
    },
  });
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "same-site" },
      contentSecurityPolicy: {
        directives: {
          "script-src": ["'self'", "'wasm-unsafe-eval'"],
          "worker-src": ["'self'"],
          "img-src": ["'self'", "data:", "blob:", "https:"],
          "upgrade-insecure-requests": null,
        },
      },
      strictTransportSecurity: false,
    }),
  );
  app.use((req, res, next) =>
    trusted(req)
      ? next()
      : res.status(403).json({
          error: "Untrusted origin or network. Check server settings.",
        }),
  );
  app.use(cors(corsOptions));
  if (renderHost)
    app.get("/healthz", (req, res) =>
      res.json({ ok: true, browserOnly, browserReviews: browserOnly }),
    );
  app.use(
    "/api",
    (req, res, next) => {
      res.set("Cache-Control", "private, no-store");
      next();
    },
    rateLimit({
      limit: 400,
      windowMs: 60000,
      message: { error: "Please slow down and try again." },
    }),
    express.json({ limit: "512kb" }),
    cookies,
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      next();
    },
    router,
    (_, res) => res.status(404).json({ error: "Unknown route" }),
  );
  const dist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
  if (!apiOrigin && existsSync(dist + "index.html")) {
    app.use(express.static(dist));
    app.get("/{*path}", (_, res) => res.sendFile(dist + "index.html"));
  }
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ZodError)
      return res.status(400).json({ error: err.issues[0].message });
    if (err.code === 11000)
      return res.status(409).json({ error: "Already saved or queued." });
    if (err.name === "AbortError")
      return res.status(409).json({ error: "Search cancelled" });
    if (!err.status) console.error(req.method, req.path, err.name, err.code);
    res.status(err.status || 500).json({
      error:
        err.publicMessage ||
        (err.status === 400
          ? "Invalid request"
          : "Request failed. Check the server connection."),
    });
  });
  const io = new Server(server, {
    cors: corsOptions,
    allowRequest: (req, done) => done(null, !!trusted(req)),
  });
  sockets(io, cookies, engine);
  return { app, server, io };
}
