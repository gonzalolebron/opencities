import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { places } from "../scripts/butter-result.mjs";
import { parseStats, watchGpu } from "../scripts/gpu-state.mjs";

const stats = (util, pstate) => `util0 12\nutil1 ${util}\npstate ${pstate}\n`;

/** A visit with one sample at its start and one each second after that. `skip` leaves the timer waiting before the end. */
async function watched(t, texts, { skip = 0, visit = { opens: 5 } } = {}) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let time = 0, i = 0;
  try {
    return await watchGpu(async () => {
      for (let n = 1; n < texts.length; n++) { time += 1000; t.mock.timers.tick(1000); }
      time += skip;
      return visit;
    }, { now: () => time, read: () => { const text = texts[i++]; if (text instanceof Error) throw text; return text; } });
  } finally { t.mock.timers.reset(); }
}

test("six busy samples in a low state flag a visit, and the visit stays", async (t) => {
  const low = stats(95, 3), fine = [stats(94, 3), stats(100, 4)];
  assert.deepEqual(await watched(t, [low, low, low, ...fine, low, low, low]), { opens: 5, lowState: true });
  assert.deepEqual(await watched(t, [low, low, low, ...fine, low, low]), { opens: 5, lowState: false });
});

test("missing or incomplete samples stop the measurement", async (t) => {
  const good = stats(50, 8);
  for (const bad of ["", "util1 99\n", "pstate 3\n", "util1 x\npstate 3\n", "util1 101\npstate 3\n", "util1 9\nutil1 99\npstate 3\n"]) assert.throws(() => parseStats(bad), /agx_stats/, bad);
  await assert.rejects(watched(t, [good, Error("ENOENT"), good]), /Incomplete GPU sampling/);
  await assert.rejects(watched(t, [good, good], { skip: 2000 }), /Incomplete GPU sampling/);
  assert.equal((await watched(t, [good, good], { skip: 999 })).lowState, false);
});

test("frames.mjs watches only the visits that count, and only when asked", async () => {
  const cache = fileURLToPath(new URL("../../.cache/", import.meta.url));
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, "gpu-test-"));
  const part = { times: [1], draws: 1, triangles: 1, counts: [[1, 1]] };
  const page = { on() {}, addInitScript() {}, goto() {}, evaluate: async () => ({ opens: 5, chip: "Test", parts: { turn: part } }) };
  const context = { newPage: async () => page, newCDPSession: async () => ({}), close: async () => {} };
  globalThis.fakeBrowser = { newContext: async () => context, version: () => "1", close: async () => {} };
  const hooks = registerHooks({ resolve: (name, from, next) => name === "playwright-core"
    ? { url: "data:text/javascript,export const chromium = { launch: async () => globalThis.fakeBrowser };", shortCircuit: true } : next(name, from) });
  const kept = { ...process.env };
  try {
    mkdirSync(join(root, "site/public"), { recursive: true });
    for (const name of ["B", "PHONE", "OUT", "WALK", "RAF", "COUNTS", "STEPS"]) delete process.env[name];
    Object.assign(process.env, { A: root, RUNS: "2", ANGLE: "metal" });
    const { measure } = await import("../scripts/frames.mjs");
    let watches = 0;
    const { results } = await measure(["fr/paris"], undefined, async (visit) => ({ ...await visit(), lowState: ++watches === 2 }));
    assert.deepEqual(results[0].visits.map((v) => v.lowState), [false, true]);
    assert.equal(watches, 2);
    const plain = await measure(["fr/paris"]);
    assert.ok(plain.results[0].visits.every((v) => !("lowState" in v)));
  } finally {
    process.env = kept;
    hooks.deregister();
    delete globalThis.fakeBrowser;
    rmSync(root, { recursive: true, force: true });
  }
});

test("a flagged visit in either set reaches its own place in butter's report", async (t) => {
  const part = { middle: 1, p95: 2, counts: Array(120).fill([1, 1]) };
  let set = 0;
  // Paris is flagged in the first set, London in the repeat and Fareham never.
  globalThis.fakeMeasure = async (_, capture, watch) => {
    assert.equal(typeof watch, "function");
    const now = set++;
    await capture?.();
    return { results: places.flatMap((place, p) => ["a", "b"].map((side) => ({ place, side, visits: Array.from({ length: 7 }, (_, i) => ({
      opens: 5, buffer: [1440, 900], parts: { turn: part, low: part, across: part }, lowState: p === now && side === "b" && i === 6,
    })) }))) };
  };
  const fakes = {
    "./frames.mjs": "export const measure = (...a) => globalThis.fakeMeasure(...a);",
    "./frame-proof.mjs": "export const SIZE = {}; export const proof = async () => ({});",
    sharp: "export default () => ({ composite() { return this }, webp() { return this }, toBuffer: () => Buffer.from('preview') });",
  };
  const hooks = registerHooks({ resolve: (name, from, next) => fakes[name] && from.parentURL?.includes("/butter.mjs")
    ? { url: `data:text/javascript,${encodeURIComponent(fakes[name])}`, shortCircuit: true } : next(name, from) });
  const kept = { ...process.env }, log = t.mock.method(console, "log", () => {});
  try {
    await import("../scripts/butter.mjs");
    const { result: report } = JSON.parse(log.mock.calls[0].arguments[0]);
    assert.deepEqual(places.map((place) => report[place].lowState), [true, true, false]);
    assert.ok(places.every((place) => report[place].timings.opens.every((visits) => visits.length === 7)));
  } finally {
    log.mock.restore();
    process.env = kept;
    hooks.deregister();
    delete globalThis.fakeMeasure;
  }
});
