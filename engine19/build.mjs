import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const url =
  "https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-linux-x86-64-universal.tar.gz";
const expected =
  "9defc0d4e55d49c65a6d042f3e571a39fcea499ade6dbe741b53b8c65e03611f";
const archive = ".build/stockfish.tar.gz";
mkdirSync(".build", { recursive: true });
async function verified() {
  if (!existsSync(archive)) return false;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  return hash.digest("hex") === expected;
}
if (!(await verified())) {
  const response = await fetch(url);
  if (!response.ok)
    throw Error("Stockfish download failed with HTTP " + response.status);
  await pipeline(response.body, createWriteStream(archive));
  if (!(await verified())) throw Error("Stockfish 19 archive SHA-256 mismatch");
}
console.log("Verified official Stockfish 19 archive.");
execFileSync(
  "tar",
  [
    "-xzf",
    archive,
    "-C",
    ".build",
    "stockfish/stockfish-linux-x86-64-universal",
    "stockfish/Copying.txt",
    "stockfish/AUTHORS",
  ],
  { stdio: "inherit" },
);
const tag = "my-stockfish:19";
execFileSync("docker", ["build", "-t", tag, "."], { stdio: "inherit" });
const uci = execFileSync(
  "docker",
  ["run", "--rm", "-i", "--cpus=8", "--memory=2g", tag],
  { input: "uci\nisready\nquit\n", timeout: 30000, encoding: "utf8" },
);
if (!/^id name Stockfish 19\b/m.test(uci) || !uci.includes("readyok"))
  throw Error("Unexpected engine handshake");
console.log(tag + " · Stockfish 19 ready");
