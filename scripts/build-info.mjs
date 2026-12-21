// Prints the build machine's size before `next build` (npm runs it as `prebuild`). Hostinger's
// builder stopped mid compile on 2026-12-21 with no error; these lines show what it had to work
// with (cores, memory, process limit) and which thread limits were set. Prints only sizes and
// counts, never environment values.
import { availableParallelism, freemem, totalmem } from "node:os";
import { readFileSync } from "node:fs";

const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
let processLimit = "unknown";
try {
  const line = readFileSync("/proc/self/limits", "utf8")
    .split("\n")
    .find((l) => l.startsWith("Max processes"));
  if (line) processLimit = line.replace(/\s+/g, " ").trim();
} catch {
  // Not Linux: nothing to read.
}
const set = (name) => (process.env[name] ? process.env[name] : "unset");
console.log(
  `[build-info] cores=${availableParallelism()} memory=${gb(totalmem())} free=${gb(freemem())} ` +
    `node=${process.version} ${processLimit} TOKIO_WORKER_THREADS=${set("TOKIO_WORKER_THREADS")} ` +
    `RAYON_NUM_THREADS=${set("RAYON_NUM_THREADS")} NEXT_BUILD_CPUS=${set("NEXT_BUILD_CPUS")}`,
);
