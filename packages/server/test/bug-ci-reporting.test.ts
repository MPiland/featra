/**
 * STORY-100 re-review: which commit CI speaks for a bug from (`reportingOf`). The nearest commit with the bug's code
 * that CI finished checking, though a nearer one is still being checked; a commit still being checked only when none
 * finished. A commit GitHub stops having after the first page of its checks can't be read, rather than reading as one
 * with no checks. The real reads through `gh`; `gh` is a small script standing in for GitHub's REST API.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reportingOf } from "../src/bug-ci.ts";
import { writeGhWrapper } from "./fake-gh.ts";

const REPO = "acme/app";
const sha = (c: string) => c.repeat(40);
const RUNNING = sha("a");
const PASSED = sha("b");
const FAILED = sha("c");
const PAGED = sha("d");

// Each commit's check runs, by the first letter of its SHA: a running one, a passed one, a failed one, and one whose
// first page is full and whose second GitHub no longer has.
const SCRIPT = `
const path = process.argv[3] || "";
const m = /commits\\/(\\w)\\w*\\/(check-runs|status)\\?per_page=100&page=(\\d+)/.exec(path);
const out = (o) => process.stdout.write(JSON.stringify(o));
if (!m) { out({}); process.exit(0); }
const [, c, what, page] = m;
const run = (status, conclusion) => ({ name: "ci", status, conclusion });
if (what === "status") { out({ state: "pending", total_count: 0, statuses: [] }); process.exit(0); }
if (c === "d" && page === "2") {
  out({ message: "No commit found for SHA: x", status: "422" });
  process.stderr.write("gh: No commit found for SHA: x (HTTP 422)");
  process.exit(1);
}
const runs = { a: [run("in_progress", null)], b: [run("completed", "success")], c: [run("completed", "failure")] };
if (c === "d") out({ total_count: 150, check_runs: Array.from({ length: 100 }, () => run("completed", "success")) });
else out({ total_count: (runs[c] || []).length, check_runs: runs[c] || [] });
`;

let bin = "";
let ghCommand = "";
beforeAll(async () => {
  bin = await mkdtemp(join(tmpdir(), "featra-gh-reporting-"));
  const script = join(bin, "gh.cjs");
  await writeFile(script, SCRIPT);
  ghCommand = (await writeGhWrapper(bin, script)).command;
});
afterAll(async () => {
  await rm(bin, { recursive: true, force: true });
});

const read = (shas: string[]) => reportingOf(bin, REPO, shas, { ghCommand });

describe("the commit CI speaks for a bug from", () => {
  it("is the nearest one CI finished checking, past a nearer one it is still checking", async () => {
    expect(await read([RUNNING, PASSED, FAILED])).toMatchObject({ sha: PASSED, checks: { verdict: "passing" } });
    expect(await read([RUNNING, FAILED])).toMatchObject({ sha: FAILED, checks: { verdict: "failing" } });
  });

  it("is one still being checked only when CI finished none", async () => {
    expect(await read([RUNNING])).toMatchObject({ sha: RUNNING, checks: { verdict: "pending" } });
  });

  it("can't be read when GitHub stops having a commit after the first page of its checks", async () => {
    expect(await read([PAGED, PASSED])).toBeNull();
  });
});
