/** STORY-1's PR merged on GitHub outside Featra, in the bare repository that stands in for GitHub. */
import { mergeOn } from "./bare-remote.ts";
import type { CardRepo } from "./card-repo.ts";
import { FEATURE_BRANCH, STORY_BRANCH } from "./story-prs-world.ts";

/** STORY-1's branch merged into its feature's on `remote`; the merge commit. */
export const mergeOutside = (repo: CardRepo, remote: string): string =>
  mergeOn(repo.git, remote, FEATURE_BRANCH, STORY_BRANCH);

/** Runs git in `cwd`, with an identity. */
type Git = CardRepo["git"];

/** STORY-1's commits on its feature's branch as GitHub puts them there: as one, or one by one, each new. */
function replayed(git: Git, remote: string, squash: boolean) {
  const run = (...args: string[]) => git(remote, ...args).trim();
  const [into, head] = [run("rev-parse", FEATURE_BRANCH), run("rev-parse", STORY_BRANCH)];
  const fork = run("merge-base", into, head);
  const commits = squash ? [head] : run("rev-list", "--reverse", `${fork}..${head}`).split("\n");
  let [from, tip] = [fork, into];
  for (const commit of commits) {
    const tree = run("merge-tree", "--write-tree", `--merge-base=${from}`, tip, commit).split("\n")[0]!;
    tip = run("commit-tree", tree, "-p", tip, "-m", squash ? "Squashed (#1)" : run("log", "-1", "--format=%s", commit));
    from = commit;
  }
  run("update-ref", `refs/heads/${FEATURE_BRANCH}`, tip, into);
}

export type MergeKind = "merge" | "squash" | "rebase";
/** The three ways GitHub merges STORY-1's PR; only the first has the PR's head in the feature's history. */
export const MERGES: Record<MergeKind, (git: Git, remote: string) => void> = {
  merge: (git, remote) => void mergeOn(git, remote, FEATURE_BRANCH, STORY_BRANCH),
  squash: (git, remote) => replayed(git, remote, true),
  rebase: (git, remote) => replayed(git, remote, false),
};
