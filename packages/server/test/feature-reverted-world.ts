/**
 * A feature whose PR merged on GitHub and whose merge main then reverted (BUG-124), over a feature end's world: what
 * other people do on GitHub, made with git in its bare repository, and what the tests ask of the outcome.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { FEATURE_END_MESSAGES, serializeCard, toIso, withFeatureAccepted, type Card } from "@featra/work-format";
import { cardPath } from "./card-repo.ts";
import { checkRun, type FakePr } from "./fake-gh.ts";
import { fastCommit } from "./fast-commit.ts";
import { FEATURE_BRANCH, PR, type FeatureStartOptions, type FeatureWorld } from "./feature-end-world.ts";

export const ID = "FEAT-1";
export const PR2 = "https://github.com/acme/app/pull/2";

/** `startOnly`: the feature's first commit changes its card alone, as Start does. */
type BeginOptions = FeatureStartOptions & { accepted?: boolean; startOnly?: boolean };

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
     * FEAT-1 is finished and accepted, its PR open into main with CI passing; it adds feature.txt and more.txt. All of
     * that was so before Featra started: how Featra opens a PR is tested elsewhere (feature-end-github.test.ts).
     */
    async begin({ accepted = true, startOnly = false, ...options }: BeginOptions = {}) {
      const sent = options.remote !== false && !options.yaml?.includes("openFeaturePrs: false");
      const before = async () => {
        const at: Card = { ...w.onFeature(), status: "active", ...(sent ? { pr: PR } : {}) };
        const now = accepted ? withFeatureAccepted(at, "user", toIso(w.clock.now())) : at;
        const files = { "more.txt": "one\ntwo\nthree\n", [cardPath(ID)]: serializeCard(now) };
        if (startOnly) {
          const started = { [cardPath(ID)]: serializeCard({ ...at, pr: null }) };
          git("branch", "-f", FEATURE_BRANCH, "main");
          fastCommit(dir(), { branch: FEATURE_BRANCH, files: started, message: "Start" });
          Object.assign(files, { "feature.txt": "feature\n" });
        }
        fastCommit(dir(), { branch: FEATURE_BRANCH, files });
        if (!sent) return;
        git("push", "-q", "origin", FEATURE_BRANCH);
        const pr: FakePr = { number: 1, url: PR, head: FEATURE_BRANCH, base: "main", state: "OPEN" };
        await w.gh.change((s) => void s.prs.push({ ...pr, checks: [checkRun("SUCCESS")] }));
      };
      await w.start({ gh: { prs: [], next: sent ? 2 : 1 }, checks: "ci", ...options, before });
    },

    /** Someone squash-merges the PR on GitHub; the commit it became. */
    squashedOnGithub: async (): Promise<string> => {
      const [base, headSha] = [w.remoteGit("rev-parse", "main"), w.remoteGit("rev-parse", FEATURE_BRANCH)];
      const tree = w.remoteGit("merge-tree", "--write-tree", base, headSha).split("\n")[0]!;
      const mergeSha = onGithubMain(tree, "Ship it (#1)");
      await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha, mergeSha }));
      return mergeSha;
    },

    /** Someone uses "Rebase and merge" on GitHub: each commit of the branch again on main; the last of them. */
    rebasedOnGithub: async (): Promise<string> => {
      const headSha = w.remoteGit("rev-parse", FEATURE_BRANCH);
      let mergeSha = "";
      for (const c of w.remoteGit("rev-list", "--reverse", `main..${FEATURE_BRANCH}`).split("\n")) {
        const tree = w.remoteGit("merge-tree", "--write-tree", `--merge-base=${c}^`, "main", c).split("\n")[0]!;
        mergeSha = onGithubMain(tree, w.remoteGit("log", "-1", "--format=%s", c));
      }
      await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha, mergeSha }));
      return mergeSha;
    },

    /** Someone takes `merge` out of GitHub's main again, whatever main has got since; that commit. */
    revertOnGithub(merge: string, message = "Take it out again"): string {
      const args = ["merge-tree", "--write-tree", `--merge-base=${merge}`, "main", `${merge}^1`];
      return onGithubMain(w.remoteGit(...args).split("\n")[0]!, message);
    },

    /** FEAT-1 was merged on GitHub and reverted there, and Featra says so; the merge. */
    async reverted(): Promise<string> {
      const merge = await w.mergedOnGithub();
      this.revertOnGithub(merge);
      await w.poll();
      expect(this.blocked()).toBe(FEATURE_END_MESSAGES.reverted("main", false, true));
      return merge;
    },

    /** Why Merge to main can't be used. */
    blocked: () => w.features.mergeState(dir(), ID)?.blocked,
    prs: async () => (await w.gh.load()).prs,

    /** Someone deletes `files` on GitHub's main. */
    takeOutOnGithub: (files: string[], message: string) =>
      void fastCommit(w.remote, { branch: "main", files: Object.fromEntries(files.map((f) => [f, null])), message }),

    /** Someone commits `file` to GitHub's main. */
    commitOnGithub: (file: string, text: string) =>
      void fastCommit(w.remote, { branch: "main", files: { [file]: text } }),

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
