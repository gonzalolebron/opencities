import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { isBlank, isStill, missing, pictures, tooSlow, within } from "../scripts/pull-request.mjs";

test("a picture is taken only once the view stands still", () => {
  const look = (v) => new Uint8Array(100).fill(v), one = (v) => look(90).with(0, v);
  assert.equal(isStill([]), false);
  assert.equal(isStill([look(90), look(90), look(90)]), false);
  assert.equal(isStill([look(20), look(90), look(90), look(90), look(90)]), true);
  assert.equal(isStill([look(90), look(90), look(90), look(20)]), false);
  // A slow flight changes little from one look to the next, and a lot over all of them.
  assert.equal(isStill([look(89), look(90), look(90), look(91)]), false);
  // One dot may flicker.
  assert.equal(isStill([look(90), one(120), look(90), one(130)]), true);
});

test("an empty map is no picture", () => {
  const look = (dot) => Uint8Array.from({ length: 120 * 75 }, (_, i) => dot(i % 120, Math.floor(i / 120)));
  assert.equal(isBlank(look(() => 0)), true);
  assert.equal(isBlank(look(() => 200)), true);
  // Only sky, and a black map with one line left on it.
  assert.equal(isBlank(look((x, y) => 100 + y)), true);
  assert.equal(isBlank(look((x) => (x === 60 ? 255 : 0))), true);
  // Fog and sea everywhere, and a small town in one corner.
  assert.equal(isBlank(look((x, y) => (x < 40 && y < 25 && (x + y) % 2 ? 90 : 140))), false);
  // Names and buttons over an empty map aren't the map, also when the map was there a moment ago or comes a moment later.
  const map = look((x, y) => (x * 37 + y * 11) % 200), names = (under) => look((x, y) => (y < 15 ? (x % 2) * 255 : under[y * 120 + x])), empty = look(() => 0);
  assert.equal(isBlank(names(map), map), false);
  assert.equal(isBlank(names(empty), empty), true);
  assert.equal(isBlank(names(empty), map), true);
  assert.equal(isBlank(names(map), empty), true);
});

test("a step that never ends is given up", async () => {
  await assert.rejects(within(20, new Promise(() => {}), "too late"), /too late/);
  assert.equal(await within(1000, Promise.resolve(7), "too late"), 7);
  await assert.rejects(within(1000, Promise.reject(new Error("its own")), "too late"), /its own/);
});

test("a picture that was never taken is missing", () => {
  const stops = [{ name: "Tower" }, { name: "Bridge" }], all = [{ name: "Opening view", file: "0.jpg" }, { name: "Tower", file: "1.jpg" }, { name: "Bridge", file: "2.jpg" }];
  assert.deepEqual(missing(all, stops), []);
  assert.deepEqual(missing(all.slice(1), stops, false), []);
  // The browser never started.
  for (const none of [[], undefined]) assert.deepEqual(missing(none, stops).map((s) => s.name), ["Opening view", "Tower", "Bridge"]);
  assert.deepEqual(missing(all.with(1, { name: "Tower", problem: "The map is blank" }), stops), [{ name: "Tower", problem: "The map is blank" }]);
  assert.deepEqual(missing([...all, all[2]], stops).map((s) => s.name), ["Bridge"]);
  // Another run took them away.
  assert.equal(missing(all, stops, true, import.meta.dirname).length, 3);
});

const png = (dot) => sharp(Uint8Array.from({ length: 9000 }, (_, i) => dot(i)), { raw: { width: 120, height: 75, channels: 1 } }).png().toBuffer();
const town = await png((i) => (i * 37) % 200), later = await png((i) => 255 - ((i * 37) % 200)), black = await png(() => 0), never = new Promise(() => {}), pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** A stand-in for the browser. The id of each landmark says what goes wrong there. */
function browsers({ started = () => {}, slowly = 0, by = "a test" } = {}) {
  return async () => {
    await pause(slowly);
    started();
    let wrong = "", says = [], checks = 0, programs = 0, shot = 0;
    const file = (path, status) => { const r = { url: () => `http://site/places/us/portland/${path}`, resourceType: () => "fetch", failure: () => null }; page.emit("request", r); if (status) { page.emit("response", { ...r, status: () => status }); page.emit("requestfinished", r); } };
    const label = { waitFor: async () => { if (["closed", "failed"].includes(wrong)) throw Object.assign(new Error("Timeout 40000ms exceeded."), { name: "TimeoutError" }); }, boundingBox: async () => (wrong === "gone" ? never : { x: 0, y: 0, width: 120, height: 75 }), evaluate: async () => wrong === "lost" };
    const status = { filter: () => status, first: () => status, getByRole: () => status, waitFor: async () => {}, allInnerTexts: async () => says };
    const page = Object.assign(new EventEmitter(), {
      goto: async (url) => {
        wrong = new URL(url).searchParams.get("building") ?? ""; says = []; checks = shot = 0; programs = wrong === "compiling" ? 1 : 0;
        if (wrong === "broken") page.emit("pageerror", new Error("x is not a function"));
        if (wrong === "unpainted") page.emit("console", { type: () => "error", text: () => "THREE.WebGLProgram: Shader Error 0" });
        if (wrong === "plain") file("near/tower.bin", 404);
        if (wrong === "loading") file("near/tower.bin");
        if (wrong === "waits") says = ["Loading Portland..."];
        if (wrong === "failed") says = ["Portland could not be loaded."];
        if (wrong === "fine") { file("road-facts.json", 404); file("squares/a/1_1.json", 503); file("squares/a/1_1.json", 200); }
      },
      getByLabel: () => label, getByRole: () => status, evaluate: async (what) => (what.name === "drawsWith" ? by : wrong === "hangs" ? never : programs),
      screenshot: async ({ style }) => {
        shot++;
        if (wrong.startsWith("crawls")) await pause(1500);
        if (wrong === "crawls-empty") return black;
        // The bare map is looked at once four looks were alike. "first" draws its first real frame then, and "redrawn" a new one after it.
        if (style) { checks++; shot = 0; }
        if (wrong === "late" && checks) says = ["Some map details could not be loaded."];
        if (wrong === "moving") return shot % 2 ? later : town;
        // Only the bare map shows something, so the picture itself would be empty.
        if (wrong === "hollow") return style ? town : black;
        // The look after the bare map is the one that is kept. Nobody checks what comes after that.
        if (wrong === "after") return checks && shot > 1 ? later : town;
        return wrong === "blank" || (wrong === "first" && !checks) ? black : wrong === "redrawn" && (checks > 1 || (checks && !style)) ? later : town;
      },
    });
    return { newContext: async () => ({ newPage: async () => page, addInitScript: async () => {} }), close: async () => {} };
  };
}
const folder = (t) => { const out = mkdtempSync(join(import.meta.dirname, ".pictures-")); t.after(() => rmSync(out, { recursive: true, force: true })); return out; };
const stopsOf = (...ids) => ids.map((id) => ({ id, name: id }));

test("a failed, blank or hanging map says so, and the next picture starts afresh", async (t) => {
  const out = folder(t), stops = stopsOf("fine", "blank", "lost", "late", "hangs", "gone", "last");
  let started = 0;
  // Left by an earlier run.
  for (const old of ["2.jpg", "2-back.jpg", "9.jpg"]) writeFileSync(join(out, old), "old");
  const shots = await pictures("http://site", "us/portland", stops, out, { launch: browsers({ started: () => started++ }), seconds: 5 });
  assert.deepEqual(shots.map((s) => s.problem), [undefined, undefined, "The map was still blank after 5 seconds", "The map lost the graphics card", "The page says: Some map details could not be loaded.", "The browser didn't answer for 5 seconds", "The browser didn't answer for 5 seconds", undefined]);
  assert.deepEqual(readdirSync(out).sort(), ["0.jpg", "1.jpg", "7.jpg"]);
  assert.equal(started, 6);
  assert.equal(missing(shots, stops).length, 5);

  // Time runs out in the middle of one, and the rest are named.
  const few = await pictures("http://site", "us/portland", stops.slice(4), out, { launch: browsers(), opening: false, minutes: 0.02, seconds: 3 });
  assert.deepEqual(few.map((s) => s.problem), ["The time for pictures ran out", "Skipped. The time for pictures ran out", "Skipped. The time for pictures ran out"]);
  const none = await pictures("http://site", "us/portland", stops, out, { launch: () => assert.fail("no time to start"), until: Date.now() });
  assert.equal(missing(none, stops).length, 8);
  assert.deepEqual(readdirSync(out), []);
  await assert.rejects(pictures("http://site", "us/portland", stops, out, { launch: async () => { throw new Error("no browser here"); } }), /no browser here/);
});

test("the picture that is kept is the one that was checked", async (t) => {
  const out = folder(t), dots = (what) => sharp(what).grayscale().raw().toBuffer();
  const shots = await pictures("http://site", "us/portland", stopsOf("first", "redrawn", "after"), out, { launch: browsers(), opening: false, seconds: 15 });
  assert.deepEqual(shots.map((s) => s.problem), [undefined, undefined, undefined]);
  for (const [i, checked] of [town, later, town].entries()) assert.deepEqual(await dots(join(out, `${i}.jpg`)), await dots(await sharp(checked).jpeg({ quality: 80 }).toBuffer()));
  const [hollow] = await pictures("http://site", "us/portland", stopsOf("hollow"), out, { launch: browsers(), opening: false, seconds: 5 });
  assert.equal(hollow.problem, "The map was still blank after 5 seconds");
  assert.deepEqual(readdirSync(out), []);
});

test("a map that isn't complete is no picture, however still it stands", async (t) => {
  const out = folder(t), shots = await pictures("http://site", "us/portland", stopsOf("plain", "loading", "compiling", "broken", "unpainted", "fine"), out, { launch: browsers(), opening: false, seconds: 5 });
  assert.deepEqual(shots.map((s) => s.problem), ["A file didn't load: near/tower.bin (404)", "The map was still loading after 5 seconds: near/tower.bin", "The map was still loading after 5 seconds", "The page has an error: x is not a function", "The page has an error: THREE.WebGLProgram: Shader Error 0", undefined]);
  assert.deepEqual(readdirSync(out), ["5.jpg"]);
});

test("a browser that starts slowly doesn't get its time twice", async (t) => {
  const out = folder(t), began = Date.now(), [shot] = await pictures("http://site", "us/portland", stopsOf("fine"), out, { launch: browsers({ slowly: 1000 }), opening: false, minutes: 1.5 / 60 });
  assert.equal(shot.problem, "The time for pictures ran out");
  assert.ok(Date.now() - began < 1900);
  await pause(3000);
  assert.equal(existsSync(join(out, "0.jpg")), false);
});

const SOFT = "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)";
test("only a view that still changes or loads speaks for a slow computer", async (t) => {
  const took = (ids, by) => pictures("http://site", "us/portland", stopsOf(...ids), folder(t), { launch: browsers({ by }), opening: false, seconds: 4 });
  const soft = await took(["moving", "loading", "compiling", "blank", "hollow", "waits", "failed", "plain", "broken", "closed", "hangs"], SOFT);
  assert.deepEqual(soft.map((s) => s.slow), [true, true, true, ...Array(8).fill(false)]);
  // One look takes so long that four don't fit, long after the last file came.
  const crawl = await took(["crawls", "crawls-empty"], SOFT);
  assert.deepEqual(crawl.map((s) => [s.problem, s.slow]), [["The view was drawn too slowly to check it in 4 seconds", true], ["The view was drawn too slowly to check it in 4 seconds", false]]);
  assert.equal((await took(["crawls"], "ANGLE (Apple, ANGLE Metal Renderer: Apple M4)"))[0].slow, false);
  assert.equal(soft[5].problem, "The page says: Loading Portland...");
  assert.equal(soft[6].problem, "The map didn't open in 40 seconds. The page says: Portland could not be loaded.");
  const skipped = { name: "last", problem: "Skipped", skipped: true };
  assert.match(tooSlow([...soft.slice(0, 3), skipped]), /not about your place[^]*without a graphics card here \(ANGLE[^]*chrome:\/\/gpu[^]*maintainer's review/);
  // One that is empty or broken, and it isn't only the computer.
  for (const s of [...soft.slice(3, 9), crawl[1]]) assert.equal(tooSlow([soft[0], s]), "");
  // One that never came to a look says nothing by itself, and doesn't speak against the others.
  for (const s of soft.slice(9)) { assert.equal(tooSlow([s]), ""); assert.notEqual(tooSlow([soft[0], s]), ""); }
  for (const none of [[], [skipped]]) assert.equal(tooSlow(none), "");
  // With a graphics card, a file that never comes isn't the computer's fault.
  const card = await took(["moving", "loading", "hangs"], "ANGLE (Apple, ANGLE Metal Renderer: Apple M4)");
  assert.deepEqual(card.map((s) => s.slow), [true, false, false]);
  for (const s of card.slice(1)) assert.equal(tooSlow([card[0], s]), "");
  assert.doesNotMatch(tooSlow(card.slice(0, 1)), /without a graphics card here/);
});
