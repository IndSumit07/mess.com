import mongoose from "mongoose";
import { env, port, browserOnly, renderHost } from "./config/index.js";
import { createApp } from "./app.js";
import { engine } from "./engine/stockfish.manager.js";
import { recover, shutdown } from "./services/analysis.service.js";
if (!env.MONGODB_URI || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32)
  throw Error(
    "Configure MONGODB_URI and a random SESSION_SECRET (32+ characters) in server/.env",
  );
try {
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 12000 });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
} catch (e) {
  console.error(
    "MongoDB connection or index setup failed.",
    e.name,
    e.code,
    "Check URI and Atlas network access.",
  );
  process.exit(1);
}
const { server, io } = createApp();
if (!browserOnly) await recover();
server.listen(port, renderHost ? "0.0.0.0" : env.HOST || "127.0.0.1", () =>
  console.log("mess.com listening on port " + port),
);
if (!browserOnly) engine.ready().catch((e) => console.warn(e.message));
async function close() {
  shutdown();
  io.close();
  server.closeAllConnections();
  await mongoose.disconnect();
  process.exitCode = 0;
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
