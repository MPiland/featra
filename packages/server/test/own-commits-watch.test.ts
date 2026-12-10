/**
 * How the Work list's watches hear Featra's own moves (BUG-61, ADR 0066): a move made while a watch's first scan runs
 * is read by the next one; a move whose repository git can't name, or that a watch fails to hear, still returns git's
 * own result and makes every watch read git again; a watch of another repository doesn't; and closed watches hear
 * nothing. Real scanner, watches and git on real repositories, and merge-git's own commit; only the file watcher,
 * which never fires, and, where a test says, the git that names the repository.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serializeCard } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { onOwnCommit, ownCommit } from "../src/own-commits.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner, type Scan, type Scanner } from "../src/work-scan.ts";
import { createWorkWatches, type WorkWatches } from "../src/work-watch.ts";
import { card, cardPath, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { until } from "./until.ts";
import { silentWatch } from "./watch-spy.ts";

const BRANCH = "feature/1-ship";
let real: Scanner;
let repos: CardRepo[];
let watches: WorkWatches;
let logs: string[];
/** The scans that read git rather than reuse its last answer, by folder. */
let gitReads: Map<string, number>;
/** While set, each scan waits for it once it has read everything, as a slow scan would. */
let hold: Promise<void> | null;
let held: boolean;
/** Lets the held scans go on. */
let release: () => void;

/** The real scanner, counting the scans that read git and holding each while `hold` is set. */
const counted = (inner: Scanner): Scanner => ({
  ...inner,
  scan: async (dir, reuse, found) => {
    if (!reuse) gitReads.set(dir, (gitReads.get(dir) ?? 0) + 1);
    const scan = await inner.scan(dir, reuse, found);
    if (hold) {
      held = true;
      await hold;
    }
    return scan;
  },
});

/** A repository with FEAT-1 committed on main and its branch made, not checked out. */
async function project(): Promise<CardRepo> {
  const repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  repo.commit(repo.main, "plan");
  repo.git(repo.main, "branch", BRANCH);
  repos.push(repo);
  return repo;
}

beforeEach(() => {
  real = createScanner(createRepoGit());
  repos = [];
  logs = [];
  gitReads = new Map();
  hold = null;
  held = false;
  watches = createWorkWatches(counted(real), (m) => logs.push(m), silentWatch);
});

afterEach(async () => {
  hold = null;
  watches.close();
  await real.close();
  for (const repo of repos) await repo.dispose();
});

const headOf = (scan: Scan | null) => scan?.collected.git.branches.find((b) => b.name === BRANCH)?.head;
const tipOf = (repo: CardRepo) => repo.git(repo.main, "rev-parse", BRANCH);

/** The platform's git, except that it can't name the repository's shared git folder. */
const unnamed: typeof runGit = (command, dir, args, options) =>
  args.includes("--git-common-dir")
    ? Promise.resolve({ code: 128, stdout: "", stderr: "fatal: not a git repository" })
    : runGit(command, dir, args, options);

/** Featra's own commit of FEAT-1, titled `title`, onto the branch, through `git`. */
const commitOn = (repo: CardRepo, title: string, git = createMergeGit()) =>
  git.commitCardOn(
    repo.main,
    BRANCH,
    {
      path: cardPath("FEAT-1"),
      text: serializeCard(card("FEAT-1", "feature", null, "active", { title })),
      message: title,
    },
    { parent: tipOf(repo) },
  );

describe("Featra's own moves, heard by the watches", () => {
  it("are read by the next scan when made while the watch's first scan runs", async () => {
    const repo = await project();
    hold = new Promise((r) => {
      release = r;
    });
    const first = watches.watch(repo.main, () => {});
    await until(() => held);

    expect(await commitOn(repo, "Ship it")).toBe("made");
    hold = null;
    release();
    await first;

    expect(headOf(await watches.scan(repo.main))).toBe(tipOf(repo));
  });

  it("still return git's result, and every watch reads git again, when git can't say which repository moved", async () => {
    const repo = await project();
    await watches.watch(repo.main, () => {});

    expect(await commitOn(repo, "Ship it", createMergeGit("git", unnamed))).toBe("made");

    expect(headOf(await watches.scan(repo.main))).toBe(tipOf(repo));
    expect(logs.join("\n")).toContain("fatal: not a git repository");
  });

  it("still return git's result, and the others hear it, when one listener fails", async () => {
    const repo = await project();
    await watches.watch(repo.main, () => {});
    const stopFailing = onOwnCommit(() => {
      throw new Error("listener broke");
    });
    try {
      expect(await commitOn(repo, "Ship it")).toBe("made");
    } finally {
      stopFailing();
    }

    expect(headOf(await watches.scan(repo.main))).toBe(tipOf(repo));
    expect(logs.join("\n")).toContain("listener broke");
  });

  it("make a watch of another repository read nothing again", async () => {
    const repo = await project();
    const other = await project();
    await watches.watch(repo.main, () => {});
    await watches.watch(other.main, () => {});
    const reads = gitReads.get(other.main);

    expect(await commitOn(repo, "Ship it")).toBe("made");
    await watches.scan(other.main);

    expect(gitReads.get(other.main)).toBe(reads);
  });

  it("aren't heard by watches that were closed", async () => {
    watches.close();
    ownCommit(null, "moved after close");

    expect(logs).toEqual([]);
  });
});
