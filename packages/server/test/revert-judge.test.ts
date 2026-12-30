/**
 * BUG-124: telling a revert from other work on the base, by its files. Real git in a temporary repository; only the
 * commits are made up.
 */
import { describe, expect, it } from "vitest";
import { REVERT_LOOKS, type Landed } from "../src/revert-judge.ts";
import type { Files } from "./fast-commit.ts";
import { FEATURE, GONE, judgeRepo } from "./judge-repo.ts";

const j = judgeRepo();
const { commit } = j;
const merged = (squashed?: boolean) => j.merged(squashed);
const start = () => j.start;
const of = (landed: Omit<Landed, "tip">, main: string) => j.judge.of(j.dir, { ...landed, tip: landed.head }, main);
/** Main has a small file like one the feature adds, which git takes for the feature's, renamed. */
function alike() {
  const own = { "own2.txt": "p\nq\nr\n" };
  return { base: commit([start()], own), first: commit([start()], { "new.txt": "n\nq\nr\n" }) };
}

/** The base's log with `lines` above what it had. */
const log = (...lines: string[]) => ({ "log.md": [...lines, "old", ""].join("\n") });

describe("what the base's files say", () => {
  it("is sure of a revert, by the merge found in the history or given", async () => {
    const { head, merge } = merged();
    const main = commit([merge], GONE);
    const sure = { seems: false, merge, head };
    expect(await of({ head }, main)).toEqual(sure);
    expect(await of({ head, merge }, commit([main], { "own.txt": "more\n" }))).toEqual(sure);
  });

  it("is sure of the revert of a squashed feature", async () => {
    const { head, merge } = merged(true);
    expect(await of({ head, merge }, merge)).toBeNull();
    expect(await of({ head, merge }, commit([merge], GONE))).toEqual({ seems: false, merge, head });
  });

  it("is sure of the revert of a rebased feature", async () => {
    const first = commit([start()], { "a.txt": FEATURE["a.txt"] });
    const head = commit([first], { "b.txt": FEATURE["b.txt"] });
    const own = commit([start()], { "own.txt": "own\n" });
    const merge = commit([commit([own], { "a.txt": FEATURE["a.txt"] })], { "b.txt": FEATURE["b.txt"] });
    expect(await of({ head, merge }, merge)).toBeNull();
    expect(await of({ head, merge }, commit([merge], GONE))).toEqual({ seems: false, merge, head });
  });

  it("only thinks so when work came after the revert, or a commit names it and the files don't tell", async () => {
    const { head, merge } = merged();
    const likely = { seems: true, merge, head };
    expect(await of({ head }, commit([commit([merge], GONE)], { "a.txt": "new\n" }))).toEqual(likely);
    const named = `Revert most of it\n\nThis reverts commit ${merge}.`;
    expect(await of({ head }, commit([merge], { "a.txt": "a1\n", "b.txt": null }, named))).toEqual(likely);
  });

  it.each<[string, Files[]]>([
    ["some of its lines gone", [{ "a.txt": "a1\n" }]],
    ["one of its files gone", [{ "b.txt": null }]],
    ["one of its files emptied", [{ "b.txt": "" }]],
    ["other work", [{ "main.txt": "other\n" }]],
    ["reverted, put back and changed", [GONE, FEATURE, { "a.txt": "a1\nchanged\n" }]],
    ["only cards changed", [{ ".featra/cards/FEAT-1-ship.md": "x" }]],
  ])("is no revert: %s", async (_, later) => {
    const { head, merge } = merged();
    let main = merge;
    for (const [i, files] of later.entries())
      main = commit([main], files, i === 0 && later.length > 1 ? `This reverts commit ${merge}.` : "work");
    expect(await of({ head }, main)).toBeNull();
    expect(j.logs).toEqual([]);
  });

  it.each([false, true])(
    "thinks so when the base took its work out after an edit of the same file (squashed: %s)",
    async (squashed) => {
      const base = commit([start()], log());
      const head = commit([base], { ...FEATURE, ...log("feature") });
      const merge = commit(squashed ? [base] : [base, head], { ...FEATURE, ...log("feature") });
      const edited = commit([merge], log("own", "feature"));
      expect(await of({ head, merge }, edited)).toBeNull();
      const out = commit([edited], { ...GONE, ...log("own") }, "Move it to another repository");
      const likely = { seems: true, merge, head };
      expect(await of({ head, merge }, out)).toEqual(likely);
      expect(await of({ head, merge }, commit([out], log("later", "own")))).toEqual(likely);
      const back = commit([out], { ...FEATURE, ...log("later", "own", "feature") });
      expect(await of({ head, merge }, back)).toBeNull();
    },
  );

  it.each([false, true])(
    "is no revert when later work indented or wrote anew all the lines it added (squashed: %s)",
    async (squashed) => {
      const base = commit([start()], log());
      const work = log("one", "two");
      const head = commit([base], work);
      const merge = commit(squashed ? [base] : [base, head], work);
      for (const later of [log("  one", "  two"), log("three", "four")])
        expect(await of({ head, merge }, commit([merge], later))).toBeNull();
      const out = commit([commit([merge], log("own", "one", "two"))], log("own"));
      expect(await of({ head, merge }, out)).toEqual({ seems: true, merge, head });
    },
  );

  it("is no revert of a feature made on a branch that was merged and reverted", async () => {
    const { head, merge } = merged();
    const tip = commit([head], { "late.txt": "late\n" });
    const main = commit([commit([merge], GONE), tip], { "late.txt": "late\n" });
    expect(await of({ head: tip }, main)).toBeNull();
  });

  it("is sure when each file is as just before the merge, also a small binary one that was renamed", async () => {
    const [before, after] = ["\0one\0", "\0two\0"];
    const base = commit([start()], { "old.bin": before });
    const head = commit([base], { "old.bin": null, "new.bin": before, "a.txt": "a\n" });
    const own = commit([base], { "old.bin": after });
    const merge = commit([own, head], { "old.bin": null, "new.bin": after, "a.txt": "a\n" });
    const main = commit([merge], { "old.bin": after, "new.bin": null, "a.txt": null });
    expect(await of({ head }, commit([main], { "own.txt": "own\n" }))).toEqual({ seems: false, merge, head });
  });

  const NO_ALIKE = { "new.txt": null, "b.txt": null };

  it.each(["merged", "squashed", "rebased"])("is sure when main has a file like the feature's, %s", async (how) => {
    const { base, first } = alike();
    const head = commit([first], { "b.txt": "b\n" });
    const [a, b] = [{ "new.txt": "n\nq\nr\n" }, { "b.txt": "b\n" }];
    const on = how === "rebased" ? [commit([base], a)] : how === "merged" ? [base, head] : [base];
    const merge = commit(on, { ...a, ...b });
    expect(await of({ head, merge }, merge)).toBeNull();
    const main = commit([merge], NO_ALIKE, 'Revert "Ship it (#1)"\n\nReverts acme/app#1');
    expect(await of({ head, merge }, main)).toEqual({ seems: false, merge, head });
  });

  it("is as sure when asked first whether main still lacks it", async () => {
    const { base, first: head } = alike();
    const merge = commit([base, head], { "new.txt": "n\nq\nr\n" });
    const main = commit([merge], { "new.txt": null });
    const sure = { seems: false, merge, head };
    expect(await j.judge.still(j.dir, { ...sure, seems: false }, head, main)).toEqual(sure);
    expect(await of({ head, merge }, main)).toEqual(sure);
  });

  it("is no revert of a rebased feature when only its last commit is taken out", async () => {
    const { base, first } = alike();
    const head = commit([first], { "b.txt": "b\n" });
    const merge = commit([commit([base], { "new.txt": "n\nq\nr\n" })], { "b.txt": "b\n" });
    expect(await of({ head, merge }, commit([merge], { "b.txt": null }))).toBeNull();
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
    for (let i = 0; i <= REVERT_LOOKS; i++) main = commit([main], { "a.txt": `other ${i}\n` });
    expect(await of({ head }, main)).toBeNull();
    expect(await of({ head }, main)).toBeNull();
    expect(j.logs).toHaveLength(1);
    expect(j.logs[0]).toContain(`more than ${REVERT_LOOKS} later commits`);
  });

  it("is no revert when git fails, and asks again", async () => {
    const { merge } = merged();
    const head = "1".repeat(40);
    expect(await of({ head, merge }, commit([merge], GONE))).toBeNull();
    expect(j.logs).toHaveLength(1);
    const before = j.starts;
    expect(await of({ head, merge }, commit([merge], GONE))).toBeNull();
    expect(j.starts).toBeGreaterThan(before);
  });
});

it("merges nothing to tell while nothing on the base touched what the merge brought", async () => {
  const { head, merge } = merged();
  let main = merge;
  for (let i = 0; i < 30; i++) main = commit([main], { "own.txt": `own ${i}\n` });
  const before = j.starts;
  expect(await of({ head }, main)).toBeNull();
  // Whether it is in the base's history, where, and what the commits after it touched.
  expect(j.starts - before).toBeLessThanOrEqual(3);
});

it("keeps an answer while main goes on with other files, and asks again once one of the feature's changes", async () => {
  const { head, merge } = merged();
  const main = commit([commit([merge], { "a.txt": "a1\n" })], { "a.txt": "a1\na2\n" });
  expect(await of({ head }, main)).toBeNull();
  const before = j.starts;
  const later = commit([commit([main], { "own.txt": "more\n" })], { "own.txt": "again\n" });
  expect(await of({ head }, later)).toBeNull();
  // Only what the commits since touched.
  expect(j.starts - before).toBe(1);
  expect(await of({ head }, commit([later], GONE))).toEqual({ seems: false, merge, head });
});

it("asks git once for the same commits", async () => {
  const { head, merge } = merged();
  const main = commit([merge], GONE);
  await of({ head }, main);
  const before = j.starts;
  await of({ head }, main);
  expect(j.starts).toBe(before);
});
