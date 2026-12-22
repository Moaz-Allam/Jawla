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
// The cgroup limits are what the builder really gets: a container can see every core of the host
// while its quota allows only a few.
const cgroup = (file) => {
  try {
    return readFileSync(`/sys/fs/cgroup/${file}`, "utf8").trim().replace(/\s+/g, " ");
  } catch {
    return "unknown";
  }
};
const set = (name) => (process.env[name] ? process.env[name] : "unset");
console.log(
  `[build-info] cores=${availableParallelism()} memory=${gb(totalmem())} free=${gb(freemem())} ` +
    `node=${process.version} ${processLimit} cpu.max=${cgroup("cpu.max")} ` +
    `memory.max=${cgroup("memory.max")} pids.max=${cgroup("pids.max")} TOKIO_WORKER_THREADS=${set("TOKIO_WORKER_THREADS")} ` +
    `RAYON_NUM_THREADS=${set("RAYON_NUM_THREADS")} NEXT_BUILD_CPUS=${set("NEXT_BUILD_CPUS")}`,
);
