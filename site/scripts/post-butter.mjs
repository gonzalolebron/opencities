// Only run on main. The results repository is data, never checked out.
import { pathToFileURL } from "node:url";
import { describe } from "./butter-result.mjs";

const repo = "william-wei-zhu/opencities", marker = "<!-- butter-timing -->";

export async function post({ source, token, fetch = globalThis.fetch, describe: summarize = describe }) {
  if (!/^[a-z0-9-]+\/[a-z0-9_-]+$/i.test(source)) throw Error("Set BUTTER_RESULTS to owner/name");

  async function read(res, limit) {
    if (!res.ok) throw Error(`GitHub returned ${res.status}`);
    let size = 0;
    const chunks = [];
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > limit) throw Error("Oversized GitHub response");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  const options = () => ({ redirect: "error", signal: AbortSignal.timeout(15000) });
  async function api(path, method = "GET", body, repository = repo) {
    const res = await fetch(`https://api.github.com/repos/${repository}/${path}`, { ...options(), method, body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    return JSON.parse(await read(res, 8 * 1024 * 1024));
  }
  // Only api.github.com receives the token. Never send it to the raw file host.
  const download = (url) => fetch(url, options());

  const { object } = await api("git/ref/heads/main", "GET", undefined, source);
  const revision = object.sha;
  if (!/^[0-9a-f]{40}$/.test(revision)) throw Error("Bad results revision");
  const results = `https://raw.githubusercontent.com/${source}/${revision}`;

  const workflow = await api("actions/workflows/frames.yml");
  const { workflow_runs } = await api("actions/workflows/frames.yml/runs?event=pull_request&per_page=100");
  const seen = new Set();
  let errors = 0;
  for (const run of workflow_runs) {
    if (!run.head_repository) continue;
    const key = `${run.head_repository.id}:${run.head_branch}:${run.head_sha}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (run.conclusion !== "success" || run.event !== "pull_request" || run.repository.full_name !== repo ||
        run.workflow_id !== workflow.id || run.path !== ".github/workflows/frames.yml") continue;
    try {
      const name = `${run.id}-${run.run_attempt}`;
      const report = await download(`${results}/${name}.json`);
      if (report.status === 404) continue;
      const data = JSON.parse(await read(report, 65536));
      if (!Number.isSafeInteger(data.pr) || data.pr <= 0) throw Error("Bad PR number");
      const pr = await api(`pulls/${data.pr}`);
      if (pr.state !== "open" || pr.base.ref !== "main" || pr.base.repo.full_name !== repo ||
          pr.head.sha !== run.head_sha || pr.head.repo?.id !== run.head_repository.id ||
          pr.head.ref !== run.head_branch) continue;
      const comparison = await api(`compare/${pr.base.sha}...${pr.head.sha}?page=2&per_page=1`);
      const base = comparison.merge_base_commit.sha;
      if (base !== data.base) continue;
      const { body } = summarize(data, { run: run.id, attempt: run.run_attempt, pr: pr.number, head: pr.head.sha, base },
        { source, revision });
      if (!body.startsWith(marker)) throw Error("Comment has no marker");
      if (data.picture === true) {
        const picture = await read(await download(`${results}/${name}.webp`), 256 * 1024);
        if (picture.toString("latin1", 0, 4) !== "RIFF" || picture.toString("latin1", 8, 12) !== "WEBP") {
          throw Error("Picture is not WebP");
        }
      }
      const comments = `issues/${pr.number}/comments`;
      let previous;
      for (let page = 1; !previous; page++) {
        const list = await api(`${comments}?per_page=100&page=${page}`);
        previous = list.find((c) => c.user.login === "github-actions[bot]" && c.body.startsWith(marker));
        if (list.length < 100) break;
      }
      // Ignore branch movement only when comparing the same report. Never change the outgoing links.
      const old = previous?.body.match(/\/blob\/([a-f0-9]{40})\/(\d+-\d+)\.json\)/);
      const comparable = old?.[2] === name ? previous.body.replaceAll(`/${old[1]}/`, `/${revision}/`) : previous?.body;
      if (!previous) await api(comments, "POST", { body });
      else if (comparable !== body) await api(`issues/comments/${previous.id}`, "PATCH", { body });
    } catch (error) {
      console.error(`Could not post run ${run.id}: ${error.name}`);
      errors++;
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (await post({ source: process.env.BUTTER_RESULTS, token: process.env.GITHUB_TOKEN })) process.exitCode = 1;
}
