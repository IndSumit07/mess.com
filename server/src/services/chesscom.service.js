import { env, fail } from "../config/index.js";
import { setTimeout as wait } from "node:timers/promises";
let chain = Promise.resolve();
export async function request(path, cache = {}, fetcher = fetch, sleep = wait) {
  const headers = {
    "User-Agent":
      env.CHESSCOM_USER_AGENT || "mess.com/1.0 (personal chess analysis)",
    Accept: "application/json",
  };
  if (cache.etag) headers["If-None-Match"] = cache.etag;
  if (cache.modified) headers["If-Modified-Since"] = cache.modified;
  for (let i = 0; i < 5; i++) {
    let res;
    try {
      res = await fetcher(
        (env.CHESSCOM_API_URL || "https://api.chess.com/pub") +
          "/player/" +
          path,
        { headers, signal: AbortSignal.timeout(60000) },
      );
    } catch {
      if (i === 4) fail("Chess.com is unreachable. Try again later.", 502);
    }
    if (!res || res.status === 429 || res.status >= 500) {
      const retry = res?.headers.get("retry-after");
      const delay = retry
        ? Number(retry) * 1000 || Date.parse(retry) - Date.now()
        : 0;
      if (i === 4 || delay > 300000)
        fail("Chess.com is busy. Please retry synchronization later.", 503);
      await sleep(Math.max(delay || 0, 1000 * 2 ** i));
      continue;
    }
    if (res.status === 304) return null;
    if (!res.ok)
      fail(
        res.status === 404
          ? "Chess.com profile or archive not found."
          : "Chess.com returned HTTP " + res.status,
        res.status === 404 ? 404 : 502,
      );
    return {
      data: await res.json(),
      etag: res.headers.get("etag"),
      modified: res.headers.get("last-modified"),
    };
  }
}
export function chesscom(path, cache) {
  const result = chain.then(() => request(path, cache));
  chain = result.catch(() => {});
  return result;
}
export async function profile(name) {
  const { data: p } = await chesscom(name);
  if (!p.username) fail("No public profile found", 404);
  return {
    chessUsername: p.username,
    normalizedUsername: p.username.toLowerCase(),
    displayName: p.name,
    avatar: p.avatar,
    country: p.country?.split("/").pop(),
    chessProfileUrl: p.url,
  };
}
