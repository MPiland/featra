/**
 * BUG-124: what is remembered of a revert, lost, wrong or out of date. Main's own history of the feature's card then
 * tells what it had; where that can't be worked out, only a commit on main brings it back. The real scanner, look,
 * judge and record over real git.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { backRef } from "../src/feature-reverted.ts";
import { landingFacts } from "../src/feature-seen.ts";
import type { Files } from "./fast-commit.ts";
import { BRANCH, cardAt, NO_WORK, revertsRepo, WORK } from "./reverts-repo.ts";

const r = revertsRepo();
const REVERTED = { ...NO_WORK, ...cardAt("approved") };
const backAt = () => r.git("for-each-ref", "refs/featra");

/** Main gets FEAT-1, whose last commit is `head`, as `how` says; the commit that brought it. */
function mergedAs(how: string, head: string): string {
  if (how === "fast-forwarded") r.git("update-ref", "refs/heads/main", head);
  if (how === "rebased") {
    r.commit({ branch: "main", files: { "own.txt": "own\n" } });
    r.commit({ branch: "main", files: cardAt("active"), message: "Start" });
  }
  if (how === "fast-forwarded") return head;
  const base = r.git("rev-parse", "main");
  const files = how === "rebased" ? WORK : { ...WORK, ...cardAt("active") };
  return r.commit({ branch: "main", parents: how === "merged" ? [base, head] : [base], files, message: how });
}
/** The revert gets into the branch, as when its Dev Lead merges main in; then `since` is committed there. */
function revertMergedIn(since: Files | null) {
  const parents = [BRANCH, "main"].map((ref) => r.git("rev-parse", ref));
  r.commit({ branch: BRANCH, parents, files: REVERTED, message: "Merge main" });
  if (since) r.commit({ branch: BRANCH, files: since });
}

describe("a revert that got into the branch before Featra saw it", () => {
  const since = [
    { what: "nothing", files: null },
    { what: "a new file", files: { "late.txt": "late\n" } },
    { what: "the card put back", files: cardAt("active") },
  ];
  it.each(["merged", "squash-merged"].flatMap((how) => since.map(({ what, files }) => ({ how, what, files }))))(
    "is found by main's history, and remembered: $how, with $what since",
    async ({ how, files }) => {
      const head = r.started();
      const merge = mergedAs(how, head);
      r.commit({ branch: "main", files: REVERTED });
      revertMergedIn(files);
      const found = { merge, head: how === "merged" ? head : merge, seems: false };
      expect(await r.of()).toEqual(found);
      expect(r.recorded()).toEqual({ ...found, branch: BRANCH });
    },
  );

  it.each(["rebased", "fast-forwarded"])(
    "is unsure of a feature that was %s, which only main brings back",
    async (how) => {
      mergedAs(how, r.started());
      r.commit({ branch: "main", files: REVERTED });
      revertMergedIn({ "late.txt": "late\n" });
      const found = await r.of();
      expect(found).toMatchObject({ seems: true, unsure: true });
      expect(r.recorded()).toBeNull();
      const facts = landingFacts(await r.look(), { pr: "reverted", ...found! }, true);
      expect(facts.revert).toEqual({ seems: true, create: false });
    },
  );
});

describe("what main's history doesn't say", () => {
  it.each(["merged", "squash-merged", "rebased", "fast-forwarded"])("of a feature that is %s and kept", async (how) => {
    r.started({ "tried.txt": "x\n" });
    const head = r.commit({ branch: BRANCH, files: { ...WORK, "tried.txt": null } });
    mergedAs(how, head);
    r.commit({ branch: "main", files: { "own.txt": "later\n" } });
    expect(await r.of()).toBeNull();
    expect(r.recorded()).toBeNull();
  });

  it("of one that never was on main", async () => {
    r.started();
    r.commit({ branch: "main", files: { "own.txt": "own\n" } });
    expect(await r.of()).toBeNull();
    expect(await r.reverts.sentBefore(await r.look(), null)).toBe(false);
  });

  it("of one that Create PR brought back, with its new PR on the card", async () => {
    const head = r.started();
    const merge = mergedAs("merged", head);
    const main = r.commit({ branch: "main", files: REVERTED });
    const message = `Back\n\nReverted-merge: ${merge}`;
    const files = { ...WORK, ...cardAt("active", "https://github.com/acme/app/pull/2") };
    r.commit({ branch: BRANCH, parents: [head, main], files, message });
    expect(await r.of()).toBeNull();
  });
});

/** FEAT-1 was merged and reverted, that is remembered, and a commit is kept for its Dev Lead. */
async function reverted() {
  const head = r.started();
  const merge = mergedAs("merged", head);
  r.commit({ branch: "main", files: REVERTED });
  expect(await r.of()).toEqual({ merge, head, seems: false });
  r.git("update-ref", `refs/${backRef("FEAT-1")}`, head);
  return { merge, head };
}

describe("what is remembered", () => {
  it.each(["merged", "squash-merged"])(
    "holds after a restart, with main's own file like one of the feature's: %s",
    async (how) => {
      const head = r.started({ "new.txt": "n\nq\nr\n" });
      r.commit({ branch: "main", files: { "own2.txt": "p\nq\nr\n" } });
      const parents = [r.git("rev-parse", "main"), ...(how === "merged" ? [head] : [])];
      const merge = r.commit({ branch: "main", parents, files: { "new.txt": "n\nq\nr\n", ...cardAt("active") } });
      const words = 'Revert "Ship it (#1)"\n\nReverts acme/app#1';
      r.commit({ branch: "main", files: { "new.txt": null, ...cardAt("approved") }, message: words });
      const found = { merge, head, seems: false };
      expect(await r.of({ merge, head })).toEqual(found);
      r.restart();
      expect(await r.of({ merge, head })).toEqual(found);
      expect(r.recorded()).toEqual({ ...found, branch: BRANCH });
    },
  );

  it("goes once main brings the work back, also when it changed a line since, with the commit kept", async () => {
    await reverted();
    r.commit({ branch: "main", files: { ...WORK, ...cardAt("active") } });
    r.commit({ branch: "main", files: { "feature.txt": "one\nchanged\nthree\n" } });
    expect(await r.of()).toBeNull();
    expect(r.recorded()).toBeNull();
    expect(backAt()).toBe("");
  });

  it("stays while main has only other text in the same file", async () => {
    const { merge, head } = await reverted();
    r.commit({ branch: "main", files: { "feature.txt": "something else\n" } });
    expect(await r.of()).toMatchObject({ merge, head });
    expect(backAt()).not.toBe("");
  });

  it("goes once the feature is cancelled, with the commit kept", async () => {
    await reverted();
    r.commit({ branch: BRANCH, files: cardAt("Cancelled") });
    await r.reverts.prune(await r.scan());
    expect(backAt()).toBe("");
    expect(r.recorded()).toBeNull();
  });

  it.each(["merge", "head", "back"])("is dropped and logged when git doesn't know its %s", async (which) => {
    const head = r.started();
    const known = r.git("rev-parse", "main");
    const record = { branch: BRANCH, merge: known, head, seems: false, back: head, [which]: "1".repeat(40) };
    await mkdir(dirname(r.file()), { recursive: true });
    await writeFile(r.file(), JSON.stringify({ "FEAT-1": record }));
    expect(await r.of()).toBeNull();
    expect(r.logs).toEqual([`What was reverted of FEAT-1 is forgotten: git doesn't know ${"1".repeat(40)}.`]);
    expect(r.recorded()).toBeNull();
  });

  it("stays when git only couldn't say whether it knows them", async () => {
    const { merge, head } = await reverted();
    const { git, commitOf } = r.mergeGit;
    r.mergeGit.commitOf = async (top, ref) => (ref === merge ? null : commitOf(top, ref));
    r.mergeGit.git = async (top, args, options) =>
      args.includes(`${merge}^{commit}`) ? { code: 128, stdout: "", stderr: "fatal: busy" } : git(top, args, options);
    expect(await r.of()).toEqual({ merge, head, seems: false });
    expect(r.logs).toEqual([]);
    expect(r.recorded()).toEqual({ branch: BRANCH, merge, head, seems: false });
  });
});
