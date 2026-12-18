import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import session from "express-session";
import MongoStore from "connect-mongo";

test("EC2 proxy enforces the workspace key, HTTPS, API host and exact Vercel origin", async (t) => {
  Object.assign(process.env, {
    HOST: "127.0.0.1",
    PUBLIC_API_ORIGIN: "https://api.example.org",
    CLIENT_ORIGIN: "https://app.example.org",
    SECURE_COOKIE: "true",
    LAN_ACCESS_KEY: "a".repeat(48),
    SESSION_SECRET: "b".repeat(48),
  });
  t.mock.method(MongoStore, "create", () => new session.MemoryStore());
  const { createApp } = await import("../src/app.js");
  const { server, io } = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => io.close());
  const request = (headers = {}, path = "/api/auth/profile", method = "GET") =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: server.address().port,
          path,
          method,
          headers: {
            host: "api.example.org",
            origin: "https://app.example.org",
            "x-forwarded-proto": "https",
            ...headers,
          },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () =>
            resolve({ status: res.statusCode, headers: res.headers, body }),
          );
        },
      );
      req.on("error", reject);
      req.end();
    });
  const profile = await request();
  assert.equal(profile.status, 200);
  assert.equal(JSON.parse(profile.body).remote, true);
  assert.equal(
    profile.headers["access-control-allow-origin"],
    "https://app.example.org",
  );
  assert.equal(profile.headers["access-control-allow-credentials"], "true");
  assert.equal((await request({}, "/api/auth/connect", "POST")).status, 403);
  assert.equal(
    (await request({ origin: "https://other.example.org" })).status,
    403,
  );
  assert.equal((await request({ host: "localhost:5000" })).status, 403);
  assert.equal((await request({ "x-forwarded-proto": "http" })).status, 403);
  assert.equal(
    (
      await request(
        { origin: "https://untrusted.example.org" },
        "/socket.io/?EIO=4&transport=polling",
      )
    ).status,
    403,
  );
  assert.equal(
    (await request({}, "/socket.io/?EIO=4&transport=polling")).status,
    200,
  );
});
