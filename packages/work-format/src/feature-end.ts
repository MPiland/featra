/**
 * Ending a feature (STORY-14, STORY-70, ADR 0037): pure rules over its card. Approve applies to a feature in progress
 * once every story and bug under it is Done or Cancelled, and it is the user's alone: it records Accept, a fact in the
 * card's history as for a story, and merges. Merge to main, the retry once accepted, waits for the same: the stories,
 * the feature's checks on the commit its branch is at, and main in that commit's history without conflicts. Only the
 * merge makes the feature Done, by `system`, with the merge in its history.
 */
import { stageCategory } from "./config.ts";
import { evidenceState } from "./evidence.ts";
import {
  FEATURE_END_COPY,
  FEATURE_END_MESSAGES,
  type FeatureApproval,
  type FeatureMergeState,
} from "./feature-end-copy.ts";
import { appendHistory, recordAcceptance, setPr, setStatus } from "./history.ts";
import { GITHUB_NEEDS, type GithubNeed } from "./merge-route.ts";
import { CANCELLED, type Card, type ProjectConfig } from "./types.ts";

/**
 * A card as it counts for its feature's end. `waits`: it can't be read now, so whatever it says it counts as unfinished,
 * and why is told first (BUG-157).
 */
export type CountedCard = Card & { waits?: string };

/** The stories and bugs under feature `id`. */
const itemsOf = (id: string, cards: readonly CountedCard[]) =>
  cards.filter((c) => (c.type === "story" || c.type === "bug") && c.parent === id);

/**
 * Why feature `id` isn't finished: a story or bug under it isn't Done or Cancelled, or none is Done. Null once it is.
 * Approve and Merge to main both wait for it, first (ADR 0037).
 */
export function featureItemsRefusal(id: string, cards: readonly CountedCard[], config: ProjectConfig): string | null {
  const items = itemsOf(id, cards);
  const unread = items.find((c) => c.waits !== undefined);
  if (unread) return unread.waits ?? null;
  const done = items.filter((c) => stageCategory(c.status, config) === "done");
  const open = items.filter((c) => c.status !== CANCELLED && stageCategory(c.status, config) !== "done");
  if (open.length > 0) return FEATURE_END_MESSAGES.unfinished(id, open.length);
  return done.length === 0 ? FEATURE_END_MESSAGES.empty(id) : null;
}

/** Why feature `id` isn't a finished feature waiting for its end, accepted not yet, or null when it is. */
export function featureFinishRefusal(
  card: Card | undefined,
  id: string,
  cards: readonly Card[],
  config: ProjectConfig,
): string | null {
  if (!card) return FEATURE_END_MESSAGES.gone;
  if (card.type !== "feature") return FEATURE_END_MESSAGES.notFeature(id);
  if (card.status !== "active") return FEATURE_END_MESSAGES.notActive(id);
  if (evidenceState(card).accepted) return FEATURE_END_MESSAGES.accepted(id);
  return featureItemsRefusal(card.id, cards, config);
}

/**
 * Why Approve waits for UAT (STORY-93, ADR 0062), or null: with UAT on, a feature not accepted yet waits at UAT instead
 * of going to the merge to main; the UAT run accepts it (STORY-94).
 */
export const uatWait = (card: Card, config: ProjectConfig): string | null =>
  config.uat && card.type === "feature" && !evidenceState(card).accepted ? FEATURE_END_MESSAGES.uat : null;

/** Why feature `id` can't be accepted, or null when it can: finished, and not waiting for UAT. */
export function featureAcceptRefusal(
  card: Card | undefined,
  id: string,
  cards: readonly Card[],
  config: ProjectConfig,
): string | null {
  return featureFinishRefusal(card, id, cards, config) ?? (card ? uatWait(card, config) : null);
}

/** Whether `card` is a feature in progress that the user has accepted: what Merge to main and its checks wait for. */
export const acceptedFeature = (card: Card): boolean =>
  card.type === "feature" && card.status === "active" && evidenceState(card).accepted;

/**
 * Whether the user brought `card`'s work back after the base reverted it (BUG-124): its last commit put the entry in its
 * history. From then on neither its PR opens nor it merges without their click, whatever its Accept says.
 */
export const broughtBack = (card: Card): boolean => card.history.some((e) => e.field === "reverted");

/** The feature brought back after the base reverted `merge`. */
export const withBroughtBack = (card: Card, merge: string, at: string): Card =>
  appendHistory(card, { at, field: "reverted", from: merge, to: null, by: "user" });

/** The feature with the user's Accept recorded, once. */
export const withFeatureAccepted = (card: Card, by: string, at: string): Card =>
  evidenceState(card).accepted ? card : recordAcceptance(card, true, by, at);

/** The feature as merged: Done, its merge from `from` into `into` in its history, and its PR, when it had one. */
export function doneFeature(card: Card, from: string, into: string, pr: string | null, by: string, at: string): Card {
  const merged = card.history.some((e) => e.field === "merged")
    ? card
    : appendHistory(card, { at, field: "merged", from, to: into, by });
  const withPr = pr ? setPr(merged, pr, by, at) : merged;
  return setStatus(withPr, "done", by, at);
}

/**
 * Where a feature's checks stand for the commit its branch is at; `unread` when GitHub didn't give them (BUG-88), and
 * `pr-unread` when it didn't give the PR they are on.
 */
export type FeatureChecks = "passed" | "failed" | "running" | "pending" | "unread" | "pr-unread" | "no-command";

/** Whether GitHub couldn't be read, so where the checks stand isn't known. */
export const checksUnknown = (checks: FeatureChecks) => checks === "unread" || checks === "pr-unread";

/** What the server found of a finished feature, which Approve and Merge to main wait on. */
export interface FeatureMergeFacts {
  base: string;
  branch: string;
  /** The base's tip isn't in the feature branch's history. */
  behind: boolean;
  /** Merging the feature into the base conflicts. */
  conflicts: boolean;
  /**
   * Its PR on GitHub: none yet, open, closed, merged there without the commit the local branch is at, or `landed`:
   * the base has its work, and it isn't settled yet (Featra settles it once the user approved it). `retargeted`: open,
   * but going into another branch than the base; `elsewhere`: merged into one (BUG-113). `reverted`: the base had its
   * work and reverted it, with or without a PR (BUG-124). Null in local mode.
   */
  pr: "none" | "open" | "closed" | "merged" | "landed" | "retargeted" | "elsewhere" | "reverted" | null;
  /**
   * Whether a `reverted` one is only likely to be, whether Create PR can bring it back: GitHub is usable, and whether it
   * did and the branch took that out again (`undone`).
   */
  revert?: { seems: boolean; create: boolean; undone?: true };
  /** A `landed` one that the base got by hand, without a PR (BUG-139). */
  byHand?: true;
  /** The base on GitHub has it by hand too, so a PR would have nothing in it (BUG-151). */
  onRemote?: true;
  /** One that the base got by hand is Done already on the base as GitHub has it: only the base here is behind. */
  doneOnGithub?: true;
  /** The other branch a `retargeted` PR goes into, or an `elsewhere` one was merged into. */
  prInto?: string;
  /** The feature branch on GitHub has commits the local one doesn't. */
  remoteAhead: boolean;
  /** The base's checkout has local changes the merge would overwrite, so it can't take the merge. */
  baseBusy: boolean;
  checks: FeatureChecks;
  /** What GitHub needs before the feature can merge at all (BUG-92): its PR and its checks on CI can't be read. */
  github?: GithubNeed;
}

/** Why Merge to main waits, or null when it can go. */
export function featureMergeBlock(f: FeatureMergeFacts): string | null {
  const m = FEATURE_END_MESSAGES;
  // Merged on GitHub at the branch's commit: nothing else counts, the click only settles it.
  if (f.pr === "landed" && !f.byHand) return null;
  if (f.pr === "landed" && f.doneOnGithub) return m.doneOnGithub(f.base);
  if (f.pr === "landed" && f.github) return GITHUB_NEEDS[f.github].waiting;
  if (f.pr === "landed") return f.remoteAhead ? m.remoteAhead(f.branch) : null;
  if (f.pr === "merged") return m.prMergedBehind;
  if (f.pr === "elsewhere") return m.prElsewhere(f.prInto ?? "", f.base);
  if (f.pr === "retargeted") return m.prBase(f.prInto ?? "", f.base);
  if (f.pr === "reverted" && f.revert?.undone) return m.bringBackUndone(f.branch);
  if (f.pr === "reverted") return m.reverted(f.base, f.revert?.seems ?? true, f.revert?.create ?? false);
  if (f.conflicts) return m.conflicts(f.base);
  if (f.behind) return m.behind(f.base);
  if (f.github) return GITHUB_NEEDS[f.github].waiting;
  if (f.pr === "none") return m.noPr;
  if (f.pr === "closed") return m.prClosed;
  if (f.remoteAhead) return m.remoteAhead(f.branch);
  if (f.baseBusy) return m.baseBusy(f.base);
  if (f.checks === "passed") return null;
  if (f.checks === "no-command") return m.noCommand;
  if (f.checks === "unread") return m.unread;
  if (f.checks === "pr-unread") return m.prUnread;
  return f.checks === "running" ? m.running : f.checks === "failed" ? m.failed : m.pending;
}

export const mergeStateOf = (facts: FeatureMergeFacts): FeatureMergeState => {
  const blocked = featureMergeBlock(facts);
  const { seems, create, undone } = facts.pr === "reverted" && facts.revert ? facts.revert : {};
  return {
    mergeable: blocked === null,
    blocked,
    ...(facts.pr === "landed" ? { landed: true as const } : {}),
    ...(facts.byHand ? { byHand: true as const } : {}),
    ...(seems && !create && !undone ? { acceptOnly: facts.branch } : {}),
  };
};

/** Whether `card` is a feature in progress that the user accepted or could approve now: the server reads its merge. */
export const finishedFeature = (card: Card, cards: readonly Card[], config: ProjectConfig): boolean =>
  acceptedFeature(card) || featureFinishRefusal(card, card.id, cards, config) === null;

/**
 * The review screen's Approve (STORY-70): one click that accepts and merges; once accepted without the merge, Merge to
 * main again; once merged, Merged. Either button is off with the first reason that stops it: unfinished stories, then
 * the merge's own reasons in ADR 0037's order, or "Checking…" before the server's first read. A PR merged on GitHub at
 * the branch's commit, or a base that got it by hand, says so beside the button that finishes it. One the base only
 * seems to have reverted, and Create PR can't bring back, keeps Approve on, for the Accept that setting it to Done needs
 * (BUG-124); once accepted, it says so. One that is Done while its branch is still open says that. Null for a feature
 * not in progress nor merged.
 */
export function featureApprovalOf(
  card: Card,
  cards: readonly Card[],
  config: ProjectConfig,
  state: FeatureMergeState | undefined,
): FeatureApproval | null {
  const base = config.baseBranch;
  if (card.type !== "feature") return null;
  if (card.status === "done" && card.history.some((e) => e.field === "merged")) {
    return { step: "merged", ready: false, reason: null, base };
  }
  if (card.status !== "active") return null;
  if (state?.merged) return { step: "merged", ready: false, reason: state.blocked, base };
  const m = FEATURE_END_MESSAGES;
  const step = evidenceState(card).accepted ? "merge" : "approve";
  const waits = featureItemsRefusal(card.id, cards, config) ?? (step === "approve" ? uatWait(card, config) : null);
  if (waits === null && state?.acceptOnly) {
    return step === "approve"
      ? { step, ready: true, reason: null, base, note: m.approveSeems(base), acceptOnly: true }
      : { step, ready: false, reason: m.acceptedSeems(base, state.acceptOnly), base, acceptOnly: true };
  }
  const reason = waits ?? (state ? state.blocked : m.checking);
  const onPr = step === "approve" ? m.landed : m.settleLater(base);
  const button = step === "approve" ? FEATURE_END_COPY.approve : FEATURE_END_COPY.merge(base);
  const note = reason === null && state?.landed ? (state.byHand ? m.onBase(base, button) : onPr) : null;
  return { step, ready: reason === null, reason, base, ...(note ? { note } : {}) };
}

/** How many conflicting files the Dev Lead's notice names before it says how many more there are. */
export const NAMED_FILES = 3;

/** What the Dev Lead is told when the base moved on, or conflicts: merge it in, never rebase. */
export function behindMessage(branch: string, base: string, files: readonly string[]): string {
  const ask = `${base} has moved on. Merge ${base} into ${branch} with a merge commit, never a rebase, and commit it.`;
  return files.length === 0 ? ask : `${ask} These files conflict: ${namedFiles(files)}.`;
}

/** The first of `files`, and how many more there are. */
export function namedFiles(files: readonly string[]): string {
  const more = files.length - NAMED_FILES;
  const named = files.slice(0, NAMED_FILES).join(", ");
  return more > 0 ? `${named} and ${more} more` : named;
}
