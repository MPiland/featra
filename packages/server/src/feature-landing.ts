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
 * since. `merged`: its PR went into the base without all of the branch's work here. `elsewhere`: it was merged into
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
 * The last commit of the feature's work: its branch's last that changes anything but the feature's own card, as the
 * Accept of an Approve that was refused does; its branch's last when git can't tell.
 */
async function lastWork(git: MergeGit, { top, tip, path }: FeatureLook): Promise<string> {
  const found = await git.git(top, ["rev-list", "-1", tip, "--", ".", `:(top,exclude,literal)${path}`]);
  return (found.code === 0 && found.stdout.trim()) || tip;
}

/** Where `pr`, feature `look`'s as GitHub has it now, stands. */
export async function landingOf(git: MergeGit, look: FeatureLook, remote: string, pr: FoundPr): Promise<Landing> {
  const { state } = pr.status;
  const { base, tip, top } = look;
  if (pr.base === base && state !== "merged" && state !== "closed") return { pr: "open" };
  if (pr.base === base && state === "merged" && pr.head === tip) return { pr: "landed" };
  const work = await lastWork(git, look);
  const landed: Landing = { pr: "landed", ...(work === tip ? {} : { also: tip }) };
  if (pr.base === base) {
    // Without all of the work, or closed: someone may have brought the rest into the base by hand.
    if (state === "merged" && pr.head !== null && (await git.isAncestor(top, work, pr.head))) return landed;
    if ((await whereWent(git, top, remote, base, null, work)) === "arrived") return landed;
    return { pr: state === "merged" ? "merged" : "closed" };
  }
  const went = await whereWent(git, top, remote, base, pr, work);
  if (went === "arrived") return landed;
  if (state === "closed") return { pr: "closed" };
  if (pr.base === undefined) return { pr: "unread" };
  if (state !== "merged") return { pr: "retargeted", into: pr.base };
  return went === "unknown" ? { pr: "unread" } : { pr: "elsewhere", into: went.elsewhere };
}
