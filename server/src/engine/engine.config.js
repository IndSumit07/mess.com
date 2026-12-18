import { z } from "zod";
import { env } from "../config/index.js";
const int = (a, b) => z.number().int().min(a).max(b);
export const limits = z.object({
  scoring: z.enum(["expected", "centipawns"]),
  preset: z.enum(["Quick", "Balanced", "Deep", "Custom"]),
  threads: int(1, 8),
  hash: int(16, 512),
  depth: int(1, 26),
  multiPV: int(1, 5),
  timeMs: int(100, 120000),
  thresholds: z
    .tuple([int(1, 100), int(2, 200), int(3, 400), int(4, 800)])
    .refine((t) => t.every((v, i) => !i || v > t[i - 1])),
});
export const defaults = limits.parse({
  scoring: "expected",
  preset: "Balanced",
  threads: +env.STOCKFISH_THREADS || 8,
  hash: +env.STOCKFISH_HASH || 512,
  depth: +env.STOCKFISH_DEPTH || 18,
  multiPV: +env.STOCKFISH_MULTIPV || 3,
  timeMs: 15000,
  thresholds: [16, 50, 100, 200],
});
export function configure(current = {}, patch = {}) {
  const s = {
    ...defaults,
    ...current,
    ...limits.partial().strict().parse(patch),
  };
  const presets = {
    Quick: { depth: 14, threads: 4, hash: 128 },
    Balanced: {
      depth: defaults.depth,
      threads: defaults.threads,
      hash: defaults.hash,
    },
    Deep: { depth: 22, threads: 8, hash: 512 },
  };
  return limits.parse({ ...s, ...presets[s.preset] });
}
