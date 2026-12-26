/** STORY-1's PR merged on GitHub outside Featra, in the bare repository that stands in for GitHub. */
import { mergeOn } from "./bare-remote.ts";
import type { CardRepo } from "./card-repo.ts";
import { FEATURE_BRANCH, STORY_BRANCH } from "./story-prs-world.ts";

/** STORY-1's branch merged into its feature's on `remote`; the merge commit. */
export const mergeOutside = (repo: CardRepo, remote: string): string =>
  mergeOn(repo.git, remote, FEATURE_BRANCH, STORY_BRANCH);
