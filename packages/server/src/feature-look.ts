/**
 * A feature in progress as ending it needs it (STORY-14, ADR 0037): its card read fresh from its owner copy, its branch
 * and the commit that branch is at, and the base branch it merges into. And how its card is written: where its branch
 * is checked out, to the file there, as every card edit is; where it isn't, as a commit made by plumbing onto the
 * commit the scan read (merge-git's `commitCardOn`), so no checkout is touched and nothing committed meanwhile is lost.
 */
import { readFile } from "node:fs/promises";
import { FEATURE_END_MESSAGES, UAT_MESSAGES, type Card, type ProjectConfig } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import { locationKey } from "./collect.ts";
import type { MergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

export interface FeatureLook {
  scan: Scan;
  config: ProjectConfig;
  card: Card;
  /** The card's path in its owner copy. */
  path: string;
  /** The checkout of its branch, or null when none has it. */
  root: string | null;
  branch: string;
  base: string;
  top: string;
  /** The commit its branch is at. */
  tip: string;
}

/** Feature `id` in `scan` with its branch, which it has while it is in progress; null otherwise. */
export async function lookAt(git: MergeGit, scan: Scan | null, id: string): Promise<FeatureLook | null> {
  const found = ownedIn(scan, id);
  if (!scan || !found || found.owned.card.type !== "feature" || found.owned.owner.kind !== "feature") return null;
  const { branch } = found.owned.owner;
  const top = scan.collected.paths.top;
  const tip = await git.commitOf(top, `refs/heads/${branch}`);
  if (!tip) return null;
  return {
    scan,
    config: scan.collected.config,
    card: found.owned.card,
    path: found.owned.path,
    root: found.root,
    branch,
    base: scan.collected.git.baseBranch,
    top,
    tip,
  };
}

/**
 * Feature `id` in `scan`, or one whose branch the base has in its history already but whose card there isn't Done:
 * GitHub merged its PR and the user pulled that merge before Featra settled it (STORY-70). Its card is then the base's,
 * and its branch isn't checked out. Null otherwise.
 */
export async function lookAtLanded(git: MergeGit, scan: Scan | null, id: string): Promise<FeatureLook | null> {
  const look = await lookAt(git, scan, id);
  if (look || !scan) return look;
  const found = ownedIn(scan, id);
  const feature = scan.collected.state.features[id];
  const card = found?.owned.card;
  if (!found || !feature?.merged || card?.type !== "feature" || card.status === "done") return null;
  if (found.owned.owner.kind !== "main") return null;
  const top = scan.collected.paths.top;
  const tip = await git.commitOf(top, `refs/heads/${feature.branch}`);
  if (!tip) return null;
  const base = scan.collected.git.baseBranch;
  return {
    scan,
    config: scan.collected.config,
    card,
    path: found.owned.path,
    root: null,
    branch: feature.branch,
    base,
    top,
    tip,
  };
}

/**
 * Writes `text` as the feature's card and commits it, with only that file in the commit, where its branch is checked
 * out too (STORY-94, ADR 0063): the UAT run's results, the Accept and the PR of a feature merging after UAT are on the
 * branch, so its checks run on them, its merge has them, and the checkout is left with nothing in the way of switching
 * to the base afterwards. The Accept after a failed merge, the changes asked, handled or dismissed and the Dev Lead's
 * summary are committed so too (BUG-68): an edit left in a checkout is lost when that checkout is removed. Throws, with
 * the card put back, when git refuses.
 */
export async function commitFeature(git: MergeGit, look: FeatureLook, text: string, message: string): Promise<void> {
  if (!look.root) return writeFeature(git, look, text, message);
  const file = fileIn(look.root, look.path);
  const before = await readFile(file, "utf8");
  await writeAtomic(file, text);
  const r = await git.move(look.root, ["commit", "-q", "-m", message, "--", look.path]);
  if (r.code === 0) return;
  await writeAtomic(file, before);
  throw new CommitRefused(look.card.id, (r.stderr || r.stdout).trim());
}

/** Git refused to commit a feature's card where its branch is checked out; `said` is git's reason, as it printed it. */
export class CommitRefused extends ApiError {
  readonly said: string;
  constructor(id: string, said: string) {
    super(UAT_MESSAGES.notCommitted(id, said));
    this.said = said;
  }
}

/** Writes `text` as the feature's card, as `look` read it; throws, with nothing changed, when the branch can't take it. */
export async function writeFeature(git: MergeGit, look: FeatureLook, text: string, message: string): Promise<void> {
  if (look.root) return writeAtomic(fileIn(look.root, look.path), text);
  const owner = { kind: "feature" as const, branch: look.branch };
  const parent = look.scan.collected.heads.get(locationKey(owner)) ?? null;
  const done = await git.commitCardOn(look.top, look.branch, { path: look.path, text, message }, { parent });
  if (done === "missing") throw new ApiError(FEATURE_END_MESSAGES.noBranch(look.card.id));
  if (done === "busy") throw new ApiError(FEATURE_END_MESSAGES.baseBusy(look.branch));
  if (done === "moved") throw new ApiError(FEATURE_END_MESSAGES.moved(look.branch));
}
