/**
 * A story abandoned and started again (BUG-117): its new branch has the name of the one Featra deleted, and nothing git
 * here knew of that one on GitHub counts for it. The real abandon, PRs, scanner and card lane on real git and a bare
 * remote; `gh`, the chats and the clock are stood in for.
 */
import { describe, expect, it } from "vitest";
import { abandonWorld, FEATURE_BRANCH, STORY_BRANCH } from "./story-abandon-world.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;
const knows = () =>
  w.repo
    .git(w.repo.main, "config", "--list")
    .split("\n")
    .filter((l) => l.toLowerCase().startsWith(`branch.${STORY_BRANCH}.`));
const copies = () =>
  w.repo.git(w.repo.main, "for-each-ref", "--format=%(refname)", `refs/remotes/origin/${STORY_BRANCH}`);

/** STORY-1, whose PR is open, is abandoned, `before` which something happens on GitHub. */
async function abandoned(before: () => void) {
  await a.start();
  await m.verified();
  expect(knows().length).toBeGreaterThan(0);
  before();
  const { token } = await a.check();
  await a.abandon(true, token);
  expect(m.hasBranch(STORY_BRANCH)).toBe(false);
}

describe("a story abandoned and started again", () => {
  it.each([
    ["Featra deleted on GitHub", () => {}],
    [
      "someone had deleted on GitHub",
      () => void w.repo.git(w.remote, "update-ref", "-d", `refs/heads/${STORY_BRANCH}`),
    ],
  ])("gets its PR on its own, with the name of a branch %s", async (_, before) => {
    await abandoned(before);
    expect(knows()).toEqual([]);
    expect(copies()).toBe("");
    w.tree = w.repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
    await w.move("In Review");
    expect(w.prs.prState(w.repo.main, "STORY-1")?.note ?? null).toBeNull();
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    const { prs } = await w.gh.load();
    expect(prs.map((p) => p.state)).toEqual(["CLOSED", "OPEN"]);
    expect((await w.read()).pr).toBe(prs[1]?.url);
  });

  it("keeps git's copy of a branch on GitHub that has commits not here", async () => {
    await abandoned(() => {
      const tip = m.tip(STORY_BRANCH);
      const theirs = w.repo.git(w.tree, "commit-tree", `${tip}^{tree}`, "-p", tip, "-m", "Theirs").trim();
      w.repo.git(w.tree, "push", "-q", "origin", `${theirs}:refs/heads/${STORY_BRANCH}`);
    });
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    expect(copies()).toBe(`refs/remotes/origin/${STORY_BRANCH}`);
  });
});
