/**
 * The Inbox's knowledge to review (STORY-99, ADR 0067). A merged story's (or a done bug's, STORY-100) changes that wait
 * on its card are one Inbox item, read from each open project's scan, so it holds across a restart and outlives the
 * story's branch: a merged story's card is on the branch it merged into, never its own, even while a worktree kept
 * after the merge still holds a copy (`landedOf`). Approve writes the changes the review keeps, change by change (work-format's `approveHandIn`),
 * with the card, as one commit on that branch, made by plumbing as Accept's knowledge commit is (STORY-98): a checkout
 * that has the branch is fast-forwarded, which git refuses when one of those files has changes there. The card is read
 * at the branch's tip and must be the one the Inbox listed; a copy of it with changes not committed, where the branch
 * is checked out, is refused by name rather than lost. Dismiss drops them all, in a commit of the card alone. Both run
 * in the card lane; Approve then says, outside it, how far that left the branch ahead of GitHub. Dismiss writes no
 * knowledge, so it doesn't ask GitHub.
 */
import { randomBytes } from "node:crypto";
import {
  appliedIds,
  approveHandIn,
  dismissedHandIn,
  handInOf,
  knowledgeItemOf,
  parseCard,
  serializeCard,
  withHandIn,
  KNOWLEDGE_INBOX_MESSAGES as MESSAGES,
  type Card,
  type KnowledgeApproveResult,
  type KnowledgeItem,
  type OwnedCard,
  type ProjectConfig,
  type StoredHandIn,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { awayFor, ownedIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import type { runGit } from "./git-run.ts";
import { cardTip, joinedCard, keptAfterMerge, writeKept, type CardTip } from "./kept-folder.ts";
import { sessionOf, landedOf } from "./knowledge-branch.ts";
import { readKnowledge } from "./knowledge-copy.ts";
import { createMergeGit } from "./merge-git.ts";
import { aheadNote } from "./merge-settle.ts";
import { watchProjects } from "./project-watch.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

/** The commit messages of Approve and Dismiss. */
export const approvedMessage = (id: string) => `${id}: knowledge approved`;
export const dismissedMessage = (id: string) => `${id}: knowledge dismissed`;

export interface KnowledgeInboxDeps {
  scan: WorkWatches["scan"];
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: WorkWatches["read"];
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  now: () => Date;
  log: (message: string) => void;
  lane?: CardLane;
  newId?: () => string;
  /** How a card reaches a story's own folder. Default: atomically. */
  write?: (file: string, text: string) => Promise<void>;
  gitCommand?: string;
  /** The platform's git, which a test may stand in for. */
  gitRun?: typeof runGit;
}

/**
 * The Inbox item of `owned`, project `dir`'s card, or null: a merged story's waiting changes, on the branch it merged
 * into, though a kept worktree still owns its card (`landedOf`), or a done bug's (STORY-100). One a worktree owns that
 * hasn't merged isn't one yet.
 */
function itemOf(dir: string, owned: OwnedCard, config: ProjectConfig) {
  const landed = landedOf(owned);
  return landed ? knowledgeItemOf(dir, landed.card, config) : null;
}

/** The knowledge items of `scan`, project `dir`'s, in the order its cards are. */
function itemsOf(dir: string, scan: Scan | null): KnowledgeItem[] {
  if (!scan) return [];
  return scan.resolution.cards.flatMap((owned) => itemOf(dir, owned, scan.collected.config) ?? []);
}

/** Card `id`'s waiting knowledge as its branch has it now: where it is, the card there, and a copy to plan on. */
interface Waiting extends CardTip {
  dir: string;
  card: Card;
  /** The card's file in the folder kept after the merge, which the scan still reads (BUG-136); null when there is none. */
  kept: string | null;
  /** The hand-in the Inbox listed, when that folder couldn't be written after a review that its branch has already. */
  before: StoredHandIn | null;
}

export function createKnowledgeInbox(deps: KnowledgeInboxDeps) {
  const { scan: scanDir, read: readDir = scanDir, observe, allowed, now, log, lane = createCardLane() } = deps;
  const write = deps.write ?? writeAtomic;
  const newId = deps.newId ?? (() => randomBytes(4).toString("hex"));
  const git = createMergeGit(deps.gitCommand, deps.gitRun);
  const items = new Map<string, KnowledgeItem[]>();
  const listeners = new Set<(items: KnowledgeItem[]) => void>();

  const all = (): KnowledgeItem[] =>
    [...items.values()].flat().toSorted((a, b) => a.since.localeCompare(b.since) || a.card.localeCompare(b.card));
  const tell = () => {
    const current = all();
    for (const listener of listeners) listener(current);
  };

  function seen(dir: string, next: KnowledgeItem[]) {
    const before = JSON.stringify(items.get(dir) ?? []);
    if (next.length) items.set(dir, next);
    else items.delete(dir);
    if (JSON.stringify(next) !== before) tell();
  }

  async function watchProject(dir: string): Promise<() => void> {
    const { value, stop } = await observe(
      dir,
      (scan) => itemsOf(dir, scan),
      (next) => seen(dir, next),
    );
    seen(dir, value);
    return () => {
      stop();
      if (items.delete(dir)) tell();
    };
  }

  const projects = watchProjects(allowed, watchProject, log, "Knowledge inbox");

  /**
   * Card `id`'s waiting knowledge, read fresh from the tip of the branch its card is on. Throws when none waits there as
   * the Inbox lists it, or when the card has changes not committed where that branch is checked out, which a commit on
   * the branch would leave behind or refuse. A card whose folder outlived the merge is that folder's joined with the
   * branch's, so what only one of them has stays.
   */
  async function waiting(dir: string, id: string): Promise<Waiting> {
    const scan = await readDir(dir);
    const found = ownedIn(scan, id);
    const landed = found ? landedOf(found.owned) : null;
    if (!scan || !landed || !itemOf(dir, landed, scan.collected.config)) {
      throw new ApiError(awayFor(scan, id) ?? MESSAGES.gone(id));
    }
    const at = await cardTip(git, scan, landed, MESSAGES);
    const kept = found && keptAfterMerge(found);
    const card = kept ? await joinedCard(git, at, landed.card, MESSAGES) : parseCard(at.text);
    const same = JSON.stringify(handInOf(card)) === JSON.stringify(handInOf(landed.card));
    if (kept) return { ...at, dir, card, kept: kept.file, before: same ? null : handInOf(landed.card) };
    if (!same || !knowledgeItemOf(dir, card, scan.collected.config)) throw new ApiError(MESSAGES.gone(id));
    return { ...at, dir, card, kept: null, before: null };
  }

  /**
   * Commits the card, as `next`, and `files` on the branch `at` was read from; throws when git refused it. A kept
   * worktree's copy of the card, which the scan reads, is written the same, as settle wrote the merged card there. When
   * that fails, the same review again finishes it from the branch's card.
   */
  async function commit(at: Waiting, next: Card, message: string, files: { path: string; text: string }[]) {
    const input = { path: at.path, text: serializeCard(next), message, files };
    const done = await git.commitCardOn(at.top, at.branch, input, { parent: at.tip });
    if (done === "missing") throw new ApiError(MESSAGES.noBranch(at.branch));
    if (done !== "made" && done !== "same") throw new ApiError(MESSAGES.busy(at.branch));
    if (at.kept !== null) await writeKept(at.kept, input.text, MESSAGES.savedInFeature(next.id), write);
  }

  return {
    /**
     * Writes the waiting changes of card `id` that `review` keeps, as reworded, onto the branch its card is on. Refused
     * whole when the review is stale or a rewording breaks the rules; else a change that no longer fits waits on with
     * why, and the rest are written.
     */
    async approve(dir: string, id: string, review: unknown): Promise<KnowledgeApproveResult> {
      const outcome = await lane.exclusive(async () => {
        const at = await waiting(dir, id);
        const stored = handInOf(at.card);
        if (!stored) throw new ApiError(MESSAGES.gone(id));
        if (at.before !== null) {
          await commit(at, at.card, approvedMessage(id), []);
          const reviewed = new Set(at.before.pending.map((c) => c.id));
          return { written: stored.written.filter((c) => reviewed.has(c.id)).length, unfit: stored.pending.length, at };
        }
        const read = await readKnowledge(at.copy);
        const approved = approveHandIn(stored, review, read.files, {
          card: id,
          date: now().toISOString().slice(0, 10),
          session: sessionOf(stored, "Reviewed"),
          newId,
          adrs: read.adrs,
          adrIndex: read.index,
          applied: appliedIds(stored),
        });
        if (!approved.ok) throw new ApiError(approved.error);
        const { texts, written, unfit } = approved.value;
        const files = Object.entries(texts).map(([path, text]) => ({ path: read.place(path).path, text }));
        for (const file of files) await at.copy.guard?.(file.path);
        await commit(at, withHandIn(at.card, approved.value.stored), approvedMessage(id), files);
        return { written, unfit, at };
      });
      await scanDir(dir).catch(() => null);
      // How far that left the branch ahead of GitHub, as Merge says it: a fetch, so outside the lane.
      const { written, unfit, at } = outcome;
      const note = await aheadNote(git, at.dir, at.top, at.branch, deps.gitCommand).catch(() => null);
      return note === null ? { written, unfit } : { written, unfit, note };
    },

    /** Drops every change waiting on card `id`, writing none. */
    async dismiss(dir: string, id: string): Promise<null> {
      await lane.exclusive(async () => {
        const at = await waiting(dir, id);
        const stored = handInOf(at.card);
        if (!stored) throw new ApiError(MESSAGES.gone(id));
        await commit(at, withHandIn(at.card, dismissedHandIn(stored)), dismissedMessage(id), []);
      });
      await scanDir(dir).catch(() => null);
      return null;
    },

    /** The knowledge items across the open projects now, and each change to `listener` until `stop`. */
    watch(listener: (items: KnowledgeItem[]) => void): { items: KnowledgeItem[]; stop: () => void } {
      listeners.add(listener);
      return { items: all(), stop: () => listeners.delete(listener) };
    },

    /** Waits for the watches still starting. */
    idle: () => projects.ready(),

    close() {
      projects.close();
      listeners.clear();
    },
  };
}

export type KnowledgeInbox = ReturnType<typeof createKnowledgeInbox>;
