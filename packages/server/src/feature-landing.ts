/**
 * Where a feature's PR stands for the base it is for (BUG-113): someone can change the PR's own base on GitHub, so
 * merged there isn't merged into main. What counts then is whether main has the feature's work, however it got there.
 */
import type { FeatureLook } from "./feature-look.ts";
import type { FoundPr } from "./github-prs.ts";
import type { MergeGit } from "./merge-git.ts";
import { whereWent } from "./merged-elsewhere.ts";

/**
 * `landed`: the base has the feature's work, all but the commit `also`, when only the feature's card was committed
 * since. `merged`: its PR went into the base without the commit the branch is at here. `elsewhere`: it was merged into
 * the branch `into`, and the base lacks the work. `retargeted`: it is open and goes into `into`. `unread`: GitHub
 * didn't say enough to tell.
 */
export type Landing =
  | { pr: "landed"; also?: string }
  | { pr: "merged" }
  | { pr: "open" }
  | { pr: "closed" }
  | { pr: "unread" }
  | { pr: "elsewhere"; into: string }
  | { pr: "retargeted"; into: string };

/**
 * The last commit of the feature's work: its PR's head when all that was committed since is the feature's own card, such
 * as the Accept of an Approve that was refused; else its branch's.
 */
async function lastWork(git: MergeGit, { top, tip, path }: FeatureLook, head: string | null): Promise<string> {
  if (head === null || head === tip || !(await git.isAncestor(top, head, tip))) return tip;
  const changed = await git.git(top, ["diff", "--name-only", "-z", head, tip]);
  const files = changed.stdout.split("\0").filter(Boolean);
  return changed.code === 0 && files.every((f) => f === path) ? head : tip;
}

/** Where `pr`, feature `look`'s as GitHub has it now, stands. */
export async function landingOf(git: MergeGit, look: FeatureLook, remote: string, pr: FoundPr): Promise<Landing> {
  const { state } = pr.status;
  const { base, tip, top } = look;
  if (pr.base === base) {
    if (state === "merged") return { pr: pr.head === tip ? "landed" : "merged" };
    return { pr: state === "closed" ? "closed" : "open" };
  }
  const work = await lastWork(git, look, pr.head);
  const went = await whereWent(git, top, remote, base, pr, work);
  if (went === "arrived") return { pr: "landed", ...(work === tip ? {} : { also: tip }) };
  if (state === "closed") return { pr: "closed" };
  if (pr.base === undefined) return { pr: "unread" };
  if (state !== "merged") return { pr: "retargeted", into: pr.base };
  return went === "unknown" ? { pr: "unread" } : { pr: "elsewhere", into: went.elsewhere };
}
