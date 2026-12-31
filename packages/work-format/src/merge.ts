/**
 * Merging a story into its feature branch (STORY-12, ADR 0034): pure rules over the card. A story can merge once it is
 * Verified, from review on (Accept gates Done, not the merge, and an accepted, Verified story may be Done first), while
 * its work is still in its own worktree. The merge is a fact in the card's history (`merged`, from the story's branch to
 * the feature branch), written by `system` on the feature branch's copy, which owns the card from then on.
 */
import { activeStage } from "./acceptance.ts";
import { checksApply } from "./checks.ts";
import { stageCategory } from "./config.ts";
import { evidenceState } from "./evidence.ts";
import { appendHistory, isMerged, setStatus } from "./history.ts";
import { parseId } from "./ids.ts";
import { reviewWaits } from "./knowledge-review.ts";
import type { OwnedCard } from "./owner-copies.ts";
import { resumedStory } from "./story-stop.ts";
import type { Card, ProjectConfig } from "./types.ts";
import { isRecord } from "./utils/guards.ts";
import { fileList, prUnread } from "./merge-copy.ts";

const conflicts = (files: readonly string[]) =>
  `Nothing was merged: ${files.length > 0 ? `${fileList(files)} conflict` : "the merge conflicts"}.`;

/** Files of the story's last commit that its folder doesn't have. */
const incomplete = (id: string, files: readonly string[]) =>
  `${id}'s folder is missing files from its last commit: ${fileList(files)}.`;

export const MERGE_MESSAGES = {
  gone: "That card is gone.",
  notStory: (id: string) => `${id} isn't a story.`,
  merged: (id: string) => `${id} is already merged.`,
  noWorktree: (id: string) => `${id} has no folder of its own to merge.`,
  noFeature: (id: string) => `${id} has no feature branch to merge into.`,
  readOnly: "Can't edit it here.",
  notReady: (id: string, status: string) => `${id} is ${status}. A story merges from review on.`,
  notVerified: (id: string) => `${id} isn't Verified.`,
  /** Knowledge changes wait for review (STORY-98): Accept writes them on the story's branch, so it merges after. */
  knowledgeWaits: (id: string) => `${id} has knowledge changes to review. Accept it first.`,
  merging: (id: string) => `${id} is already merging.`,
  /** Only a merge made already was to be settled, and the story has more than that. */
  notLanded: (id: string) => `Not all of ${id} is merged.`,
  /** A message or Resume asked while the story merges: its session is about to end. */
  busy: (id: string) => `${id} is merging. Try again once it's done.`,
  oldGit: "Merging needs git 2.38 or later.",
  /** GitHub says the PR conflicts, but the files that do couldn't be found: nothing is moved back. */
  conflictUnknown: (id: string) =>
    `GitHub says ${id}'s PR conflicts, but Featra couldn't tell which files. Check the PR.`,
  working: (id: string) => `${id} is working. Stop it or wait for its turn to end.`,
  dirty: (id: string, files: readonly string[]) =>
    `${id} has changes not committed yet: ${fileList(files)}. Commit them first.`,
  /** Its folder may be only partly back after it was away (BUG-118): committing would then delete the rest. */
  incomplete: (id: string, files: readonly string[]) =>
    `${incomplete(id, files)} If they're still being put back, wait for that. Otherwise, restore them or commit that they're gone.`,
  /** The same, said to an agent, which could commit at once. */
  incompleteAgent: (id: string, files: readonly string[]) =>
    `${incomplete(id, files)} They may still be being put back: don't commit that they're gone unless the story deleted them.`,
  /** Something git hasn't finished in the story's folder (BUG-98): changed files can be put aside in it. */
  unfinished: (id: string) => `${id} has an unfinished merge or update. Finish it first.`,
  searching: (id: string) => `${id} has an unfinished search through its commits. Finish it first.`,
  folderUnread: (id: string) => `Couldn't check ${id}'s folder. Try again.`,
  stale: (id: string) => `${id}'s checks haven't passed on its latest commit yet.`,
  /** GitHub couldn't be read, so whether they passed isn't known (BUG-88). */
  unread: (id: string) => `Couldn't read ${id}'s checks. Try again.`,
  prUnread,
  /** Featra is opening its PR, or will once it has asked GitHub again (BUG-92). */
  prComing: (id: string) => `${id}'s PR isn't open yet. Try again.`,
  /** Featra is opening its PR right now, which can take as long as its push (BUG-97). */
  prOpening: (id: string) => `Featra is still opening ${id}'s PR. Merge once it's open.`,
  noPr: (id: string) => `${id} has no PR. Open its PR first.`,
  prClosed: (id: string) => `${id}'s PR is closed.`,
  /** Its open PR goes into another branch than its feature's, as someone changed its base on GitHub (BUG-104). */
  prBase: (id: string, branch: string, into: string) =>
    `${id}'s PR now goes into ${branch}. On GitHub, change its base back to ${into}, then merge again.`,
  /** Its PR went into another branch than its feature's (BUG-104). */
  prElsewhere: (id: string, branch: string) =>
    `${id}'s PR was merged into ${branch}, so its feature doesn't have the work. Create a PR into the feature first.`,
  /** GitHub took the merge but hasn't made it, as behind a merge queue; it settles once GitHub has (BUG-113). */
  prQueued: (id: string) => `GitHub hasn't merged ${id}'s PR yet. Featra finishes once it has.`,
  /** Auto-merge's try of a story held since it was picked (STORY-61); Merge by hand ignores Hold. */
  held: (id: string) => `${id} is held.`,
  /** Auto-merge's own try only: Merge by hand doesn't need every criterion proven. */
  notOnItsOwn: (id: string) => `${id} isn't ready to merge on its own any more.`,
  targetBusy: (branch: string) => `${branch} has local changes in the way. Commit or stash them, then merge again.`,
  failed: "Couldn't merge",
  /** `told`: whether its session got the message. Resume may not be offered on it, so the user is to write to it. */
  conflict: (id: string, files: readonly string[], stage: string, told = true) => {
    const session = told
      ? `and its session ${files.length > 0 ? "has the files" : "was told"}.`
      : "but its session couldn't be told. Send it a message about the conflict.";
    return `${conflicts(files)} ${id} is back in ${stage}, ${session}`;
  },
  /** Its card couldn't be written (BUG-103). Why isn't here: it can name a path, which a card's history mustn't. */
  conflictNotMoved: (id: string, files: readonly string[], told: boolean) =>
    `${conflicts(files)} ${id}'s session ${told ? "was told, but" : "couldn't be told and"} its card couldn't be moved back.`,
  /** Why it couldn't be moved back, when there is no card to write. */
  cardGone: "The card or its folder isn't there any more.",
} as const;

/** The same for the Dev Lead, where the next step is the user's alone (BUG-104): it asks them, and doesn't take it. */
export const MERGE_FOR_AGENT = {
  prBase: (id: string, branch: string, into: string) =>
    `${id}'s PR now goes into ${branch}. Ask the user to change its base on GitHub back to ${into}, then to merge again.`,
  prElsewhere: (id: string, branch: string) =>
    `${id}'s PR was merged into ${branch}, so its feature doesn't have the work. Ask the user to create a PR into the feature from the story's card.`,
} as const;

/** From review to Acceptance, or Done already: an accepted, Verified story can be Done before it merges. */
function readyStage(card: Card, config: ProjectConfig): boolean {
  return checksApply(card, config) || stageCategory(card.status, config) === "done";
}

/**
 * Why story `id` can't merge, or null when it can. `writable` says whether its owner copy is checked out, which the
 * merge writes. The feature branch it merges into and the commit its evidence is for are the server's to check.
 */
export function mergeRefusal(
  owned: OwnedCard | undefined,
  id: string,
  config: ProjectConfig,
  writable: boolean,
): string | null {
  const card = owned?.card;
  if (!owned || !card) return MERGE_MESSAGES.gone;
  if (card.type !== "story") return MERGE_MESSAGES.notStory(id);
  if (isMerged(card)) return MERGE_MESSAGES.merged(id);
  if (owned.owner.kind !== "worktree") return MERGE_MESSAGES.noWorktree(id);
  if (!writable) return MERGE_MESSAGES.readOnly;
  if (!readyStage(card, config)) return MERGE_MESSAGES.notReady(id, card.status);
  const ev = evidenceState(card);
  if (!ev.verified) return MERGE_MESSAGES.notVerified(id);
  // Only when acceptance is required: with it off, nothing would ever accept them, so they stay pending (ADR 0067).
  if (config.requireAccept && !ev.accepted && reviewWaits(card)) return MERGE_MESSAGES.knowledgeWaits(id);
  return null;
}

/** The card with its merge recorded, once: from the story's branch, into `into`. */
export function mergedStory(card: Card, into: string, by: string, at: string): Card {
  if (isMerged(card)) return card;
  return appendHistory(card, { at, field: "merged", from: card.branch, to: into, by });
}

/**
 * The story after a merge that conflicted: back in the first active stage, where its session resolves it. Its session
 * is told the files, so a Stopped mark is cleared, as a send-back clears it.
 */
export const conflictedStory = (card: Card, config: ProjectConfig, by: string, at: string): Card =>
  setStatus(resumedStory(card, by, at), activeStage(config) ?? card.status, by, at);

/** What the story's session is told when its merge conflicted. */
export function conflictMessage(id: string, into: string, files: readonly string[]): string {
  const head = `Merging ${id} into ${into} stopped on conflicts, so nothing was merged.`;
  const how = `Merge ${into} into your branch, resolve the conflicts, commit, and move the story back to review.`;
  if (files.length === 0) return `${head} ${how}`;
  return [`${head} These files conflict:`, ...files.map((f) => `- ${f}`), "", how].join("\n");
}

/** The merge commit's message. */
export const mergeCommitMessage = (card: Pick<Card, "id" | "title">): string => `Merge ${card.id}: ${card.title}`;

export const REQUEST_MERGE_MESSAGES = {
  badStory: "Give the story's id, such as STORY-9, as `story`.",
  notLead: (id: string) => `Only the Dev Lead that started ${id} can ask to merge it.`,
  waiting: (id: string) => `A merge of ${id} is already waiting for the user.`,
  asked: (id: string) =>
    `Asked the user to merge ${id}. A notice tells you when they approve or decline it, and how the merge went.`,
} as const;

/** A `request_merge` call: the story to merge. */
export interface RequestMergeInput {
  story: string;
}

export function parseRequestMergeInput(
  input: unknown,
): { ok: true; value: RequestMergeInput } | { ok: false; error: string } {
  const raw = isRecord(input) ? input : {};
  const story = (typeof raw.story === "string" ? raw.story.trim() : "").toUpperCase();
  if (parseId(story)?.prefix !== "STORY") return { ok: false, error: REQUEST_MERGE_MESSAGES.badStory };
  return { ok: true, value: { story } };
}
