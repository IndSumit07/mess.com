import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
dotenv.config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});
export const env = process.env;
export const port = Number(env.PORT || 5000);
// Split deployment uses an HTTPS proxy on the same host as Express.
export const renderHost = env.RENDER === "true" && env.RENDER_EXTERNAL_HOSTNAME;
export const browserOnly = Boolean(renderHost) || env.BROWSER_ONLY === "true";
export const apiOrigin = renderHost
  ? "https://" + renderHost
  : env.PUBLIC_API_ORIGIN?.trim();
export const origins = apiOrigin
  ? [env.CLIENT_ORIGIN]
  : (env.CLIENT_ORIGIN || "http://localhost:5173,http://127.0.0.1:5173")
      .split(",")
      .map((x) => x.trim())
      .concat(["http://localhost:" + port, "http://127.0.0.1:" + port]);
if (apiOrigin) {
  for (const value of [apiOrigin, ...origins]) {
    if (
      !value ||
      !value.startsWith("https://") ||
      new URL(value).origin !== value
    )
      throw Error(
        "Use exact HTTPS origins without trailing slashes for PUBLIC_API_ORIGIN and CLIENT_ORIGIN.",
      );
  }
  if (
    (!renderHost && (env.HOST || "127.0.0.1") !== "127.0.0.1") ||
    env.SECURE_COOKIE !== "true" ||
    !(env.LAN_ACCESS_KEY?.length >= 32) ||
    env.LAN_ACCESS_KEY === env.SESSION_SECRET
  )
    throw Error(
      "Set HOST=127.0.0.1, SECURE_COOKIE=true and a separate random LAN_ACCESS_KEY (32+ characters).",
    );
}
export const local = (ip) =>
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip);
export const requiresKey = (req) =>
  Boolean(apiOrigin) || !local(req.socket.remoteAddress);
export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status, publicMessage: message });
}
