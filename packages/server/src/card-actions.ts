/**
 * The card pane's reads and writes (ADR 0017). A card is read from its owner copy, as the Work list resolved it, and
 * an edit is written to that copy only: never to a stale copy, and never to a location that isn't checked out. The
 * edit itself is work-format's `applyCardEdit`; the write is atomic (a temporary file, then a rename). One move goes to
 * the feature's branch: a merged story's or a bug's on to Acceptance or Done (BUG-136, BUG-146, merged-move.ts).
 */
import {
  applyCardEdit,
  buildCardView,
  movesMergedOn,
  nextMove,
  serializeCard,
  settledMove,
  toIso,
  type Card,
  type CardEdit,
  type CardChecks,
  type CardPr,
  type CardEditContext,
  type CardUpdateResult,
  type CardView,
} from "@featra/work-format";
import { writeAtomic } from "./atomic-write.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { ApiError } from "./api-error.ts";
import { createMergedMove, type MergedMoveDeps } from "./merged-move.ts";
import { awayFor, fileIn, ownedIn, rootOf, type Found } from "./owned-card.ts";
import { plainError } from "./plain-error.ts";
import type { Scan } from "./work-scan.ts";

export { writeAtomic, type AtomicIo } from "./atomic-write.ts";
export { awayFor, fileIn, ownedIn } from "./owned-card.ts";

export interface CardActionDeps extends Omit<MergedMoveDeps, "now"> {
  /**
   * Scans a folder after the write, and before the edit too without `read`. The server passes the watches' scan, so the scan
   * after also pushes to every watcher, and neither runs git unless git changed (BUG-6).
   */
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an edit decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  /** The host's log: the system's own words behind a save that failed (BUG-103). */
  log?: (message: string) => void;
  /** The lane every card write goes through, shared with the draft writer so a draft and an edit never interleave. */
  lane?: CardLane;
  /** What the server knows of a story's checks on this computer (STORY-56), for the view. */
  checks?: (dir: string, id: string) => CardChecks | undefined;
  /** What the server knows of a story's PR (STORY-11), for the view. */
  prState?: (dir: string, id: string) => CardPr | undefined;
}

const contextOf = (scan: Scan, { cards } = scan.resolution): CardEditContext => ({
  config: scan.collected.config,
  cards: cards.map((c) => c.card),
});

/**
 * The pane's view of card `id` in `scan`, or null when there is no such card. That of a worktree that has lost its cards
 * is only shown, and says so: it names the folder and what to do about it (BUG-157).
 */
export function cardViewIn(scan: Scan | null, id: string, checks?: CardChecks, prState?: CardPr): CardView | null {
  const owned = scan?.shown.cards.find((c) => c.card.id === id);
  if (!scan || !owned) return null;
  // What a card offers goes by the cards Featra acts on; what an unread one only says, by those the user sees.
  const context = contextOf(scan, owned.ownerUnread ? scan.shown : scan.resolution);
  const view = buildCardView(owned, rootOf(scan, owned) !== null, context, checks, prState);
  return owned.lost ? { ...view, readOnly: awayFor(scan, id) ?? view.readOnly } : view;
}

/**
 * The stage `edit` takes `card` to, when it moves a merged story on to Acceptance or Done (BUG-136), or is what the user
 * does next with one still before its review (BUG-148) or with a bug (BUG-146); null otherwise.
 */
function goesOnTo(card: Card, edit: CardEdit, { collected: { config } }: Scan): string | null {
  if (edit.field !== "status") return null;
  const next = nextMove(card, config);
  const isNext = next !== null && next.do !== "clear" && next.stage === edit.to;
  return isNext || movesMergedOn(card, edit.to, config) ? edit.to : null;
}

export function createCardActions({
  scan: scanDir,
  read = scanDir,
  now,
  log,
  lane = createCardLane(),
  checks,
  prState,
  ...moveDeps
}: CardActionDeps) {
  const merged = createMergedMove({ now, ...moveDeps });
  const viewOf = (scan: Scan | null, dir: string, id: string) =>
    cardViewIn(scan, id, checks?.(dir, id), prState?.(dir, id));

  /** `edit` of `card`; one moved on to Acceptance that lacks nothing for Done is Done with it (BUG-136). */
  function edited(card: Card, edit: CardEdit, scan: Scan) {
    const at = toIso(now());
    const result = applyCardEdit(card, edit, contextOf(scan), "user", at);
    return result.ok && goesOnTo(card, edit, scan) !== null
      ? { ...result, card: settledMove(result.card, card.status, scan.collected.config, at) }
      : result;
  }

  async function apply(dir: string, id: string, edit: CardEdit): Promise<CardUpdateResult> {
    const scan = await read(dir);
    const found = ownedIn(scan, id);
    const view = viewOf(scan, dir, id);
    const away = awayFor(scan, id);
    if (!scan || !found || !view) return { ok: false, error: away ?? "That card is gone.", view: null };
    const to = goesOnTo(found.owned.card, edit, scan);
    if (away === null && to !== null && merged.onBranch(scan, found, to)) {
      return move(dir, scan, found, { edit, to }, view);
    }
    if (view.readOnly || !found.root) return { ok: false, error: away ?? view.readOnly ?? "Can't edit it here.", view };
    const result = edited(found.owned.card, edit, scan);
    if (!result.ok) return { ...result, view };
    if (result.card === found.owned.card) return { ok: true, view };
    try {
      await writeAtomic(fileIn(found.root, found.owned.path), serializeCard(result.card));
    } catch (err) {
      const { message, detail } = plainError(err);
      if (detail) log?.(`${id} couldn't be saved: ${detail}`);
      return { ok: false, error: `Can't save the card: ${message}`, view };
    }
    return saved(dir, scan, found, result.card);
  }

  /** The view once `card` is written. */
  async function saved(dir: string, scan: Scan, found: Found, card: Card): Promise<CardUpdateResult> {
    const then = await scanDir(dir);
    // Saved, but the project can't be read just now (BUG-115): the card as it was written.
    const written = { ...found.owned, card };
    const after = then
      ? viewOf(then, dir, card.id)
      : buildCardView(written, found.root !== null, contextOf(scan), checks?.(dir, card.id), prState?.(dir, card.id));
    return after ? { ok: true, view: after } : { ok: false, error: "That card is gone.", view: null };
  }

  /** Moves a merged story or bug on to `to` by `edit`, on its feature's branch. */
  async function move(
    dir: string,
    scan: Scan,
    found: Found,
    { edit, to }: { edit: CardEdit; to: string },
    view: CardView,
  ): Promise<CardUpdateResult> {
    try {
      const card = await merged.move(scan, found, to, (from) => {
        const result = edited(from, edit, scan);
        if (!result.ok) throw new ApiError(result.error);
        return result.card;
      });
      return await saved(dir, scan, found, card);
    } catch (err) {
      const { message, detail } = plainError(err);
      if (detail) log?.(`${found.owned.card.id} couldn't be moved: ${detail}`);
      return { ok: false, error: message, view };
    }
  }

  return {
    /** Applies `edit` to the owner's copy of `id`, read fresh; answers with the view as it is after. */
    update: (dir: string, id: string, edit: CardEdit): Promise<CardUpdateResult> =>
      lane.exclusive(() => apply(dir, id, edit)),
  };
}

export type CardActions = ReturnType<typeof createCardActions>;
