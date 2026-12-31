/**
 * The PRs of the stories whose folder git has taken off its branch until something in it is finished (BUG-100). Their
 * card, with its PR, is in that folder and can't be read until then, so only a PR read before that is read again: after
 * a restart in the middle of it, nothing is known of the PR until the card is back.
 */
import { isMerged, stageCategory, type PrChecks, type PrStatus } from "@featra/work-format";
import { readPrAt, type GithubPrDeps } from "./github-prs.ts";
import { keyOf } from "./story-prs-seen.ts";
import { foldersOffBranch } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";

/** A PR as last read, from the `url` its card had. */
export interface ReadPr {
  url: string;
  status: PrStatus;
  head: string | null;
  /** The branch it went into, as GitHub gives it. */
  base?: string;
  /** The commit GitHub merged it with, once it is merged. */
  merge?: string;
  /** That branch, once it was merged there and the feature was seen to lack the work: it isn't read again (BUG-104). */
  elsewhere?: string;
  /** The story's branch, once this PR was closed and the branch isn't on GitHub any more (BUG-117). */
  gone?: string;
  /** The branch was gone at some time since, so this PR is read again though it is closed. */
  wasGone?: boolean;
  /** Create PR was clicked for that, perhaps before a restart (BUG-130). Its branch may be back by that click, but it still needs its new PR. */
  asked?: boolean;
  /** What CI said of `head` when its checks were last read (BUG-133); a read that failed leaves it as it was. */
  verdict?: PrChecks;
}

/** Whether Create PR opens another in the place of `pr`: it went elsewhere, or was closed with its branch gone. */
export const givesWay = (pr: ReadPr | undefined): boolean =>
  pr?.elsewhere !== undefined || pr?.gone !== undefined || pr?.asked === true;

/** Whether `pr` is closed and gives way to a new one: Merge refuses it. It is read again, so one reopened is seen. */
export const closedOff = (pr: ReadPr | undefined): boolean => pr?.status.state === "closed" && givesWay(pr);

/** Of those stories of `dir`, not merged or abandoned here, the ones whose PR is merged on GitHub now; `read` is each story's PR as last read. */
export async function mergedOffBranch(
  dir: string,
  scan: Scan,
  read: Map<string, ReadPr>,
  gh: GithubPrDeps,
): Promise<string[]> {
  const merged: string[] = [];
  for (const id of Object.keys(await foldersOffBranch(scan))) {
    const key = keyOf(dir, id);
    const last = read.get(key);
    const story = scan.resolution.cards.find((c) => c.card.id === id);
    if (!last || last.elsewhere || !story || story.owner.kind === "worktree" || isMerged(story.card)) continue;
    if (stageCategory(story.card.status, scan.collected.config) === null) continue;
    const pr = last.status.state === "merged" ? last : await readPrAt(dir, last.url, gh);
    if (pr?.status.state !== "merged") continue;
    read.set(key, { url: last.url, status: pr.status, head: pr.head, base: pr.base, merge: pr.merge });
    merged.push(id);
  }
  return merged;
}
