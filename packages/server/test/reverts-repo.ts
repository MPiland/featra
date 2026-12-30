/**
 * What a real repository says of FEAT-1 once its base reverted it (BUG-124): its cards and commits, the real scanner,
 * look, judge and record, and a remote where a test has one. Nothing of the feature end runs.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { serializeCard } from "@featra/work-format";
import { lookAtLanded, type FeatureLook } from "../src/feature-look.ts";
import { createFeatureReverts, type FeatureReverts, type MergedInto } from "../src/feature-reverted.ts";
import { createMergeGit, type MergeGit } from "../src/merge-git.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner, type Scan, type Scanner } from "../src/work-scan.ts";
import { bareRemote } from "./bare-remote.ts";
import { card, cardPath, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { fastCommit, type FastCommit, type Files } from "./fast-commit.ts";

export const BRANCH = "feature/1-ship";
export const WORK: Files = { "feature.txt": "one\ntwo\nthree\n", "more.txt": "more\n" };
export const NO_WORK: Files = { "feature.txt": null, "more.txt": null };
/** FEAT-1's card at `status`, as a file of a commit. */
export const cardAt = (status: string, pr: string | null = null): Files => ({
  [cardPath("FEAT-1")]: serializeCard(card("FEAT-1", "feature", null, status, { pr })),
});

export function revertsRepo() {
  let repo: CardRepo;
  let scanner: Scanner;
  const r = {
    reverts: null as unknown as FeatureReverts,
    logs: [] as string[],
    /** Featra's git for the reverts, which a test can make fail. */
    mergeGit: null as unknown as MergeGit,
    dir: () => repo.main,
    git: (...args: string[]) => repo.git(repo.main, ...args),
    commit: (to: FastCommit) => fastCommit(repo.main, to),
    scan: async (): Promise<Scan> => (await scanner.scan(repo.main))!,
    async look(): Promise<FeatureLook> {
      const look = await lookAtLanded(createMergeGit("git"), await r.scan(), "FEAT-1");
      if (!look) throw new Error("FEAT-1 isn't in progress.");
      return look;
    },
    /** Featra starts again: only what is in files is known. */
    restart: () => void (r.reverts = createFeatureReverts(r.mergeGit, (line) => void r.logs.push(line))),
    /** How the base reverted FEAT-1, as a read of it says and remembers. */
    of: async (pr: MergedInto | null = null, remote: string | null = null) =>
      r.reverts.of(await r.look(), remote, pr, remote !== null),
    /** The file of what is remembered, and what it has of FEAT-1. */
    file: () => join(repo.main, ".git", "featra", "reverted.json"),
    recorded: (): unknown =>
      existsSync(r.file()) ? (JSON.parse(readFileSync(r.file(), "utf8"))["FEAT-1"] ?? null) : null,
    remote() {
      const at = bareRemote(join(repo.root, "github.git"));
      r.git("remote", "add", "origin", at);
      r.git("push", "-q", "origin", "main", BRANCH);
      return at;
    },
    /** FEAT-1 was approved and started, with work in `WORK`; the last commit of its branch. */
    started(files: Files = WORK): string {
      r.commit({ branch: "main", files: cardAt("approved") });
      r.git("branch", BRANCH, "main");
      r.commit({ branch: BRANCH, files: cardAt("active"), message: "Start" });
      return r.commit({ branch: BRANCH, files, message: "Work" });
    },
    /** Main gets each commit of FEAT-1's branch by hand, "rebased" or "fast-forwarded" as `how` says; the last of them. */
    broughtToMain(how: string): string {
      if (how === "fast-forwarded") r.git("update-ref", "refs/heads/main", BRANCH);
      else {
        const commits = r.git("rev-list", "--reverse", `main..${BRANCH}`).split("\n");
        r.commit({ branch: "main", files: { "side.txt": "side\n" }, message: "work" });
        for (const commit of commits) {
          const tree = r.git("merge-tree", "--write-tree", `--merge-base=${commit}^`, "main", commit).split("\n")[0]!;
          const made = r.git("commit-tree", tree, "-p", "main", "-m", r.git("log", "-1", "--format=%B", commit));
          r.git("update-ref", "refs/heads/main", made);
        }
      }
      return r.git("rev-parse", "main");
    },
  };
  beforeEach(async () => {
    repo = await cardRepo();
    withIdentity(repo);
    // Featra has no checkout of main here, so tests can move it.
    repo.commit(repo.main, "plan");
    repo.git(repo.main, "checkout", "-q", "--detach");
    r.logs = [];
    r.mergeGit = createMergeGit("git");
    r.restart();
    scanner = createScanner(createRepoGit(), { reverts: { here: (at, main) => r.reverts.here(at, main) } });
  });
  afterEach(async () => {
    await scanner.close();
    await repo.dispose();
  });
  return r;
}
