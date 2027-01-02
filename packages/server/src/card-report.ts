/**
 * An agent's report on a card (STORY-10): the same owner-copy write as the card pane's (ADR 0017), by `session:<chat>`.
 * The rules (who may, what, and what each change looks like) are work-format's `applyReport`; this reads the owner's
 * copy, checks that each evidence file it links is really there and small, and writes. Nothing is committed: the
 * agent commits the card and its evidence with its work. A report that moves a story to review has Featra attach its
 * screenshots (STORY-25) before the agent is answered, so they are there to commit with the card.
 */
import {
  applyReport,
  checksApply,
  DESIGN_REVIEW_ERRORS,
  REPORT_CARD_GONE,
  designReviewOn,
  draftAuthor,
  mergedNext,
  openDesignReview,
  reportAuthError,
  reportStageError,
  serializeCard,
  stageCeiling,
  toIso,
  type Card,
  type ProjectConfig,
  type ReportInput,
  type MergedNext,
  type Reporter,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { cardViewIn, fileIn, ownedIn, writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { evidenceOnDisk } from "./evidence-disk.ts";
import { waitFor } from "./owned-card.ts";
import { plainError } from "./plain-error.ts";
import { samePath } from "./same-path.ts";
import type { DesignReviews } from "./design-reviews.ts";
import type { ProofCapture } from "./proof-capture.ts";
import type { Scan } from "./work-scan.ts";

export const REPORT_MESSAGES = {
  noOwn: "Say which card to update, as `card`.",
  gone: REPORT_CARD_GONE,
  /** The agent's words: the user's own "Check out ..." is for the card pane, which an agent can't act on. */
  noCopy: (id: string) => `${id} has no working copy yet. Start it with spawn_session.`,
  /** On a merged story (BUG-136): its move on is the user's, with or without its folder. */
  mergedInReview: (id: string, next: MergedNext) =>
    `${id} is already merged. Ask the user to ${next.do === "clear" ? "clear its design review" : `move it to ${next.stage}`} on its card.`,
  /** Not the command that has git forget the worktree, as the user is given: that is theirs to decide (BUG-102). */
  folderMissing: (id: string, folder: string) => `${id}'s folder ${folder} is missing. Ask the user to bring it back.`,
  worktreeGone: (id: string) => `${id}'s worktree is gone, so this session can no longer update it.`,
  missing: (path: string) => `${path} isn't there: write the file in your worktree first.`,
  notFile: (path: string) => `${path} isn't a plain file.`,
  outside: (path: string) => `${path} resolves outside the evidence folder: link a real file inside it.`,
  tooBig: (path: string) => `${path} is over 1 MB: keep evidence small, one screenshot per criterion at most.`,
  saveFailed: (why: string) => `Can't save the card: ${why}`,
} as const;

export interface CardReportDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan a report decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  /** The lane every card write goes through, shared with the card pane's edits and the drafts. */
  lane?: CardLane;
  /** The chats a story's sessions nest under, which spawned them (so lead them). None when not given. */
  leads?: (dir: string, story: string) => readonly string[];
  /** Attaches a story's screenshots once a report moves it to review (STORY-25). None when not given. */
  proof?: Pick<ProofCapture, "attach">;
  /** The design review of a story's screenshots (STORY-73): delivers the Dev Lead's findings, tells it a story waits. */
  review?: Pick<DesignReviews, "ready" | "deliver" | "waiting">;
}

/** The Dev Lead's design findings a report carries, or null. */
const findingsOf = (input: ReportInput): string | null =>
  input.designReview !== undefined && "findings" in input.designReview ? input.designReview.findings : null;

/**
 * The card a call from the chat `who` (working in `cwd`) reports on, `card` or else its own story: refused unless the
 * chat may report on it, a story session through its own worktree. Shared by `update_card` and `hand_in_knowledge`
 * (STORY-97), so both answer to the same rules.
 */
export async function reportCard(
  { scan: scanDir, leads }: Pick<CardReportDeps, "scan" | "leads">,
  dir: string,
  who: Reporter,
  card: string | undefined,
  cwd: string | undefined,
) {
  const id = card ?? who.story;
  if (id === null) throw new ApiError(REPORT_MESSAGES.noOwn);
  const scan = await scanDir(dir);
  const denied = reportAuthError(
    { ...who, leads: (story) => leads?.(dir, story) ?? [] },
    id,
    scan?.resolution.cards.map((c) => c.card) ?? [],
  );
  // The card mostly isn't shown while its own copy is away, so whose it is can't be told: this is said then too (BUG-107).
  const wait = waitFor(scan, id);
  if (wait && (denied === null || denied === REPORT_MESSAGES.gone)) {
    const away = scan?.away.get(id);
    throw new ApiError(away === undefined ? wait.forAgent : REPORT_MESSAGES.folderMissing(id, away));
  }
  if (denied !== null) throw new ApiError(denied);
  const found = ownedIn(scan, id);
  if (!scan || !found) throw new ApiError(REPORT_MESSAGES.gone);
  const view = cardViewIn(scan, id);
  // A story session writes through its own worktree: once that is gone (the card is owned elsewhere), it is refused.
  if (who.story !== null && (!found.root || cwd === undefined || !samePath(found.root, cwd))) {
    throw new ApiError(REPORT_MESSAGES.worktreeGone(id));
  }
  return { id, scan, found, view };
}

/**
 * The card a call reports on and the working copy it writes through (`reportCard`'s rules): refused when the card has
 * no copy of its own checked out.
 */
export async function reportTarget(
  deps: Pick<CardReportDeps, "scan" | "leads">,
  dir: string,
  who: Reporter,
  card: string | undefined,
  cwd: string | undefined,
) {
  const { id, scan, found, view } = await reportCard(deps, dir, who, card, cwd);
  if (view?.readOnly || !found.root) {
    // A bug's next step is on its card too, but nothing merged it.
    const next = found.root || found.owned.card.type !== "story" ? undefined : view?.mergedNext;
    throw new ApiError(next ? REPORT_MESSAGES.mergedInReview(id, next) : REPORT_MESSAGES.noCopy(id));
  }
  return { id, scan, found, root: found.root };
}

/** Why the report `input` can't be made on `card`, or null: a merged story's move on, and its design review, are the user's. */
function mergedRefusal(card: Card, input: ReportInput, config: ProjectConfig): string | null {
  const next = card.status === stageCeiling(config) ? null : mergedNext(card, config);
  if (next === null) return null;
  const to = input.stage?.trim() ?? card.status;
  // A move back, or past Acceptance, is refused by the usual rules.
  const moves = to.toLowerCase() !== card.status.toLowerCase() && reportStageError(card, to, config) === null;
  const clears = openDesignReview(card, config) && input.designReview !== undefined && "clear" in input.designReview;
  return moves || clears ? REPORT_MESSAGES.mergedInReview(card.id, next) : null;
}

/** Whether a report says the design findings are fixed: the pages are captured again. */
const fixedIn = (input: ReportInput): boolean => input.designReview !== undefined && "fixed" in input.designReview;

/** The key of card `id` of project `dir`. */
const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

export function createCardReport({
  scan: scanDir,
  read = scanDir,
  now,
  lane = createCardLane(),
  leads,
  proof,
  review: design,
}: CardReportDeps) {
  /**
   * The stories whose screenshots are being captured, by dir and id, with how many captures run: their move to review
   * is written, but the screenshots aren't attached yet, so nothing can tell they wait for their design review.
   */
  const capturing = new Map<string, number>();

  async function report(
    dir: string,
    who: Reporter,
    label: string,
    input: ReportInput,
    cwd: string | undefined,
  ): Promise<{ card: string; changes: string[]; capture: boolean }> {
    const { id, scan, found, root } = await reportTarget({ scan: read, leads }, dir, who, input.card, cwd);
    const { config } = scan.collected;
    const theirs = mergedRefusal(found.owned.card, input, config);
    if (theirs !== null) throw new ApiError(theirs);
    // The Dev Lead that reviews is the chat the story's session nests under, which started it: not any other chat.
    const lead = who.story === null && (leads?.(dir, id) ?? []).includes(who.chat);
    if (capturing.has(keyOf(dir, id)) && input.stage === stageCeiling(config) && designReviewOn(config)) {
      throw new ApiError(DESIGN_REVIEW_ERRORS.capturing(id));
    }
    const result = applyReport(found.owned.card, input, { config, lead }, draftAuthor(who.chat), toIso(now()), label);
    if (!result.ok) throw new ApiError(result.error);
    for (const link of result.links) {
      const disk = await evidenceOnDisk(root, link);
      if (!disk.ok) throw new ApiError(REPORT_MESSAGES[disk.problem](link));
    }
    if (result.changes.length === 0) return { card: id, changes: [], capture: false };
    // The findings go to the story's session last before they are recorded: once every check has passed, so findings
    // the session got are on the card; a session that can't take them refuses the report.
    const findings = findingsOf(input);
    if (findings !== null && design) await design.deliver(dir, id, who.chat, findings);
    try {
      await writeAtomic(fileIn(root, found.owned.path), serializeCard(result.card));
    } catch (err) {
      const why = plainError(err);
      throw new ApiError(REPORT_MESSAGES.saveFailed(why.message), why.detail);
    }
    // Scans again, so every watcher sees the change at once.
    await scanDir(dir);
    // A move to review, or a fix, has its pages captured: marked here, in the lane, so no report gets between.
    const capture =
      (fixedIn(input) || (!checksApply(found.owned.card, config) && checksApply(result.card, config))) && !!proof;
    if (capture) capturing.set(keyOf(dir, id), (capturing.get(keyOf(dir, id)) ?? 0) + 1);
    return { card: id, changes: result.changes, capture };
  }

  return {
    /**
     * Applies `input` to the owner's copy of the card as the chat `who` (labelled `label` in its notes, working in
     * `cwd`); the card it changed and what changed.
     */
    async report(dir: string, who: Reporter, label: string, input: ReportInput, cwd?: string) {
      const id = input.card ?? who.story;
      // Opening the story's session can be slow, so it is done before the lane.
      // Only for the Dev Lead that reviews: any other chat's findings are refused by the rules, in the lane.
      const reviews = id !== null && who.story === null && (leads?.(dir, id) ?? []).includes(who.chat);
      if (findingsOf(input) !== null && design && reviews) await design.ready(dir, id, who.chat);
      const { card, changes, capture } = await lane.exclusive(() => report(dir, who, label, input, cwd));
      if (!capture || !proof) return { card, changes };
      // Outside the lane: starting a dev server and capturing pages takes a while, and other cards go on meanwhile. A
      // fix is shown in new screenshots too, and the Dev Lead reviews them again.
      const key = keyOf(dir, card);
      let attached: string[];
      try {
        attached = await proof.attach(dir, card);
      } finally {
        const left = (capturing.get(key) ?? 1) - 1;
        if (left > 0) capturing.set(key, left);
        else capturing.delete(key);
      }
      if (design) await design.waiting(dir, card);
      return { card, changes: [...changes, ...attached] };
    },
  };
}

export type CardReport = ReturnType<typeof createCardReport>;
