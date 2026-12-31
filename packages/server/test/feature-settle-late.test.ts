/**
 * BUG-122: what happens while Featra settles a feature whose PR merged on GitHub, and what is said when it can't yet. A
 * commit that lands meanwhile is never left out of a feature marked Done; each reason it waits is said once. Real
 * feature end, PRs, merge, approvals, poller, scanner and git over a bare remote; GitHub, the chats and the clock are
 * faked (feature-end-world.ts).
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { FEATURE_END_MESSAGES } from "@featra/work-format";
import { forAgent, FolderMissing, folderMissing } from "../src/folder-missing.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { mergeOn } from "./bare-remote.ts";
import { card } from "./card-repo.ts";
import { checkRun } from "./fake-gh.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";

const w = featureWorld();
const ID = "FEAT-1";
const m = FEATURE_END_MESSAGES;
const dir = () => w.repo.main;
const git = (...args: string[]) => w.repo.git(dir(), ...args).trim();
const told = (outcome = "merged") => w.notices.filter((n) => n.notice.outcome === outcome).map((n) => n.notice.summary);
const logged = () => w.logs.filter((line) => line.startsWith(`${ID} merged on GitHub: `));
const commitLate = () => w.commitOn(FEATURE_BRANCH, "late.txt", "late\n");
beforeEach(() => {
  w.onGit = null;
});

/** FEAT-1 finished, its PR open into main with CI passing. */
async function begin(accepted: boolean) {
  await w.start({ gh: { prs: [], next: 1 }, checks: "ci" });
  if (accepted) await w.acceptOnBranch();
  await w.settle();
  await w.gh.change((s) => s.prs.forEach((pr) => void (pr.checks = [checkRun("SUCCESS")])));
  await w.poll();
}
/** The late commit lands as Featra makes the commit with the Done card for main: after it looked at the branch. */
function lateAsItSettles() {
  w.onGit = async (args) => {
    if (args[0] !== "commit-tree") return;
    w.onGit = null;
    await commitLate();
  };
}
/** The late commit lands once the Done card's commit is made, as git runs the first command `at` picks. */
function lateAsItPublishes(at: (args: readonly string[]) => boolean) {
  let made = false;
  w.onGit = async (args) => {
    made ||= args[0] === "commit-tree";
    if (!made || !at(args)) return;
    w.onGit = null;
    await commitLate();
  };
}
/** main here has a commit that conflicts with GitHub's. */
async function mainApart() {
  await writeFile(join(dir(), "feature.txt"), "another feature\n");
  w.repo.commit(dir(), "main: feature.txt");
}
/** GitHub's main changed `other.txt`, which is in the way here, not saved in git. */
async function fileInTheWay() {
  git("branch", "other", "main");
  await w.commitOn("other", "other.txt", "other work\n");
  git("push", "-q", "origin", "other");
  mergeOn(w.repo.git, w.remote, "main", "other");
  await writeFile(join(dir(), "other.txt"), "unsaved\n");
}

/** A new story under FEAT-1. */
const newStory = (status = "Ready") => w.repo.write(dir(), card("STORY-3", "story", ID, status));

/** The next read has FEAT-1 waiting for main to get its late commit. */
async function expectWaits() {
  await w.poll();
  expect(w.onMain().status).toBe("active");
  expect(w.features.mergeState(dir(), ID)).toEqual({ mergeable: false, blocked: m.prMergedBehind });
  expect(told()).toEqual([]);
}

describe("a commit that lands on the branch while its feature is settled", () => {
  it("keeps it from being Done: before Featra's turn to write", async () => {
    await begin(true);
    await w.mergedOnGithub();
    w.beforeLane = commitLate;
    await expectWaits();
    expect(w.beforeLane).toBeNull();
  });

  it("keeps it from being Done: just before Featra moves main", async () => {
    await begin(true);
    await w.mergedOnGithub();
    lateAsItSettles();
    await expectWaits();
    expect(w.onGit).toBeNull();
  });

  it("keeps it from being Done: as Featra looks at main's checkout, right before it moves it", async () => {
    await begin(true);
    await w.mergedOnGithub();
    lateAsItPublishes((args) => args.at(-1) === "HEAD^{commit}");
    await expectWaits();
    expect(w.onGit).toBeNull();
  });

  it("keeps it from being Done: as Featra looks for a checkout of main, which has none", async () => {
    await begin(true);
    git("switch", "-q", "-c", "elsewhere");
    await w.mergedOnGithub();
    lateAsItPublishes((args) => args[0] === "worktree");
    await expectWaits();
    expect(w.onGit).toBeNull();
  });

  it("is said to the user whose Approve merged it", async () => {
    await begin(false);
    lateAsItSettles();
    await expect(w.features.approve(dir(), ID)).resolves.toEqual({ remains: [m.prMergedBehind] });
    expect(w.onGit).toBeNull();
    await expectWaits();
  });

  it("is Done once main has the late work too", async () => {
    await begin(true);
    await w.mergedOnGithub();
    lateAsItSettles();
    await expectWaits();
    git("pull", "-q", "--ff-only", "origin", "main");
    git("merge", "-q", "--no-ff", "-m", "By hand", FEATURE_BRANCH);
    await w.poll();
    expect(w.onMain().status).toBe("done");
    expect(git("show", "main:late.txt")).toBe("late");
  });
});

describe("a merged feature that can't be marked Done yet", () => {
  it("says a different reason again, each once, to the Dev Lead and in the log", async () => {
    await begin(true);
    await w.mergedOnGithub();
    await mainApart();
    await w.poll();
    await w.poll();
    expect(told()).toEqual([SETTLE_NOTES.apart("main")]);
    git("reset", "-q", "--hard", "HEAD~1");
    await fileInTheWay();
    await w.poll();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    const reasons = [SETTLE_NOTES.apart("main"), m.settleBusy("main")];
    expect(told()).toEqual(reasons);
    expect(logged()).toEqual(reasons.map((why) => `${ID} merged on GitHub: ${why}`));
  });

  it("tells the user who clicks Merge what is in the way, and to merge again", async () => {
    await begin(true);
    w.onGit = async (args) => {
      if (args[0] !== "commit-tree") return;
      w.onGit = null;
      await writeFile(join(dir(), "feature.txt"), "unsaved\n");
    };
    await expect(w.features.merge(dir(), ID)).resolves.toEqual({ remains: [m.baseBusy("main")] });
    expect((await w.gh.load()).prs[0]?.state).toBe("MERGED");
    expect(w.onMain().status).toBe("active");
  });

  it("doesn't say it again after the Dev Lead was told to merge main in", async () => {
    await begin(true);
    await w.mergedOnGithub();
    await mainApart();
    await w.poll();
    const tip = w.tip(FEATURE_BRANCH);
    await commitLate();
    await expect(w.features.merge(dir(), ID)).rejects.toThrow(m.prMergedBehind);
    await w.settle();
    expect(told("behind main")).toHaveLength(1);
    git("update-ref", `refs/heads/${FEATURE_BRANCH}`, tip);
    await w.poll();
    expect(told()).toEqual([SETTLE_NOTES.apart("main")]);
  });

  it("names the missing folder that has main", async () => {
    await begin(true);
    git("switch", "-q", "-c", "elsewhere");
    const tree = join(w.repo.root, "main-tree");
    git("worktree", "add", "-q", tree, "main");
    await rm(tree, { recursive: true });
    await w.mergedOnGithub();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(told()).toEqual([new FolderMissing(tree, w.repo.main).forAgent]);
    expect(logged()).toEqual([`${ID} merged on GitHub: ${folderMissing(tree, w.repo.main)}`]);
  });

  it("says that the project can't be read, and tells the Dev Lead to leave it as it is", async () => {
    await begin(true);
    await w.mergedOnGithub();
    let half: Awaited<ReturnType<typeof halfRegister>> | undefined;
    w.beforeLane = async () => void (half = await halfRegister(w.repo));
    await w.poll();
    expect(logged()).toEqual([expect.stringMatching(HALF_THERE)]);
    const said = logged()[0]!.replace(`${ID} merged on GitHub: `, "");
    expect(said.startsWith(`${m.settleLater("main")} Can't read the project's cards. `)).toBe(true);
    expect(told()).toEqual([forAgent(said)]);
    expect(told()[0]).toMatch(/Don't delete or repair it\. Tell the user\.$/);
    await half!.finish();
    await w.poll();
    expect(w.onMain().status).toBe("done");
  });
});

describe("a merged feature with a story under it that isn't finished", () => {
  it("isn't Done until the story is: one added before the merge is seen", async () => {
    await begin(true);
    await newStory();
    await w.mergedOnGithub();
    await w.poll();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(told()).toEqual([m.unfinished(ID, 1)]);
    expect(logged()).toEqual([`${ID} merged on GitHub: ${m.unfinished(ID, 1)}`]);
    await newStory("Cancelled");
    await w.poll();
    expect(w.onMain().status).toBe("done");
  });

  it("isn't Done until the story is: one added just before Featra's turn to write", async () => {
    await begin(true);
    await w.mergedOnGithub();
    w.beforeLane = newStory;
    await w.poll();
    expect(w.beforeLane).toBeNull();
    expect(w.onMain().status).toBe("active");
    expect(told()).toEqual([m.unfinished(ID, 1)]);
  });
});
