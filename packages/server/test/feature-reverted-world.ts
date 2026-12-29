/**
 * A feature whose PR merged on GitHub and whose merge main then reverted (BUG-124), over a feature end's world: what
 * other people do on GitHub, made with git in its bare repository, and what the tests ask of the outcome.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { serializeCard } from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { checkRun } from "./fake-gh.ts";
import { FEATURE_BRANCH, type FeatureStartOptions, type FeatureWorld } from "./feature-end-world.ts";

export const ID = "FEAT-1";
export const PR2 = "https://github.com/acme/app/pull/2";

export function revertedWorld(w: FeatureWorld) {
  const dir = () => w.repo.main;
  const git = (...args: string[]) => w.repo.git(dir(), ...args).trim();
  const pass = () => w.gh.change((s) => s.prs.forEach((pr) => void (pr.checks = [checkRun("SUCCESS")])));
  /** GitHub's main moves to a new commit of `tree` on what it has; that commit. */
  function onGithubMain(tree: string, message: string): string {
    const base = w.remoteGit("rev-parse", "main");
    const commit = w.remoteGit("commit-tree", `${tree}^{tree}`, "-p", base, "-m", message);
    w.remoteGit("update-ref", "refs/heads/main", commit, base);
    return commit;
  }

  return {
    dir,
    git,
    pass,
    onGithubMain,

    /**
     * FEAT-1 is finished and accepted, its PR open into main with CI passing; it adds feature.txt and more.txt. With
     * `started`, only its branch has it in progress, as Start commits it.
     */
    async begin({
      accepted = true,
      started = false,
      ...options
    }: FeatureStartOptions & { accepted?: boolean; started?: boolean } = {}) {
      await w.start({ gh: { prs: [], next: 1 }, checks: "ci", ...options });
      if (started) {
        const inProgress = serializeCard({ ...w.onFeature(), status: "active" });
        await w.commitOn(FEATURE_BRANCH, cardPath(ID), inProgress);
      }
      await w.commitOn(FEATURE_BRANCH, "more.txt", "one\ntwo\nthree\n");
      if (accepted) await w.acceptOnBranch();
      await w.settle();
      await pass();
      await w.poll();
    },

    /** Someone squash-merges the PR on GitHub; the commit it became. */
    squashedOnGithub: async (): Promise<string> => {
      const [base, headSha] = [w.remoteGit("rev-parse", "main"), w.remoteGit("rev-parse", FEATURE_BRANCH)];
      const tree = w.remoteGit("merge-tree", "--write-tree", base, headSha).split("\n")[0]!;
      const mergeSha = onGithubMain(tree, "Ship it (#1)");
      await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha, mergeSha }));
      return mergeSha;
    },

    /** Someone takes `merge` out of GitHub's main again, whatever main has got since; that commit. */
    revertOnGithub(merge: string, message = "Take it out again"): string {
      const args = ["merge-tree", "--write-tree", `--merge-base=${merge}`, "main", `${merge}^1`];
      return onGithubMain(w.remoteGit(...args).split("\n")[0]!, message);
    },

    /** Someone commits `file` to GitHub's main. */
    async commitOnGithub(file: string, text: string) {
      git("fetch", "-q", w.remote, "+refs/heads/main:refs/heads/theirs");
      await w.commitOn("theirs", file, text);
      git("push", "-q", w.remote, "theirs:main");
      git("branch", "-q", "-D", "theirs");
    },

    /**
     * The Dev Lead has the feature branch checked out, as in a worktree, does `work` in it, and lets go of it. `work`
     * runs git there.
     */
    async inBranch(work: (run: (...args: string[]) => string, tree: string) => Promise<void> | void) {
      const tree = join(w.repo.root, "lead-tree");
      git("worktree", "add", "-q", tree, FEATURE_BRANCH);
      await work((...args) => w.repo.git(tree, ...args), tree);
      git("worktree", "remove", "--force", tree);
    },

    /** The Dev Lead merges GitHub's main into the feature branch, and with `card` puts the feature's card back. */
    async mergeMainIn({ card = false } = {}) {
      const path = `${FEATURE_BRANCH}:${cardPath(ID)}`;
      const before = w.repo.git(dir(), "show", path);
      await this.inBranch(async (run, tree) => {
        run("fetch", "-q", "origin");
        run("merge", "-q", "--no-edit", "origin/main");
        if (!card) return;
        await writeFile(join(tree, cardPath(ID)), before);
        run("commit", "-q", "-a", "-m", "Keep the card");
      });
    },

    /** The files outside the cards that `ref` has in the repository at `cwd`. */
    files: (cwd: string, ref: string) =>
      w.repo
        .git(cwd, "ls-tree", "-r", "--name-only", ref)
        .split("\n")
        .filter((f) => /^(feature|more|main|late)\.txt$/.test(f)),

    /** What the Dev Lead was told of the revert. */
    told: () => w.notices.filter((n) => n.notice.outcome === "reverted").map((n) => n.notice.summary),
    items: () => w.outside.watch(() => {}).items,
    merge: () => w.features.merge(dir(), ID),
    /** The user's Create PR, with the reads it starts. */
    async createPr() {
      await w.features.createPr(dir(), ID);
      await w.settle();
    },

    /** FEAT-1 is in progress with its Accept, and nothing merged it. */
    stillOpen() {
      expect(w.onMain().status).toBe("active");
      expect(w.onFeature().status).toBe("active");
    },
  };
}
