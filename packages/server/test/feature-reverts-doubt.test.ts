/**
 * BUG-124: a feature that main got by a rebase or by moving up to its branch, by hand. What it had can't be told, so
 * something has to say that main took it out. The real scanner, look, judge and record over real git.
 */
import { describe, expect, it } from "vitest";
import { applyCardEdit, PR_STAGE_COPY, serializeCard, withFeatureAccepted } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import type { Files } from "./fast-commit.ts";
import { BRANCH, cardAt, NO_WORK, revertsRepo, WORK } from "./reverts-repo.ts";

const r = revertsRepo();
const HOWS = ["rebased", "fast-forwarded"];
const broughtToMain = (how: string) => r.broughtToMain(how);
const onMain = (files: Files, message = "work") => r.commit({ branch: "main", files, message });
const onBranch = (files: Files) => r.commit({ branch: BRANCH, files, message: "work" });

/** A commit of FEAT-1's card alone on its branch, as its Accept is. */
const accept = () => onBranch(cardAt("active", "https://github.com/acme/app/pull/1"));

/** Main's log with `added` above what it had before the feature. */
const log = (...added: string[]): Files => ({ "log.md": [...added, "old", ""].join("\n") });

/** What git writes in its revert of `commit`. */
const reverts = (commit: string) => `Revert "work"\n\nThis reverts commit ${commit}.`;

describe.each(HOWS)("a feature that was %s by hand", (how) => {
  /** The feature brought its files and a line of main's log. */
  function begun() {
    onMain(log());
    r.started({ ...WORK, ...log("feature") });
    broughtToMain(how);
  }

  it("is kept when it dropped a file that it tried", async () => {
    r.started({ "tried.txt": "x\n" });
    onBranch(WORK);
    onBranch({ "tried.txt": null });
    broughtToMain(how);
    onMain({ "own.txt": "later\n" });
    expect(await r.of()).toBeNull();
  });

  it("is kept when it rewrote a file after its card's last commit", async () => {
    r.started({ "feature.txt": "first\n" });
    accept();
    onBranch({ "feature.txt": null });
    onBranch({ "feature.txt": "second\n" });
    broughtToMain(how);
    onMain({ "own.txt": "own\n" });
    expect(await r.of()).toBeNull();
    onMain({ "feature.txt": "third\n" });
    expect(await r.of()).toBeNull();
  });

  it("is kept when main deleted one of its files later", async () => {
    r.started();
    broughtToMain(how);
    onMain({ "more.txt": null });
    expect(await r.of()).toBeNull();
  });

  it("is kept when a file of main's own changed and came back", async () => {
    onMain({ "own.txt": "own\n" });
    r.started();
    broughtToMain(how);
    onMain({ "own.txt": "other\n" });
    onMain({ "own.txt": "own\n" }, 'Revert "Other"');
    expect(await r.of()).toBeNull();
  });

  it("seems reverted when all of its files are gone, whatever else main got since", async () => {
    r.started();
    broughtToMain(how);
    onMain(NO_WORK, "Take it out");
    onMain({ "own.txt": "later\n" });
    expect(await r.of()).toMatchObject({ seems: true, unsure: true });
  });

  describe("and that changed a file main goes on changing", () => {
    const UNSURE = { seems: true, unsure: true };

    it("still seems reverted after later changes to that file, also after a restart", async () => {
      begun();
      onMain({ ...NO_WORK, ...log() }, "Take it out");
      expect(await r.of()).toMatchObject(UNSURE);
      onMain(log("later"));
      expect(await r.of()).toMatchObject(UNSURE);
      accept();
      onMain(log("last", "later"));
      onMain({ "own.txt": "own\n" });
      expect(await r.of()).toMatchObject(UNSURE);
      r.restart();
      expect(await r.of()).toMatchObject(UNSURE);
    });

    it("is kept once main has its work back, also when the file changed before and after", async () => {
      begun();
      onMain({ ...NO_WORK, ...log() }, "Take it out");
      onMain(log("later"));
      onMain({ "feature.txt": WORK["feature.txt"]! }, "Put it back");
      expect(await r.of()).toMatchObject(UNSURE);
      onMain({ "more.txt": WORK["more.txt"]!, ...log("later", "feature") }, "Put the rest back");
      expect(await r.of()).toBeNull();
      onMain({ "feature.txt": "changed\n", ...log("last", "later", "feature") });
      expect(await r.of()).toBeNull();
    });

    it("seems reverted when that file had changed before main took the feature out", async () => {
      onMain(log());
      r.started({ ...WORK, ...log("feature") });
      // Up to here the work is surely its own, also once the branch is moved up to main.
      accept();
      broughtToMain(how);
      onMain(log("own", "feature"));
      onMain({ ...NO_WORK, ...log("own") }, "Take it out");
      expect(await r.of()).toMatchObject(UNSURE);
      onMain(log("later", "own"));
      expect(await r.of()).toMatchObject(UNSURE);
      r.git("update-ref", `refs/heads/${BRANCH}`, "main");
      expect(await r.of()).toMatchObject(UNSURE);
    });

    it("reads each later commit once, however many there are", async () => {
      let calls = 0;
      r.mergeGit = createMergeGit("git", (...args) => {
        calls++;
        return runGit(...args);
      });
      r.restart();
      begun();
      // Neither the feature's line nor without its work, so the commits before it are looked at too.
      onMain({ "feature.txt": "changed\n", ...log("feature") });
      for (let n = 0; n < 25; n++) onMain(log(`later ${n}`, "own"));
      expect(await r.of()).toBeNull();
      expect(calls).toBeLessThan(80);
      calls = 0;
      onMain({ "own.txt": "own\n" });
      expect(await r.of()).toBeNull();
      expect(calls).toBeLessThan(25);
    });

    it("is kept when main only goes on changing its files", async () => {
      begun();
      onMain(log("later", "feature"));
      expect(await r.of()).toBeNull();
      // Its line of the log is gone, and one of its files; the other is there.
      onMain({ ...log(), "more.txt": null });
      onMain({ "feature.txt": "changed\n" });
      expect(await r.of()).toBeNull();
    });
  });

  describe("and then accepted on its branch", () => {
    it.each(["before", "after"])("still seems reverted when main got another file %s that", async (when) => {
      r.started();
      broughtToMain(how);
      if (when === "before") onMain({ "own.txt": "own\n" });
      onMain(NO_WORK, "Take it out");
      expect(await r.of()).toMatchObject({ seems: true, unsure: true });
      accept();
      if (when === "after") onMain({ "own.txt": "own\n" });
      expect(await r.of()).toMatchObject({ seems: true, unsure: true });
    });

    it("is kept when it dropped a file that it tried", async () => {
      r.started({ "tried.txt": "x\n" });
      onBranch(WORK);
      onBranch({ "tried.txt": null });
      broughtToMain(how);
      accept();
      onMain({ "own.txt": "later\n" });
      expect(await r.of()).toBeNull();
    });

    it("still seems reverted when the Dev Lead moved the branch up to main first", async () => {
      r.started();
      accept();
      broughtToMain(how);
      onMain({ "own.txt": "own\n" });
      onMain(NO_WORK, "Take it out");
      r.git("update-ref", `refs/heads/${BRANCH}`, "main");
      expect(await r.of()).toMatchObject({ seems: true, unsure: true });
      onBranch(cardAt("active", "https://github.com/acme/app/pull/2"));
      onMain({ "own.txt": "later\n" });
      expect(await r.of()).toMatchObject({ seems: true, unsure: true });
    });

    it("is kept when main has the work again", async () => {
      r.started();
      broughtToMain(how);
      onMain(NO_WORK, "Take it out");
      accept();
      onMain(WORK, "Put it back");
      expect(await r.of()).toBeNull();
    });
  });

  it.each(["git", "GitHub"])("seems reverted after a revert in %s's words, also once its file is new", async (who) => {
    r.started({ "feature.txt": "one\n" });
    const last = broughtToMain(how);
    const words = who === "git" ? `Take it out\n\nThis reverts commit ${last}.` : "Out\n\nReverts acme/app#1";
    onMain({ "feature.txt": null }, words);
    onMain({ "feature.txt": "something else\n" });
    expect(await r.of()).toMatchObject({ seems: true, unsure: true });
  });

  it("is kept when the revert was reverted, also after a change", async () => {
    r.started({ "feature.txt": "one\n" });
    broughtToMain(how);
    onMain({ "feature.txt": null }, "Out\n\nReverts acme/app#1");
    onMain({ "feature.txt": "one\n" }, "Back\n\nReverts acme/app#2");
    onMain({ "feature.txt": "changed\n" });
    expect(await r.of()).toBeNull();
  });

  /** What Featra says of it now, and once its Dev Lead has main in the branch too. */
  async function both() {
    const before = await r.of();
    if (how === "fast-forwarded") r.git("update-ref", `refs/heads/${BRANCH}`, "main");
    else {
      const made = r.git("commit-tree", "main^{tree}", "-p", BRANCH, "-p", "main", "-m", "Merge main");
      r.git("update-ref", `refs/heads/${BRANCH}`, made);
    }
    return [before, await r.of()];
  }

  describe("and that edited files main has", () => {
    const [OLD, NEW] = [
      { "feature.txt": "one\ntwo\nthree\n", "more.txt": "a\nb\nc\n" },
      { "feature.txt": "ONE\ntwo\nthree\n", "more.txt": "A\nb\nc\n" },
    ];
    const LATER = { "feature.txt": "ONE\ntwo\nTHREE\n", "more.txt": "A\nb\nC\n" };
    const OUT = { "feature.txt": "one\ntwo\nTHREE\n", "more.txt": "a\nb\nC\n" };

    /** Main gets the feature: its work, then the commit of its card with the PR; the commit of main that is the work. */
    function edited(more: () => void = () => {}): string {
      onMain(OLD);
      r.started(NEW);
      more();
      onBranch(cardAt("active", "https://github.com/acme/app/pull/1"));
      broughtToMain(how);
      return r.git("log", "-1", "--format=%H", "--grep=^Work$", "main");
    }

    it("seems reverted when git reverted its commit after main changed the same files", async () => {
      const work = edited();
      onMain(LATER);
      onMain(OUT, reverts(work));
      const unsure = { seems: true, unsure: true };
      expect(await both()).toMatchObject([unsure, unsure]);
    });

    it("is kept when that revert was reverted, also after a change", async () => {
      const work = edited();
      onMain(LATER);
      onMain(LATER, reverts(onMain(OUT, reverts(work))));
      onMain({ "feature.txt": "ONE\n2\nTHREE\n" });
      expect(await both()).toEqual([null, null]);
    });

    it("is kept when main reverted a later change of its own", async () => {
      edited();
      const own = onMain(LATER);
      onMain({ "own.txt": "own\n" });
      onMain(NEW, reverts(own));
      expect(await both()).toEqual([null, null]);
    });

    it("is kept when it reverted a commit of its own before it was merged", async () => {
      edited(() => {
        const tried = onBranch(LATER);
        onBranch({ "own.txt": "own\n" });
        r.commit({
          branch: BRANCH,
          files: { "feature.txt": "ONE\n2\nthree\n", "more.txt": "A\n2\nc\n" },
          message: reverts(tried),
        });
      });
      expect(await both()).toEqual([null, null]);
    });
  });

  it("is Done once the user sets its card so, as the reason says", async () => {
    r.started();
    broughtToMain(how);
    onMain(NO_WORK);
    expect(await r.of()).toMatchObject({ unsure: true });
    const { card, config, path, scan } = await r.look();
    const at = "2026-12-29T10:00:00Z";
    const cards = scan.resolution.cards.map((c) => c.card);
    const edit = { field: "status", from: "active", to: "done" } as const;
    const set = applyCardEdit(withFeatureAccepted(card, "user", at), edit, { config, cards }, "user", at);
    if (!set.ok) throw new Error(set.error);
    onBranch({ [path]: serializeCard(set.card) });
    const { resolution } = await r.scan();
    expect(resolution.cards.map((c) => [c.card.id, c.card.status])).toEqual([["FEAT-1", "done"]]);
    expect(PR_STAGE_COPY.featureReverted("main", true, false)).toContain("If it didn't, set the card to Done.");
  });
});
