import assert from "node:assert/strict";
import test from "node:test";
import { post } from "../scripts/post-butter.mjs";
import { describe as format, metrics, places } from "../scripts/butter-result.mjs";

const repo = "william-wei-zhu/opencities", source = "someone/timings";
const revision = "c".repeat(40), head = "a".repeat(40), base = "b".repeat(40);
const webp = Buffer.from("RIFF\x04\0\0\0WEBP", "latin1");
const body = "<!-- butter-timing -->\nnew";
const bot = (text) => ({ id: 7, user: { login: "github-actions[bot]" }, body: text });
const describe = () => ({ body, description: "advice" });

// Every request is answered here, so nothing reaches the network.
async function run({ picture, comments = [], override = () => undefined, summarize = describe } = {}) {
  const calls = [];
  const fetch = async (url, options) => {
    const method = options.method ?? "GET";
    calls.push({ url, method, headers: options.headers, body: options.body });
    const replaced = override(url);
    if (replaced) return replaced;
    const json = (value) => new Response(JSON.stringify(value));
    if (url === `https://api.github.com/repos/${source}/git/ref/heads/main`) return json({ object: { sha: revision } });
    if (url === `https://raw.githubusercontent.com/${source}/${revision}/19-2.json`) return json({ pr: 42, base, picture });
    if (url === `https://raw.githubusercontent.com/${source}/${revision}/19-2.webp`) return new Response(webp);
    const path = url.replace(`https://api.github.com/repos/${repo}/`, "");
    if (path === "actions/workflows/frames.yml") return json({ id: 5 });
    if (path.startsWith("actions/workflows/frames.yml/runs?")) {
      const one = { id: 19, run_attempt: 2, head_sha: head, head_branch: "topic", head_repository: { id: 3 },
        conclusion: "success", event: "pull_request", repository: { full_name: repo }, workflow_id: 5,
        path: ".github/workflows/frames.yml" };
      return json({ workflow_runs: [one, { ...one, id: 18 }] });
    }
    if (path === "pulls/42") {
      return json({ number: 42, state: "open", base: { ref: "main", sha: base, repo: { full_name: repo } },
        head: { sha: head, ref: "topic", repo: { id: 3 } } });
    }
    if (path.startsWith("compare/")) return json({ merge_base_commit: { sha: base } });
    if (path.startsWith("issues/42/comments?")) return json(comments);
    if (method !== "GET") return json({});
    throw Error("Unexpected request " + url);
  };
  const errors = await post({ source, token: "secret", fetch, describe: summarize });
  return { errors, calls, writes: calls.filter((c) => c.method !== "GET") };
}

test("posts one comment last, from one results revision, without statuses or leaking the token", async () => {
  const seen = [];
  const { errors, calls, writes } = await run({ picture: true, summarize: (...args) => (seen.push(args), describe()) });
  assert.equal(errors, 0);
  assert.deepEqual(seen[0].slice(1), [{ run: 19, attempt: 2, pr: 42, head, base }, { source, revision }]);
  assert.equal(writes.length, 1);
  assert.equal(calls.at(-1), writes[0]);
  assert.equal(writes[0].url, `https://api.github.com/repos/${repo}/issues/42/comments`);
  assert.deepEqual(JSON.parse(writes[0].body), { body });
  assert(calls.some((c) => c.url.endsWith(`${revision}/19-2.webp`)));
  assert(!calls.some((c) => c.url.includes("statuses")));
  for (const c of calls) assert.equal(Boolean(c.headers), c.url.startsWith("https://api.github.com/"));
});

test("keep an unchanged report pinned but link every new attempt at the current revision", async () => {
  const id = { run: 19, attempt: 2, pr: 42, head, base };
  const views = ["opening", "above"].map(name => ({ name, raw: 0, masked: 0, controlRaw: 0, controlMasked: 0,
    max: 0, mask: 0, pixels: 900000 }));
  const proof = { sameCounts: true, sameGeometry: true, samePictures: true, bytes: 42, views };
  const timings = Object.fromEntries(metrics.map(m => [m, Array(4).fill(Array(7).fill(10))]));
  const report = { ...id, picture: true, cores: "4-7", governors: ["performance", "performance"],
    result: Object.fromEntries(places.map(p => [p, { proof, counts: true, lowState: false, timings }])) };
  const old = format(report, id, { source, revision: "d".repeat(40) });
  const update = text => run({ comments: [bot(text)], summarize: format,
    override: url => url.endsWith(".json") ? Response.json(report) : undefined });
  const { errors, writes } = await update(old.body);
  assert.equal(errors, 0);
  assert.deepEqual(writes, []);
  for (const prior of [{ run: 18, attempt: 2 }, { run: 19, attempt: 1 }]) {
    const before = format({ ...report, ...prior }, { ...id, ...prior }, { source, revision: "d".repeat(40) });
    const changed = await update(before.body);
    assert.equal(changed.errors, 0);
    assert.deepEqual(changed.writes.map(c => c.method), ["PATCH"]);
    const posted = JSON.parse(changed.writes[0].body).body;
    for (const url of [`https://github.com/${repo}/actions/runs/19/attempts/2`,
      `https://github.com/${source}/blob/${revision}/19-2.json`, `https://raw.githubusercontent.com/${source}/${revision}/19-2.webp`]) {
      assert.ok(posted.includes(url));
    }
    assert.ok(!posted.includes("d".repeat(40)));
  }
});

test("updates its earlier comment and leaves an unchanged one alone", async () => {
  const changed = await run({ comments: [bot("<!-- butter-timing -->\nold")] });
  assert.deepEqual(changed.writes.map((c) => [c.method, c.url]),
    [["PATCH", `https://api.github.com/repos/${repo}/issues/comments/7`]]);
  assert(!changed.calls.some((c) => c.url.endsWith(".webp")));
  assert.deepEqual((await run({ comments: [bot(body)] })).writes, []);
});

test("writes nothing when anything before the comment fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const failing = (part, response = () => new Response("", { status: 500 })) =>
    ({ override: (url) => url.includes(part) ? response() : undefined });
  for (const options of [
    failing("/19-2.json"), failing("/pulls/42"), failing("/compare/"), failing("/comments?"),
    failing(".webp", () => new Response("", { status: 404 })),
    failing(".webp", () => new Response("not a picture")),
    failing(".webp", () => new Response(Buffer.concat([webp, Buffer.alloc(256 * 1024)]))),
    { summarize: () => { throw Error("Invalid butter report"); } },
  ]) {
    const { errors, writes } = await run({ picture: true, ...options });
    assert.equal(errors, 1);
    assert.deepEqual(writes, []);
  }
  await assert.rejects(run(failing("/git/ref/")), /500/);
});
