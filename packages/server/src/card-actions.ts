/**
 * The card pane's reads and writes (ADR 0017). A card is read from its owner copy, as the Work list resolved it, and
 * an edit is written to that copy only: never to a stale copy, and never to a location that isn't checked out. The
 * edit itself is work-format's `applyCardEdit`; the write is atomic (a temporary file, then a rename).
 */
import { join } from "node:path";
import {
  applyCardEdit,
  buildCardView,
  sameLocation,
  serializeCard,
  toIso,
  type CardEdit,
  type CardChecks,
  type CardPr,
  type CardEditContext,
  type CardUpdateResult,
  type CardView,
} from "@featra/work-format";
import { writeAtomic } from "./atomic-write.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { locationKey } from "./collect.ts";
import { folderMissing } from "./folder-missing.ts";
import { plainError } from "./plain-error.ts";
import type { Scan } from "./work-scan.ts";

export { writeAtomic, type AtomicIo } from "./atomic-write.ts";

export interface CardActionDeps {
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

const contextOf = (scan: Scan): CardEditContext => ({
  config: scan.collected.config,
  cards: scan.resolution.cards.map((c) => c.card),
});

/**
 * Card `id` as `scan` shows it, and the folder its owner's copy is written in: null when the owner isn't checked out,
 * or when the copy shown isn't the owner's (none, or one that can't be read: BUG-24). A writer that wrote the shown
 * copy there would put a stale card over the owner's (ADR 0002).
 */
export function ownedIn(scan: Scan | null, id: string) {
  const owned = scan?.resolution.cards.find((c) => c.card.id === id);
  if (!scan || !owned) return null;
  const own = sameLocation(owned.shownFrom, owned.owner);
  return { owned, root: own ? (scan.collected.roots.get(locationKey(owned.owner)) ?? null) : null };
}

/** What the user is told of card `id` when its owner's folder is missing (BUG-102); null when it isn't. */
export function awayFor(scan: Scan | null, id: string): string | null {
  const folder = scan?.away.get(id);
  return folder === undefined ? null : folderMissing(folder);
}

/** The pane's view of card `id` in `scan`, or null when there is no such card. */
export function cardViewIn(scan: Scan | null, id: string, checks?: CardChecks, prState?: CardPr): CardView | null {
  const found = ownedIn(scan, id);
  return scan && found ? buildCardView(found.owned, found.root !== null, contextOf(scan), checks, prState) : null;
}

export const fileIn = (root: string, path: string) => join(root, ...path.split("/"));

export function createCardActions({
  scan: scanDir,
  read = scanDir,
  now,
  log,
  lane = createCardLane(),
  checks,
  prState,
}: CardActionDeps) {
  const viewOf = (scan: Scan | null, dir: string, id: string) =>
    cardViewIn(scan, id, checks?.(dir, id), prState?.(dir, id));
  async function apply(dir: string, id: string, edit: CardEdit): Promise<CardUpdateResult> {
    const scan = await read(dir);
    const found = ownedIn(scan, id);
    const view = viewOf(scan, dir, id);
    const away = awayFor(scan, id);
    if (!scan || !found || !view) return { ok: false, error: away ?? "That card is gone.", view: null };
    if (view.readOnly || !found.root) return { ok: false, error: away ?? view.readOnly ?? "Can't edit it here.", view };
    const result = applyCardEdit(found.owned.card, edit, contextOf(scan), "user", toIso(now()));
    if (!result.ok) return { ...result, view };
    if (result.card === found.owned.card) return { ok: true, view };
    try {
      await writeAtomic(fileIn(found.root, found.owned.path), serializeCard(result.card));
    } catch (err) {
      const { message, detail } = plainError(err);
      if (detail) log?.(`${id} couldn't be saved: ${detail}`);
      return { ok: false, error: `Can't save the card: ${message}`, view };
    }
    const then = await scanDir(dir);
    // Saved, but the project can't be read just now (BUG-115): the card as it was written.
    const written = { ...found.owned, card: result.card };
    const after = then
      ? viewOf(then, dir, id)
      : buildCardView(written, true, contextOf(scan), checks?.(dir, id), prState?.(dir, id));
    return after ? { ok: true, view: after } : { ok: false, error: "That card is gone.", view: null };
  }

  return {
    /** Applies `edit` to the owner's copy of `id`, read fresh; answers with the view as it is after. */
    update: (dir: string, id: string, edit: CardEdit): Promise<CardUpdateResult> =>
      lane.exclusive(() => apply(dir, id, edit)),
  };
}

export type CardActions = ReturnType<typeof createCardActions>;
