/**
 * BUG-124: what Create PR and Approve never let through after main reverted a feature: less than the whole feature, or
 * main without its own files. Real feature end, PRs, merge, poller, scanner and git over a bare remote; GitHub, the
 * chats and the clock are faked (feature-end-world.ts).
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { bringBackNotice, FEATURE_END_MESSAGES } from "@featra/work-format";
import { REVERTED_TRAILER } from "../src/feature-landing.ts";
import { backRef } from "../src/feature-reverted.ts";
import { card, cardPath } from "./card-repo.ts";
import { fastCommit, type Files } from "./fast-commit.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { ID, PR2, revertedWorld } from "./feature-reverted-world.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const onBranch = (files: Files, message = "work") => fastCommit(r.dir(), { branch: FEATURE_BRANCH, files, message });

/** Main gets the feature's commits and takes them out, and the branch gets that, with its card put back. */
function revertedByHand() {
  const start = w.tip("main");
  const active = w.repo.show(r.dir(), FEATURE_BRANCH, ID);
  // As Start and the stories made them: the card first, by itself.
  fastCommit(r.dir(), { branch: "main", files: { [cardPath(ID)]: active }, message: "Start" });
  fastCommit(r.dir(), { branch: "main", files: { "feature.txt": "feature\n", "more.txt": "one\ntwo\nthree\n" } });
  r.git("reset", "-q", "--hard", "main");
  r.git("revert", "--no-edit", `${start}..main`);
  r.git("branch", "-f", FEATURE_BRANCH, "main");
  onBranch({ [cardPath(ID)]: active, "late.txt": "late\n" });
}

describe("a feature main got by hand without a merge commit, and reverted before Featra saw it", () => {
  beforeEach(async () => {
    await w.repo.write(r.dir(), card("FEAT-1", "feature", null, "approved", { title: "Ship it" }));
    w.repo.commit(r.dir(), "approved");
  });

  it("isn't Done by Approve, which says to bring it back on main", async () => {
    await r.begin({ remote: false, checks: "local", accepted: false });
    revertedByHand();
    await w.settle();
    await w.poll();
    await expect(w.features.approve(r.dir(), ID)).rejects.toThrow(m.reverted("main", true, false));
    expect(w.onMain().status).toBe("approved");
  });

  it("isn't sent by Create PR, which says the same", async () => {
    await r.begin({ yaml: "openFeaturePrs: false\n" });
    revertedByHand();
    r.git("push", "-q", "origin", "main");
    await w.settle();
    await w.poll();
    expect(w.features.prState(r.dir(), ID)).toMatchObject({ create: false, reverted: "seems" });
    await expect(r.createPr()).rejects.toThrow(m.reverted("main", true, false));
    expect(await r.prs()).toHaveLength(0);
  });
});

describe("the commit that brings the feature back", () => {
  it("waits for each file git put no marks in, whatever else is committed", async () => {
    await writeFile(join(r.dir(), "old.txt"), "old\n");
    await writeFile(join(r.dir(), "older.txt"), "older\n");
    w.repo.commit(r.dir(), "old files");
    await r.begin();
    onBranch({ "old.txt": null, "older.txt": null });
    await w.settle();
    await w.poll();
    await r.reverted();
    r.commitOnGithub("old.txt", "old, edited\n");
    r.commitOnGithub("older.txt", "older, edited\n");
    await w.poll();
    const both = m.bringBackConflicts("main", "old.txt, older.txt");
    await expect(r.createPr()).rejects.toThrow(both);
    const told = w.notices.filter((n) => n.notice.outcome === "behind main").map((n) => n.notice.summary);
    expect(told.at(-1)).toBe(bringBackNotice("", backRef(ID), [{ files: "old.txt, older.txt", of: "main" }]));
    await r.inBranch((run) => void run("merge", "-q", backRef(ID)));
    onBranch({ "late.txt": "late\n" }, "Change bold.txt, old.txt.bak and src/older.txt");
    await w.settle();
    await expect(r.createPr()).rejects.toThrow(both);
    onBranch({ "old.txt": null });
    await w.settle();
    await expect(r.createPr()).rejects.toThrow(m.bringBackConflicts("main", "older.txt"));
    onBranch({}, "Keep older.txt");
    await w.settle();
    await r.createPr();
    expect(w.onFeature().pr).toBe(PR2);
    expect(r.git("ls-tree", "--name-only", FEATURE_BRANCH, "--", "old.txt", "older.txt")).toBe("older.txt");
  });

  it.each([
    { how: "by git revert, with work since", own: [], since: { "feature.txt": "again\n" } },
    { how: "in their own words", own: ["-n"], since: null },
  ])("isn't sent once the Dev Lead took it out $how", async ({ own, since }) => {
    await r.begin();
    await r.reverted();
    r.commitOnGithub("main.txt", "main's own\n");
    await w.poll();
    await w.gh.change((s) => void (s.createFails = "HTTP 500"));
    await expect(r.createPr()).rejects.toThrow(/Couldn't open/);
    await w.gh.change((s) => void delete s.createFails);
    const made = r.git("rev-list", "-1", `--grep=^${REVERTED_TRAILER}`, FEATURE_BRANCH);
    await r.inBranch((run) => {
      run("revert", ...(own.length ? own : ["--no-edit"]), "-m", "1", made);
      if (own.length) run("commit", "-q", "-m", "Give up");
    });
    const revert = w.tip(FEATURE_BRANCH);
    if (since) onBranch(since);
    await w.settle();
    await expect(r.createPr()).rejects.toThrow(m.bringBackUndone(FEATURE_BRANCH));
    expect(await r.prs()).toHaveLength(1);
    await r.inBranch((run) => void run("revert", "--no-edit", revert));
    await w.settle();
    await r.createPr();
    expect(await r.prs()).toHaveLength(2);
    expect(r.files(w.remote, FEATURE_BRANCH)).toEqual(["feature.txt", "main.txt", "more.txt"]);
  });
});

/**
 * The new PR is open with CI passing, and the Dev Lead reverted the commit that brought the feature back: against the
 * branch, which takes out main's files, or against `main`, which takes out the feature's.
 */
async function takenOut(from: "branch" | "main"): Promise<string> {
  await r.begin();
  await r.reverted();
  r.commitOnGithub("main.txt", "main's own\n");
  await w.poll();
  await r.createPr();
  const made = r.git("rev-list", "-1", `--grep=^${REVERTED_TRAILER}`, FEATURE_BRANCH);
  await r.inBranch((run) => void run("revert", "--no-edit", "-X", "ours", "-m", from === "branch" ? "1" : "2", made));
  await r.pass();
  await w.settle();
  await w.poll();
  return w.tip(FEATURE_BRANCH);
}

describe("a branch that took the feature out again once its new PR is open", () => {
  it("isn't merged, as that would delete main's files, until that is reverted", async () => {
    const revert = await takenOut("branch");
    expect(r.blocked()).toBe(m.bringBackUndone(FEATURE_BRANCH));
    await expect(r.merge()).rejects.toThrow(m.bringBackUndone(FEATURE_BRANCH));
    expect(r.files(w.remote, "main")).toEqual(["main.txt"]);
    await r.inBranch((run) => void run("revert", "--no-edit", "-X", "ours", revert));
    await w.settle();
    await w.poll();
    await r.pass();
    await w.poll();
    await r.merge();
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "main.txt", "more.txt"]);
  });

  it("is merged when it was main that deleted what the commit brought, not the branch", async () => {
    await r.begin();
    await r.reverted();
    r.commitOnGithub("main.txt", "main's own\n");
    await w.poll();
    await r.createPr();
    fastCommit(w.remote, { branch: "main", files: { "main.txt": null } });
    await r.mergeMainIn();
    await w.settle();
    await w.poll();
    await r.pass();
    await w.poll();
    expect(r.blocked()).toBeNull();
    await r.merge();
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "more.txt"]);
  });

  it("isn't Done when someone merges it on GitHub all the same", async () => {
    await takenOut("main");
    r.git("push", "-q", "origin", FEATURE_BRANCH);
    await w.mergedOnGithub(1);
    await w.poll();
    r.stillOpen();
    expect(r.blocked()).toBe(m.reverted("main", false, true));
  });
});

it("is sent and merged after GitHub's Rebase and merge, whose first commit has only the card", async () => {
  await w.repo.write(r.dir(), card("FEAT-1", "feature", null, "approved", { title: "Ship it" }));
  w.repo.commit(r.dir(), "approved");
  await r.begin({ startOnly: true });
  const before = w.remoteGit("rev-parse", "main");
  await r.rebasedOnGithub();
  r.onGithubMain(before, 'Revert "Ship it (#1)"\n\nReverts acme/app#1');
  await w.poll();
  expect(r.blocked()).toBe(m.reverted("main", false, true));
  await r.createPr();
  expect(w.onFeature().pr).toBe(PR2);
  await r.pass();
  await w.poll();
  expect(r.blocked()).toBeNull();
  expect(w.features.prState(r.dir(), ID)).not.toHaveProperty("reverted");
  await r.merge();
  expect(w.onMain().status).toBe("done");
  expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "more.txt"]);
});
