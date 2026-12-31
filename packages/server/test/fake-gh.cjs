// A stand-in for the GitHub CLI (STORY-11): the platform faked, never Featra's own logic. It keeps its GitHub in a JSON
// file (FAKE_GH_STATE): whether it is signed in and the repo's PRs. Each call is appended to FAKE_GH_STATE + ".calls"
// as one JSON line with its arguments and what came in on standard input. A PR's head commit is the tip of its branch
// in the bare repository that stands in for GitHub (`remote`), as on GitHub. Workflow runs (`runs`) belong to a commit and
// hold artifacts, each a set of files that `run download` writes out as GitHub's CLI does.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const statePath = process.env.FAKE_GH_STATE;
const read = () => JSON.parse(fs.readFileSync(statePath, "utf8"));
// Written whole, then renamed into place (BUG-65): a call or test reading it sees the old state or the new one.
const write = (state) => {
  const next = `${statePath}.${process.pid}.tmp`;
  fs.writeFileSync(next, JSON.stringify(state, null, 2));
  // On Windows the rename is refused while a reader has the file open: it is tried again shortly.
  for (let tries = 0; ; tries++) {
    try {
      return fs.renameSync(next, statePath);
    } catch (err) {
      if (tries >= 200 || !["EPERM", "EACCES", "EBUSY"].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
};
const args = process.argv.slice(2);
const input = args.includes("--input") ? fs.readFileSync(0, "utf8") : "";
// A slow start (BUG-21): `gh pr view` is late to begin, as a process spawned under load is.
const slowStart = JSON.parse(fs.readFileSync(statePath, "utf8")).viewStartDelayMs;
if (slowStart && args[0] === "pr" && args[1] === "view") {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, slowStart);
}
// A slow GitHub (PR #140): each `gh api` call answers late, as on a loaded CI runner.
const apiDelay = JSON.parse(fs.readFileSync(statePath, "utf8")).apiDelayMs;
if (apiDelay && args[0] === "api") Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, apiDelay);
fs.appendFileSync(`${statePath}.calls`, `${JSON.stringify({ args, input })}\n`);
// A call that GitHub answers only once the test removes `hold.file` (BUG-137).
const { hold } = JSON.parse(fs.readFileSync(statePath, "utf8"));
if (hold && args.join(" ").includes(hold.call)) {
  while (fs.existsSync(hold.file)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
}
/** Whether this call is at or past call `from` of its command, counted from 1 (BUG-88). */
const reached = (from) =>
  from !== undefined &&
  fs
    .readFileSync(`${statePath}.calls`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line).args)
    .filter((a) => a[0] === args[0] && a[1] === args[1]).length >= from;

const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const fail = (message, code = 1) => {
  process.stderr.write(`${message}\n`);
  process.exit(code);
};
const flag = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const state = read();
const OWNER = "acme";
const REPO = "app";
if (reached(state.failFrom?.[`${args[0]} ${args[1]}`])) fail("error connecting to api.github.com");

/** The tip of `branch` in the remote, as GitHub would have it; null when the remote doesn't have it. */
function tipOf(branch) {
  if (!state.remote) return null;
  try {
    const oid = execFileSync("git", [
      "--git-dir",
      state.remote,
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/heads/${branch}`,
    ]);
    return String(oid).trim() || null;
  } catch {
    return null;
  }
}

/** Runs git in the remote that stands in for GitHub, as GitHub's own bot. */
function remoteGit(...gitArgs) {
  const identity = ["-c", "user.name=GitHub", "-c", "user.email=noreply@github.com"];
  try {
    const said = execFileSync("git", ["--git-dir", state.remote, ...identity, ...gitArgs], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, out: String(said).trim() };
  } catch (err) {
    return { code: typeof err.status === "number" ? err.status : 128, out: String(err.stdout ?? "").trim() };
  }
}

/** The tree merging the PR's head into its base makes, or null when it conflicts (STORY-12), as GitHub works it out. */
function mergedTree(pr) {
  const base = tipOf(pr.base);
  const head = tipOf(pr.head);
  if (!base || !head) return null;
  const r = remoteGit("merge-tree", "--write-tree", base, head);
  return r.code === 0 ? r.out.split(/\r?\n/)[0] : null;
}

/** The PR's head commit. A closed or merged PR keeps the head it had then, whatever its branch is at since. */
const headOf = (pr) => (pr.state === "OPEN" ? null : pr.headSha) ?? tipOf(pr.head) ?? undefined;

/** The PR's checks: those of its head commit when they are kept per commit, else its own. */
const checksOf = (pr) => (pr.checksAt ? (pr.checksAt[headOf(pr) ?? ""] ?? []) : (pr.checks ?? []));

const view = (pr) => ({
  number: pr.number,
  url: pr.url,
  state: pr.state,
  isDraft: pr.isDraft === true,
  statusCheckRollup: checksOf(pr),
  headRefOid: reached(state.headlessFrom) ? undefined : headOf(pr),
  headRepository: { name: REPO },
  headRepositoryOwner: { login: pr.headOwner ?? OWNER },
  baseRefName: state.baseless ? undefined : pr.base,
  mergeCommit: pr.mergeSha ? { oid: pr.mergeSha } : null,
});

/** GitHub's bucket for a check run or a commit status. */
function bucketOf(check) {
  const status = String(check.status ?? "").toUpperCase();
  const outcome = String(check.conclusion ?? check.state ?? "").toUpperCase();
  if ("conclusion" in check && status !== "COMPLETED") return "pending";
  if (["SUCCESS", "NEUTRAL"].includes(outcome)) return "pass";
  if (outcome === "SKIPPED") return "skipping";
  if (outcome === "CANCELLED") return "cancel";
  if (["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(outcome)) return "fail";
  return "pending";
}

/** An artifact name matched against `run download -p`: `*` any characters, `?` one. */
const matches = (pattern, name) =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replaceAll("*", ".*")
      .replaceAll("?", ".")}$`,
  ).test(name);

/** A workflow run as `gh run list --json` gives it. */
const runView = (run) => ({
  databaseId: run.id,
  status: run.status ?? "completed",
  conclusion: run.conclusion ?? "success",
  headSha: run.headSha,
});

const [first, second] = args;
if (first === "--version") {
  if (state.versionDelayMs) sleep(state.versionDelayMs);
  if (state.versionFails) fail(state.versionFails);
  out("gh version 2.99.0 (fake)");
} else if (first === "auth" && second === "status") {
  const active = args.includes("--active");
  if (active && state.noActiveFlag) fail("unknown flag: --active\n\nUsage:  gh auth status [flags]");
  if (state.authDelayMs) sleep(state.authDelayMs);
  if (state.authFails) fail(state.authFails);
  if (!state.signedIn) fail("You are not logged into any GitHub hosts. To log in, run: gh auth login");
  if (state.staleAccount && !active)
    fail(
      "github.com\n  Logged in to github.com account fake\n\n  X Failed to log in to github.com account old\n  - The token in keyring is invalid.",
    );
  process.stdout.write("github.com\n  Logged in to github.com account fake\n");
} else if (first === "repo" && second === "view" && state.visibility) {
  if (!state.signedIn) fail("To get started with GitHub CLI, please run:  gh auth login", 4);
  out({ visibility: state.visibility });
} else if (first === "pr" && second === "list") {
  const head = flag("--head");
  const base = flag("--base");
  // As gh has it: open ones unless `--state` says closed, which takes merged ones too, or all.
  const asked = { closed: ["CLOSED", "MERGED"], merged: ["MERGED"], all: ["OPEN", "CLOSED", "MERGED"] };
  const states = asked[flag("--state")] ?? ["OPEN"];
  if (state.listFails) fail(state.listFails);
  // The user changes the card or the settings while Featra looks for a PR.
  if (state.whileListing) fs.writeFileSync(state.whileListing.file, state.whileListing.text);
  const found = state.prs.filter((pr) => pr.head === head && states.includes(pr.state) && (!base || pr.base === base));
  out(found.map(view));
} else if (first === "pr" && second === "view") {
  if (state.viewDelayMs) sleep(state.viewDelayMs);
  if (state.viewFails) fail(state.viewFails);
  const pr = state.prs.find((p) => p.url === args[2]);
  if (!pr) fail("GraphQL: Could not resolve to a PullRequest");
  if ((flag("--json") ?? "").split(",").includes("mergeable")) {
    out({ ...view(pr), mergeable: pr.state !== "OPEN" ? "UNKNOWN" : mergedTree(pr) ? "MERGEABLE" : "CONFLICTING" });
  } else out(view(pr));
} else if (first === "pr" && second === "merge") {
  // A merge commit of the head into the base, in the remote, only at the head commit asked for (STORY-12).
  const pr = state.prs.find((p) => p.url === args[2]);
  if (!pr) fail("GraphQL: Could not resolve to a PullRequest");
  if (!args.includes("--merge")) fail("fake gh: only merge commits");
  if (state.mergeFails) fail(state.mergeFails);
  if (pr.state !== "OPEN") fail(`Pull request #${pr.number} is not open`);
  // Someone changes its base, or GitHub stops answering, once Featra asked for the merge (BUG-104).
  if (state.atMerge?.base) pr.base = state.atMerge.base;
  if (state.atMerge?.viewFails) state.viewFails = state.atMerge.viewFails;
  const head = tipOf(pr.head);
  if (flag("--match-head-commit") !== head) fail("GraphQL: Head branch was modified. Review and try the merge again.");
  // Behind a merge queue, or with GitHub's own auto-merge, gh succeeds though nothing is merged yet (BUG-113).
  if (state.atMerge?.queued) {
    pr.queued = true;
    write(state);
    process.exit(0);
  }
  const tree = mergedTree(pr);
  if (!tree) fail(`X Pull request #${pr.number} is not mergeable: the merge commit cannot be cleanly created.`);
  const base = tipOf(pr.base);
  const commit = remoteGit("commit-tree", tree, "-p", base, "-p", head, "-m", `Merge pull request #${pr.number}`).out;
  remoteGit("update-ref", `refs/heads/${pr.base}`, commit, base);
  pr.state = "MERGED";
  pr.headSha = head;
  pr.mergeSha = commit;
  write(state);
  if (state.mergeLost) fail(state.mergeLost);
} else if (first === "pr" && second === "close") {
  // Closes the PR without merging it; its branch stays, as `gh pr close` without `--delete-branch` leaves it (STORY-58).
  const pr = state.prs.find((p) => p.url === args[2]);
  if (!pr) fail("GraphQL: Could not resolve to a PullRequest");
  if (args.length !== 3) fail("fake gh: pr close takes the PR alone");
  if (state.closeFails) fail(state.closeFails);
  if (pr.state === "MERGED") fail(`X Pull request #${pr.number} can't be closed because it was already merged`);
  pr.state = "CLOSED";
  write(state);
} else if (first === "pr" && second === "checks") {
  if (state.checksDelayMs) sleep(state.checksDelayMs);
  if (state.checksFail) fail(state.checksFail);
  const pr = state.prs.find((p) => p.url === args[2]);
  if (!pr) fail("GraphQL: Could not resolve to a PullRequest");
  // A push to the PR's branch between the read of its head and that of its checks (BUG-128).
  if (state.atChecks) remoteGit("update-ref", `refs/heads/${state.atChecks.branch}`, state.atChecks.to);
  const required = args.includes("--required");
  const all = checksOf(pr);
  const checks = all.filter((c) => !required || (pr.required ?? []).includes(c.name));
  // As gh 2.96.0 words it: with no checks at all it says so even when asked for the required ones (BUG-88).
  if (checks.length === 0) fail(`no ${all.length > 0 ? "required " : ""}checks reported on the '${pr.head}' branch`);
  out(checks.map((c) => ({ bucket: bucketOf(c), name: c.name })));
} else if (first === "api" && second === "repos/{owner}/{repo}/pulls" && flag("--method") === "POST") {
  if (state.createAnswer) fs.writeSync(1, JSON.stringify(state.createAnswer));
  if (state.createFails) fail(state.createFails);
  // The user changes the card while GitHub opens the PR.
  if (state.whileCreating) fs.writeFileSync(state.whileCreating.file, state.whileCreating.text);
  const body = JSON.parse(input);
  const same = (p) => p.head === body.head && p.base === body.base && p.state === "OPEN" && !p.headOwner;
  if (state.prs.some(same)) {
    fail(`gh: A pull request already exists for ${OWNER}:${body.head}. (HTTP 422)`);
  }
  // GitHub opens no PR for a branch with nothing that its base lacks (`refusesEmpty`); gh prints the body, then its message.
  const [from, into] = [tipOf(body.head), tipOf(body.base)];
  if (state.refusesEmpty && from && into && remoteGit("merge-base", "--is-ancestor", from, into).code === 0) {
    const errors = [
      { resource: "PullRequest", code: "custom", message: `No commits between ${body.base} and ${body.head}` },
    ];
    fs.writeSync(1, JSON.stringify({ message: "Validation Failed", errors, status: "422" }));
    fail("gh: Validation Failed (HTTP 422)");
  }
  const number = state.next++;
  const pr = { number, url: `https://github.com/${OWNER}/${REPO}/pull/${number}`, state: "OPEN", ...body };
  state.prs.push(pr);
  write(state);
  const head = { sha: tipOf(body.head) ?? undefined, repo: { full_name: `${OWNER}/${REPO}` } };
  out({ number, html_url: pr.url, state: "open", draft: false, merged_at: null, head });
} else if (first === "api" && second === "graphql") {
  // Whether a PR waits in a merge queue (BUG-113); a GitHub that is too old to have one doesn't know the field.
  const { query, variables } = JSON.parse(input);
  if (!query.includes("isInMergeQueue")) fail("fake gh: only the merge queue is asked by GraphQL");
  if (state.queueless) {
    out({ errors: [{ extensions: { code: "undefinedField" }, message: "Field 'isInMergeQueue' doesn't exist" }] });
    fail("gh: Field 'isInMergeQueue' doesn't exist on type 'PullRequest'");
  }
  const pr = state.prs.find((p) => p.url === variables.url);
  out({ data: { resource: pr ? { isInMergeQueue: pr.state === "OPEN" && pr.queued === true } : null } });
} else if (first === "run" && second === "list") {
  const commit = flag("--commit");
  const limit = Number(flag("--limit") ?? 20);
  out(
    (state.runs ?? [])
      .filter((r) => !commit || r.headSha === commit)
      .slice(0, limit)
      .map(runView),
  );
} else if (first === "run" && second === "download") {
  if (state.downloadFails) fail(state.downloadFails);
  const run = (state.runs ?? []).find((r) => String(r.id) === args[2]);
  if (!run) fail(`HTTP 404: Not Found`);
  const pattern = flag("-p");
  const into = flag("-D") ?? ".";
  const wanted = Object.entries(run.artifacts ?? {}).filter(([name]) => !pattern || matches(pattern, name));
  if (wanted.length === 0) fail("no valid artifacts found to download");
  // With a pattern, each artifact goes into a folder of its own name, as GitHub's CLI does.
  for (const [name, files] of wanted) {
    for (const [file, text] of Object.entries(files)) {
      const to = path.join(into, name, file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, text);
    }
  }
} else if (
  first === "api" &&
  /^repos\/[^/]+\/[^/]+\/commits\/[0-9a-f]+\/(check-runs|status|pulls)(\?|$)/.test(second)
) {
  // A commit's check runs, statuses and PRs (STORY-100); signed out, gh reads nothing.
  if (!state.signedIn) fail("You are not logged into any GitHub hosts. To log in, run: gh auth login");
  const [route, query = ""] = second.split("?");
  const [, , , , sha, what] = route.split("/");
  // GitHub has a commit once it is pushed: one `commitPulls` or `commitChecks` names. Of any other, as of one not
  // pushed yet, it says it has none (HTTP 422), and its combined status is an empty pending one.
  const known = sha in (state.commitPulls ?? {}) || sha in (state.commitChecks ?? {});
  if (!known && what !== "status") {
    const message = `No commit found for SHA: ${sha}`;
    process.stdout.write(JSON.stringify({ message, documentation_url: "https://docs.github.com/rest", status: "422" }));
    fail(`gh: ${message} (HTTP 422)`);
  }
  if (what === "pulls") {
    const numbers = (state.commitPulls ?? {})[sha] ?? [];
    // As the REST API lists a PR: its head branch and commit, its state, and when it merged.
    const listed = (p) => ({
      number: p.number,
      html_url: p.url,
      state: p.state === "OPEN" ? "open" : "closed",
      merged_at: p.state === "MERGED" ? "2026-11-10T12:00:00Z" : null,
      head: { ref: p.head, sha: p.headSha ?? tipOf(p.head) },
      base: { ref: p.base },
    });
    out(state.prs.filter((p) => numbers.includes(p.number)).map(listed));
    process.exit(0);
  }
  // One page at a time, `per_page` (30 by default, at most 100) from `page` (1 by default), as GitHub pages them.
  const params = new URLSearchParams(query);
  const size = Math.min(Number(params.get("per_page") ?? 30), 100);
  const page = (list) => list.slice((Number(params.get("page") ?? 1) - 1) * size).slice(0, size);
  const at = (state.commitChecks ?? {})[sha] ?? { runs: [], statuses: [] };
  if (what === "check-runs") out({ total_count: at.runs.length, check_runs: page(at.runs) });
  else out({ state: "pending", total_count: at.statuses.length, statuses: page(at.statuses) });
} else {
  fail(`unknown command: ${args.join(" ")}`);
}
