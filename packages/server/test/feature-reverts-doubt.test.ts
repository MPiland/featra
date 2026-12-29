/**
 * BUG-124: a feature that main got by a rebase or by moving up to its branch, by hand. What it had can't be told, so
 * something has to say that main took it out. The real scanner, look, judge and record over real git.
 */
import { describe, expect, it } from "vitest";
import { applyCardEdit, PR_STAGE_COPY, serializeCard, withFeatureAccepted } from "@featra/work-format";
import type { Files } from "./fast-commit.ts";
import { BRANCH, NO_WORK, revertsRepo, WORK } from "./reverts-repo.ts";

const r = revertsRepo();
const HOWS = ["rebased", "fast-forwarded"];
const onMain = (files: Files, message = "work") => r.commit({ branch: "main", files, message });
const onBranch = (files: Files) => r.commit({ branch: BRANCH, files, message: "work" });

/** Main gets each commit of FEAT-1's branch, as `how` says; the last of them. */
function broughtToMain(how: string): string {
  if (how === "fast-forwarded") r.git("update-ref", "refs/heads/main", BRANCH);
  else {
    const commits = r.git("rev-list", "--reverse", `main..${BRANCH}`).split("\n");
    onMain({ "side.txt": "side\n" });
    for (const commit of commits) {
      const tree = r.git("merge-tree", "--write-tree", `--merge-base=${commit}^`, "main", commit).split("\n")[0]!;
      const made = r.git("commit-tree", tree, "-p", "main", "-m", r.git("log", "-1", "--format=%B", commit));
      r.git("update-ref", "refs/heads/main", made);
    }
  }
  return r.git("rev-parse", "main");
}

describe.each(HOWS)("a feature that was %s by hand", (how) => {
  it("is kept when it dropped a file that it tried", async () => {
    r.started({ "tried.txt": "x\n" });
    onBranch(WORK);
    onBranch({ "tried.txt": null });
    broughtToMain(how);
    onMain({ "own.txt": "later\n" });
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
