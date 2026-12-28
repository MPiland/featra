/**
 * BUG-113: main has a feature's work, but not in the way Featra left it: GitHub didn't answer once it was asked to
 * merge, a commit of the feature's own card came after, or someone brought the work into main by hand. The feature is
 * then Done, and never while main lacks any of its work. Real feature end, PRs, merge, approvals, poller, Inbox item,
 * scanner and git over a bare remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, FEATURE_END_MESSAGES, serializeCard } from "@featra/work-format";
import { UNREAD_RETRY_MS } from "../src/pr-poller.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { mergeOn } from "./bare-remote.ts";
import { card, cardPath } from "./card-repo.ts";
import { checkRun, type FakeGhState } from "./fake-gh.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { passUat } from "./feature-uat-passed.ts";

const w = featureWorld();
const ID = "FEAT-1";
const RELEASE = "release/1";
const GH_DOWN = "error connecting to api.github.com";
const m = FEATURE_END_MESSAGES;
const dir = () => w.repo.main;
const git = (...args: string[]) => w.repo.git(dir(), ...args).trim();
const approve = () => w.features.approve(dir(), ID);
const pass = () => w.gh.change((s) => s.prs.forEach((pr) => void (pr.checks = [checkRun("SUCCESS")])));
const acceptedOnBranch = () => evidenceState(w.onFeature()).accepted;

/** FEAT-1 is finished, its PR open into main with CI passing; GitHub also has `RELEASE`. */
async function begin(accepted = false) {
  await w.start({ gh: { prs: [], next: 1 }, checks: "ci" });
  w.remoteGit("branch", RELEASE, "main");
  if (accepted) await w.acceptOnBranch();
  await w.settle();
  await pass();
  await w.poll();
}
/** GitHub takes the next merge, then answers nothing more, and git can't reach it either; `more` is what else goes on. */
async function silentOnceAsked(more: Partial<FakeGhState> = {}) {
  const atMerge = { ...more.atMerge, viewFails: GH_DOWN };
  await w.gh.change((s) => void Object.assign(s, more, { atMerge }));
  w.beforeLane = async () => void git("remote", "set-url", "origin", w.remote.replace("app.git", "gone.git"));
}
async function answersAgain() {
  await w.gh.change((s) => {
    delete s.viewFails;
    delete s.atMerge;
    delete s.mergeLost;
  });
  git("remote", "set-url", "origin", w.remote);
}
/** Someone points the PR at `RELEASE` and merges it there. */
async function mergedElsewhere() {
  const headSha = w.remoteGit("rev-parse", FEATURE_BRANCH);
  mergeOn(w.repo.git, w.remote, RELEASE, FEATURE_BRANCH);
  await w.gh.change((s) => void Object.assign(s.prs[0]!, { base: RELEASE, state: "MERGED", headSha }));
  await w.poll();
}
/** GitHub's main gets one commit with the tree of `tree`, on what it has; that commit. */
function onGithubMain(tree: string, message: string) {
  const base = w.remoteGit("rev-parse", "main");
  const commit = w.remoteGit("commit-tree", `${tree}^{tree}`, "-p", base, "-m", message);
  w.remoteGit("update-ref", "refs/heads/main", commit, base);
  return commit;
}
/** The PR squash-merged on GitHub, at the branch's tip there. */
async function squashedOnGithub() {
  const headSha = w.remoteGit("rev-parse", FEATURE_BRANCH);
  const mergeSha = onGithubMain(mergeOn(w.repo.git, w.remote, "scratch", FEATURE_BRANCH), "Squashed (#1)");
  await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha, mergeSha }));
}
/** A commit of main here that GitHub's main lacks. */
async function commitHere(file: string, text: string) {
  await writeFile(join(dir(), file), text);
  w.repo.commit(dir(), `main: ${file}`);
  return w.tip("main");
}
/** The user merges the feature's branch into main on this computer. */
const mergedHere = () => git("merge", "-q", "--no-ff", "-m", "By hand", FEATURE_BRANCH);
/** The files main has here. */
const mainFiles = () => git("ls-tree", "-r", "--name-only", "main").split("\n");
/** What the Dev Lead was told of merges. */
const told = () => w.notices.filter((n) => n.notice.outcome === "merged").map((n) => n.notice.summary);
function done() {
  expect(w.onMain().status).toBe("done");
  expect(evidenceState(w.onMain()).accepted).toBe(true);
  expect(git("merge-base", "main", FEATURE_BRANCH)).toBe(w.tip(FEATURE_BRANCH));
}

describe("Approve, when GitHub took the merge but then answers nothing", () => {
  it("commits nothing to the branch, and is Done with the Accept once GitHub answers", async () => {
    await begin();
    const tip = w.tip(FEATURE_BRANCH);
    await silentOnceAsked();
    await expect(approve()).rejects.toThrow(m.prUnreadClick);
    expect((await w.gh.load()).prs[0]?.state).toBe("MERGED");
    expect(w.tip(FEATURE_BRANCH)).toBe(tip);
    expect(w.onMain().status).toBe("active");
    await answersAgain();
    await w.poll();
    done();
  });

  it("does the same when GitHub only queued it", async () => {
    await begin();
    const tip = w.tip(FEATURE_BRANCH);
    await silentOnceAsked({ atMerge: { queued: true } });
    await expect(approve()).rejects.toThrow(m.prUnreadClick);
    expect(w.tip(FEATURE_BRANCH)).toBe(tip);
    await answersAgain();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    await w.mergedOnGithub();
    await w.poll();
    done();
  });

  it("is Done too when gh itself failed, so the Accept was committed after the merge", async () => {
    await begin();
    await silentOnceAsked({ mergeLost: "unexpected EOF" });
    await expect(approve()).rejects.toThrow(/unexpected EOF/);
    expect(acceptedOnBranch()).toBe(true);
    await answersAgain();
    await w.poll();
    done();
  });
});

describe("a commit made after the PR was merged into main", () => {
  it("doesn't keep it from being Done when it changes only the feature's own card", async () => {
    await begin();
    await w.mergedOnGithub();
    await w.acceptOnBranch();
    expect(w.onMain().status).toBe("active");
    await w.poll();
    done();
  });

  it("does while it changes anything else, also with the card's after it", async () => {
    await begin();
    await w.mergedOnGithub();
    await w.commitOn(FEATURE_BRANCH, "late.txt", "not on GitHub\n");
    await w.acceptOnBranch();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(w.features.mergeState(dir(), ID)).toEqual({ mergeable: false, blocked: m.prMergedBehind });
  });

  it("does when it changes another card, such as a story's", async () => {
    await begin();
    await w.mergedOnGithub();
    const story = card("STORY-1", "story", "FEAT-1", "Done", { title: "Renamed after the merge" });
    await w.commitOn(FEATURE_BRANCH, cardPath("STORY-1"), serializeCard(story));
    await w.acceptOnBranch();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(w.features.mergeState(dir(), ID)).toEqual({ mergeable: false, blocked: m.prMergedBehind });
  });
});

describe("an Accept committed after GitHub's main took the work in another shape", () => {
  const shapes = {
    "squash-merged": { act: squashedOnGithub, reverted: false },
    "squash-merged, then reverted": {
      act: async () => {
        const before = w.remoteGit("rev-parse", "main");
        await squashedOnGithub();
        onGithubMain(before, "Revert (#1)");
      },
      reverted: true,
    },
    "merged, then reverted": {
      act: async () => {
        const before = w.remoteGit("rev-parse", "main");
        await w.mergedOnGithub();
        onGithubMain(before, "Revert (#1)");
      },
      reverted: true,
    },
  };
  const cases = Object.entries(shapes).flatMap(([shape, how]) => [
    { shape, ...how, apart: false },
    { shape, ...how, apart: true },
  ]);

  it.each(cases)("changes no other file: $shape, main ahead here $apart", async ({ act, reverted, apart }) => {
    await begin();
    w.remoteGit("branch", "scratch", "main");
    await act();
    const there = w.remoteGit("rev-parse", "main");
    if (apart) await commitHere("here.txt", "only here\n");
    await w.acceptOnBranch();
    const before = w.tip("main");
    await w.poll();
    expect(w.onMain().status).toBe(reverted ? "active" : "done");
    expect(evidenceState(reverted ? w.onFeature() : w.onMain()).accepted).toBe(true);
    // One that main reverted is left as it is, saying so (BUG-124); else main has both, here and there.
    expect(w.features.mergeState(dir(), ID)?.blocked ?? null).toBe(reverted ? m.reverted("main", false, true) : null);
    expect(git("merge-base", reverted ? before : there, "main")).toBe(reverted ? w.tip("main") : there);
    expect(reverted || git("merge-base", "main", FEATURE_BRANCH) === w.tip(FEATURE_BRANCH)).toBe(true);
    expect(mainFiles().includes("feature.txt")).toBe(!reverted);
    expect(mainFiles().includes("here.txt")).toBe(apart);
    const settled = w.tip("main");
    await w.poll();
    expect(w.tip("main")).toBe(settled);
  });
});

describe("main can't take the Done card", () => {
  it("tells the Dev Lead once that main here and on GitHub conflict, and is Done once they don't", async () => {
    await begin(true);
    await w.mergedOnGithub();
    await commitHere("feature.txt", "another feature\n");
    await w.poll();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(told()).toEqual([SETTLE_NOTES.apart("main")]);
    git("fetch", "-q", "origin");
    git("merge", "-q", "-X", "ours", "--no-edit", "origin/main");
    await w.poll();
    done();
  });

  it("gives that reason to Approve's click too", async () => {
    await begin();
    await commitHere("feature.txt", "another feature\n");
    await w.mergedOnGithub();
    await w.poll();
    await expect(approve()).resolves.toEqual({ remains: [SETTLE_NOTES.apart("main")] });
    expect(told()).toEqual([]);
  });

  it("tells the Dev Lead once that a local file is in the way, also one only GitHub's main changed", async () => {
    await begin(true);
    await w.mergedOnGithub();
    git("branch", "other", "main");
    await w.commitOn("other", "other.txt", "other work\n");
    git("push", "-q", "origin", "other");
    mergeOn(w.repo.git, w.remote, "main", "other");
    await writeFile(join(dir(), "other.txt"), "unsaved\n");
    await w.poll();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(told()).toEqual([m.settleBusy("main")]);
  });
});

describe("work brought into main by hand", () => {
  it("is Done once main has the rest of a PR merged at an earlier commit", async () => {
    await begin(true);
    await w.mergedOnGithub();
    await w.commitOn(FEATURE_BRANCH, "late.txt", "later\n");
    await w.poll();
    expect(w.onMain().status).toBe("active");
    git("pull", "-q", "--ff-only", "origin", "main");
    mergedHere();
    await w.poll();
    done();
  });

  it("is Done when its second PR, into main, was closed", async () => {
    await begin(true);
    await mergedElsewhere();
    await w.features.createPr(dir(), ID);
    await w.settle();
    await w.gh.change((s) => void (s.prs[1]!.state = "CLOSED"));
    await w.poll();
    expect(w.onMain().status).toBe("active");
    mergedHere();
    await w.poll();
    done();
  });

  it("is Done when the other branch reached main on GitHub while main here has a commit of its own", async () => {
    await begin();
    await mergedElsewhere();
    await expect(approve()).rejects.toThrow(m.prElsewhere(RELEASE, "main"));
    expect(acceptedOnBranch()).toBe(true);
    const own = await commitHere("here.txt", "only here\n");
    const there = mergeOn(w.repo.git, w.remote, "main", RELEASE);
    await w.poll();
    done();
    for (const commit of [own, there]) expect(git("merge-base", commit, "main")).toBe(commit);
    expect(w.notices.at(-1)?.notice.summary).toMatch(/GitHub doesn't have yet/);
  });
});

it("says in the Inbox soon that the merge after UAT went into another branch, not a whole interval later", async () => {
  await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "uat: true\nprRefreshMinutes: 60\n" });
  w.remoteGit("branch", RELEASE, "main");
  await passUat(w);
  await w.settle();
  await w.gh.change((s) => void (s.atMerge = { base: RELEASE }));
  await pass();
  w.clock.advance(60 * 60_000);
  await w.settle();
  expect(await w.callsOf("pr merge")).toHaveLength(1);
  w.clock.advance(UNREAD_RETRY_MS);
  await w.settle();
  expect(w.outside.watch(() => {}).items).toMatchObject([{ story: ID }]);
});
