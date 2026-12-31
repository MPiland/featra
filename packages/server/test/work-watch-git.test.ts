/**
 * A scan that reads git again after Featra's own commit (STORY-95, BUG-61): a commit onto a branch nobody has checked
 * out moves only a ref, which a watch can hear late (macOS). A plain rescan reuses what git said last time (ADR 0016);
 * the one after Featra's own commit (merge-git's `commitCardOn`) reads it again, and only that one. Real scanner,
 * watches and git on a real repository; only the file watcher, which never fires.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serializeCard } from "@featra/work-format";
import { createMergeGit } from "../src/merge-git.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner, type Scan, type Scanner } from "../src/work-scan.ts";
import { createWorkWatches } from "../src/work-watch.ts";
import { card, cardPath, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { silentWatch } from "./watch-spy.ts";

const BRANCH = "feature/1-ship";
let repo: CardRepo;
const real = createScanner(createRepoGit());
let gitReads = 0;
/** The real scanner, counting the scans that read git rather than reuse its last answer. */
const counted: Scanner = {
  ...real,
  scan: (dir, reuse, found) => {
    if (!reuse) gitReads++;
    return real.scan(dir, reuse, found);
  },
};

beforeAll(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  repo.commit(repo.main, "plan");
  repo.git(repo.main, "branch", BRANCH);
  // Git's folder of worktrees is there from the start: its first appearance is a change to git, which a scan reads.
  repo.worktree("other", "other");
});

afterAll(async () => {
  await real.close();
  await repo.dispose();
});

const headOf = (scan: Scan | null) => scan?.collected.git.branches.find((b) => b.name === BRANCH)?.head;
const tipOf = () => repo.git(repo.main, "rev-parse", BRANCH);

/**
 * A commit on the branch that Featra didn't make, without a worktree for it: a scan meanwhile would find that
 * worktree's new folder in git's, and read git for it (BUG-119).
 */
const commitUnheard = (message: string) => {
  const made = repo.git(repo.main, "commit-tree", `${BRANCH}^{tree}`, "-p", BRANCH, "-m", message).trim();
  repo.git(repo.main, "update-ref", `refs/heads/${BRANCH}`, made);
};

/** Featra's own commit of FEAT-1, titled `title`, onto the branch at `parent`. */
const ownCommit = (title: string, parent: string) =>
  createMergeGit().commitCardOn(
    repo.main,
    BRANCH,
    {
      path: cardPath("FEAT-1"),
      text: serializeCard(card("FEAT-1", "feature", null, "active", { title })),
      message: title,
    },
    { parent },
  );

describe("a scan of a watched project after a branch moved unheard", () => {
  it("reuses git's old answer after a commit Featra didn't make, and reads git again after its own", async () => {
    const watches = createWorkWatches(counted, () => {}, silentWatch);
    const { stop } = await watches.watch(repo.main, () => {});
    try {
      const before = tipOf();
      expect(headOf(await watches.scan(repo.main))).toBe(before);
      commitUnheard("work");
      const after = tipOf();
      expect(after).not.toBe(before);
      expect(headOf(await watches.scan(repo.main))).toBe(before);
      expect(await ownCommit("Ship it", after)).toBe("made");
      const own = tipOf();
      expect(headOf(await watches.scan(repo.main))).toBe(own);
      expect(headOf(await watches.scan(repo.main))).toBe(own);
    } finally {
      stop();
      watches.close();
    }
  });

  it("reads git once after Featra's own commit, and not on the reads before or after it", async () => {
    const watches = createWorkWatches(counted, () => {}, silentWatch);
    const { stop } = await watches.watch(repo.main, () => {});
    try {
      const reads = gitReads;
      await watches.scan(repo.main);
      await watches.scan(repo.main);
      expect(gitReads).toBe(reads);
      expect(await ownCommit("Ship it now", tipOf())).toBe("made");
      await watches.scan(repo.main);
      await watches.scan(repo.main);
      expect(gitReads).toBe(reads + 1);
    } finally {
      stop();
      watches.close();
    }
  });

  it("reads git once more when asked to, also after a move nobody reported, and never for a folder not watched", async () => {
    const watches = createWorkWatches(counted, () => {}, silentWatch);
    await watches.fresh(repo.main);
    const { stop } = await watches.watch(repo.main, () => {});
    try {
      const reads = gitReads;
      commitUnheard("more work");
      await watches.fresh(repo.main);
      expect(headOf(await watches.scan(repo.main))).toBe(tipOf());
      expect(gitReads).toBe(reads + 1);
    } finally {
      stop();
      watches.close();
    }
  });
});
