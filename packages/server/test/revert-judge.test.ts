/**
 * BUG-124: telling a revert from other work on the base, by its files. Real git in a temporary repository; only the
 * commits are made up.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runGit } from "../src/git-run.ts";
import { createRevertJudge, REVERT_LOOKS, type Landed } from "../src/revert-judge.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo;
let starts = 0;
let logs: string[] = [];
let judge: ReturnType<typeof createRevertJudge>;
const git = (...args: string[]) => repo.git(repo.main, ...args).trim();

beforeEach(async () => {
  repo = await cardRepo();
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "alias.put", `!f() { printf '%b' "$1" | git hash-object -w --stdin; }; f`);
  git("commit", "-q", "--allow-empty", "-m", "start");
  [starts, logs] = [0, []];
  judge = createRevertJudge(
    (top, args, options) => {
      starts++;
      return runGit("git", top, args, options);
    },
    (line) => void logs.push(line),
  );
});
afterEach(() => repo.dispose());

type Files = Record<string, string | null>;
/** A commit on `parents` with the files of the first, changed by `files`; null deletes one. */
function commit(parents: string[], files: Files, message = "work"): string {
  git("read-tree", parents[0]!);
  for (const [path, text] of Object.entries(files)) {
    if (text === null) git("rm", "-q", "--cached", path);
    else {
      git("update-index", "--add", "--cacheinfo", `100644,${git("put", text)},${path}`);
    }
  }
  return git("commit-tree", git("write-tree"), ...parents.flatMap((p) => ["-p", p]), "-m", message);
}
const FEATURE = { "a.txt": "a1\\na2\\na3\\n", "b.txt": "b\\n" };
const GONE = { "a.txt": null, "b.txt": null };
const start = () => git("rev-parse", "HEAD");
const of = (landed: Omit<Landed, "tip">, main: string) => judge.of(repo.main, { ...landed, tip: landed.head }, main);

/** A feature of one commit, merged into a main with work of its own. */
function merged() {
  const head = commit([start()], FEATURE);
  const main = commit([start()], { "own.txt": "own\\n" });
  const merge = commit([main, head], { ...FEATURE });
  return { head, merge };
}

describe("what the base's files say", () => {
  it("is sure of a revert, by the merge found in the history or given", async () => {
    const { head, merge } = merged();
    const main = commit([merge], GONE);
    const sure = { seems: false, merge, head };
    expect(await of({ head }, main)).toEqual(sure);
    expect(await of({ head, merge }, commit([main], { "own.txt": "more\\n" }))).toEqual(sure);
  });

  it("is sure of the revert of a rebased feature", async () => {
    const first = commit([start()], { "a.txt": FEATURE["a.txt"] });
    const head = commit([first], { "b.txt": FEATURE["b.txt"] });
    const own = commit([start()], { "own.txt": "own\\n" });
    const merge = commit([commit([own], { "a.txt": FEATURE["a.txt"] })], { "b.txt": FEATURE["b.txt"] });
    expect(await of({ head, merge }, merge)).toBeNull();
    expect(await of({ head, merge }, commit([merge], GONE))).toEqual({ seems: false, merge, head });
  });

  it("only thinks so when work came after the revert, or a commit names it and the files don't tell", async () => {
    const { head, merge } = merged();
    const likely = { seems: true, merge, head };
    expect(await of({ head }, commit([commit([merge], GONE)], { "a.txt": "new\\n" }))).toEqual(likely);
    const named = `Revert most of it\n\nThis reverts commit ${merge}.`;
    expect(await of({ head }, commit([merge], { "a.txt": "a1\\n", "b.txt": null }, named))).toEqual(likely);
  });

  it.each<[string, Files[]]>([
    ["some of its lines gone", [{ "a.txt": "a1\\n" }]],
    ["one of its files gone", [{ "b.txt": null }]],
    ["reverted, put back and changed", [GONE, FEATURE, { "a.txt": "a1\\nchanged\\n" }]],
    ["only cards changed", [{ ".featra/cards/FEAT-1-ship.md": "x" }]],
  ])("is no revert: %s", async (_, later) => {
    const { head, merge } = merged();
    let main = merge;
    for (const [i, files] of later.entries())
      main = commit([main], files, i === 0 && later.length > 1 ? `This reverts commit ${merge}.` : "work");
    expect(await of({ head }, main)).toBeNull();
    expect(logs).toEqual([]);
  });

  it("is no revert of a feature made on a branch that was merged and reverted", async () => {
    const { head, merge } = merged();
    const tip = commit([head], { "late.txt": "late\\n" });
    const main = commit([commit([merge], GONE), tip], { "late.txt": "late\\n" });
    expect(await of({ head: tip }, main)).toBeNull();
  });

  it("is sure when each file is as just before the merge, also a small binary one that was renamed", async () => {
    const [before, after] = ["\\0one\\0", "\\0two\\0"];
    const base = commit([start()], { "old.bin": before });
    const head = commit([base], { "old.bin": null, "new.bin": before, "a.txt": "a\\n" });
    const own = commit([base], { "old.bin": after });
    const merge = commit([own, head], { "old.bin": null, "new.bin": after, "a.txt": "a\\n" });
    const main = commit([merge], { "old.bin": after, "new.bin": null, "a.txt": null });
    expect(await of({ head }, commit([main], { "own.txt": "own\\n" }))).toEqual({ seems: false, merge, head });
  });
  it("says nothing of a feature that isn't merged, or is the base's last commit", async () => {
    const { head, merge } = merged();
    expect(await of({ head }, start())).toBeNull();
    expect(await of({ head }, merge)).toBeNull();
  });
});

describe("an answer that isn't clear", () => {
  it("is no revert past the limit of commits looked at, and is logged once", async () => {
    const { head, merge } = merged();
    let main = commit([merge], GONE);
    for (let i = 0; i <= REVERT_LOOKS; i++) main = commit([main], { "a.txt": `other ${i}\\n` });
    expect(await of({ head }, main)).toBeNull();
    expect(await of({ head }, main)).toBeNull();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain(`more than ${REVERT_LOOKS} later commits`);
  });

  it("is no revert when git fails, and asks again", async () => {
    const { merge } = merged();
    const head = "1".repeat(40);
    expect(await of({ head, merge }, commit([merge], GONE))).toBeNull();
    expect(logs).toHaveLength(1);
    const before = starts;
    expect(await of({ head, merge }, commit([merge], GONE))).toBeNull();
    expect(starts).toBeGreaterThan(before);
  });
});

it("merges nothing to tell while nothing on the base touched what the merge brought", async () => {
  const { head, merge } = merged();
  let main = merge;
  for (let i = 0; i < 30; i++) main = commit([main], { "own.txt": `own ${i}\\n` });
  const before = starts;
  expect(await of({ head }, main)).toBeNull();
  // Whether it is in the base's history, where, and what the commits after it touched.
  expect(starts - before).toBeLessThanOrEqual(3);
});

it("asks git once for the same commits", async () => {
  const { head, merge } = merged();
  const main = commit([merge], GONE);
  await of({ head }, main);
  const before = starts;
  await of({ head }, main);
  expect(starts).toBe(before);
});
