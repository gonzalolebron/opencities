/** Notices when the M2's graphics chip was busy but stayed in a low power state during a visit, so its times may be slow. */
import { readFileSync } from "node:fs";

const STATS = "/sys/devices/platform/soc/206400000.gpu/agx_stats";
const EVERY = 1000, ENOUGH = 6;

/** Reads "util1 99" and "pstate 3". Throws unless each is there exactly once. */
export function parseStats(text) {
  const read = (name) => {
    const found = [...text.matchAll(new RegExp(`^[ \\t]*${name}[ \\t]+(\\d+)[ \\t]*$`, "gm"))];
    if (found.length !== 1) throw Error(`No single ${name} in agx_stats`);
    return Number(found[0][1]);
  };
  const util = read("util1"), pstate = read("pstate");
  if (util > 100) throw Error(`Impossible util1 in agx_stats: ${util}`);
  return { util, pstate };
}

/** Runs one visit, samples the chip every second, and adds lowState to its result. Throws if any sample is missing. */
export async function watchGpu(visit, { read = () => readFileSync(STATS, "utf8"), now = () => performance.now() } = {}) {
  let low = 0, last = now(), problem;
  const onTime = () => {
    const at = now();
    if (at - last >= 2 * EVERY) problem ??= Error(`No GPU sample for ${Math.round(at - last)} ms`);
    last = at;
  };
  const sample = () => {
    onTime();
    try {
      const { util, pstate } = parseStats(read());
      if (util >= 95 && pstate <= 3) low++;
    } catch (e) { problem ??= e; }
  };
  sample();
  const timer = setInterval(sample, EVERY);
  let result;
  try { result = await visit(); } finally { clearInterval(timer); }
  onTime();
  if (problem) throw Error("Incomplete GPU sampling", { cause: problem });
  return { ...result, lowState: low >= ENOUGH };
}

/** Was any of these visits flagged? Throws if one wasn't sampled. */
export function anyLowState(visits) {
  if (!visits.length || visits.some((v) => typeof v.lowState !== "boolean")) throw Error("A visit has no GPU samples");
  return visits.some((v) => v.lowState);
}
