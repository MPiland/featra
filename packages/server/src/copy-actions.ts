/**
 * What the user can do with a stale copy (ADR 0016): apply its edit to the owner's card, or discard it. Both run in
 * the card lane, rescan first and act only on a copy that is still stale. Apply works out the owner's new card before
 * writing anything, so a refusal leaves every file as it was; then it writes the owner atomically, puts the stale copy
 * back as git has it, and scans again so watchers hear the change. Git has the copy ready before the owner is written,
 * so the copy follows at once and is never missing (BUG-95). A copy edited since the scan is left, and said; so is one
 * that couldn't be put back once the owner had its edit.
 */
import {
  applyCopyEdit,
  copyKey,
  locationLabel,
  parseCard,
  sameLocation,
  serializeCard,
  toIso,
  type Card,
  type CopyActionResult,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { fileIn, writeAtomic, type AtomicIo } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { onDisk } from "./checkout-files.ts";
import { locationKey } from "./collect.ts";
import { LOOK_MESSAGES } from "./feature-look.ts";
import { plainError } from "./plain-error.ts";
import type { RepoGit } from "./repo-git.ts";
import type { Scan } from "./work-scan.ts";

export interface CopyActionDeps {
  git: RepoGit;
  /** Scans a folder; the server passes the watches' scan, so one scan before and one after also push (BUG-6). */
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  /** The lane every card write goes through; the server shares one (BUG-24). */
  lane?: CardLane;
  /** The host's log: the system's own words behind a copy that couldn't be changed. */
  log?: (message: string) => void;
  /** The disk under the owner's atomic write, for tests to watch it. */
  io?: AtomicIo;
}

function findStale(scan: Scan | null, key: string) {
  const stale = scan?.resolution.stale.find((s) => copyKey(s.location, s.path) === key);
  if (!scan || !stale) return null;
  const copy = scan.collected.copies.find((c) => sameLocation(c.location, stale.location) && c.path === stale.path);
  const root = scan.collected.roots.get(locationKey(stale.location));
  return copy?.card && root ? { scan, stale, copy: { ...copy, card: copy.card }, root } : null;
}

const GONE: CopyActionResult = { ok: false, error: "That copy has no changes now." };
const UNREAD: CopyActionResult = { ok: false, error: "The owner's copy can't be read. Fix it first." };
const NOT_BACK: CopyActionResult = {
  ok: false,
  applied: true,
  error: "The edit was applied, but the old copy couldn't be put back.",
};

export function createCopyActions(deps: CopyActionDeps) {
  const { git, scan: scanDir, read = scanDir, now, lane = createCardLane(), log, io } = deps;

  /** Why `what` failed for the copy of `id`, for the user; the system's own words go to the log. */
  function why(what: string, id: string, err: unknown): string {
    const { message, detail } = plainError(err);
    if (detail) log?.(`${what} the copy of ${id}: ${detail}`);
    return message;
  }

  /** Puts the stale copy back as git has it, after `first`, unless it was edited since the scan. */
  const restore = (
    { scan, root, stale, copy }: NonNullable<ReturnType<typeof findStale>>,
    first?: () => Promise<void>,
  ) =>
    git.restore(root, stale.path, scan.collected.headTexts.get(copyKey(stale.location, stale.path)) != null, {
      first,
      look: async () => {
        if ((await onDisk(fileIn(root, stale.path))) !== copy.text) throw new ApiError(LOOK_MESSAGES.changed);
      },
    });

  async function apply(dir: string, key: string): Promise<CopyActionResult> {
    const found = findStale(await read(dir), key);
    if (!found) return GONE;
    const { scan, stale, copy } = found;
    const ownerRoot = scan.collected.roots.get(locationKey(stale.owner));
    if (!ownerRoot) {
      return {
        ok: false,
        error: `The owner, ${locationLabel(stale.owner)}, isn't open in the project. Switch the project to it first.`,
      };
    }
    const ownerCopy = scan.resolution.cards.find(
      (c) => c.card.id === stale.cardId && sameLocation(c.shownFrom, stale.owner),
    );
    // An owner file that can't be read may be mid-write (BUG-24): writing over it would lose that write. One whose
    // worktree has lost its cards would be written into a folder on its way out (BUG-157).
    if (scan.shown.cards.some((c) => c.card.id === stale.cardId && c.ownerUnread)) return UNREAD;
    let base: Card | null = null;
    const committed = scan.collected.headTexts.get(key);
    try {
      if (committed != null) base = parseCard(committed, stale.path);
    } catch {
      base = null;
    }
    const result = applyCopyEdit(base, copy.card, ownerCopy?.card ?? null, "user", toIso(now()));
    if (!result.ok) return result;
    let applied = false;
    try {
      const owner = fileIn(ownerRoot, ownerCopy?.path ?? stale.path);
      await restore(found, async () => {
        await writeAtomic(owner, serializeCard(result.card), io);
        applied = true;
      });
    } catch (err) {
      if (!applied) return { ok: false, error: `Can't apply the copy: ${why("Can't apply", stale.cardId, err)}` };
      why("Can't put back", stale.cardId, err);
      await scanDir(dir);
      return NOT_BACK;
    }
    await scanDir(dir);
    return { ok: true };
  }

  async function discard(dir: string, key: string): Promise<CopyActionResult> {
    const found = findStale(await read(dir), key);
    if (!found) return GONE;
    try {
      await restore(found);
    } catch (err) {
      return { ok: false, error: `Can't discard the copy: ${why("Can't discard", found.stale.cardId, err)}` };
    }
    await scanDir(dir);
    return { ok: true };
  }

  return {
    apply: (dir: string, key: string) => lane.exclusive(() => apply(dir, key)),
    discard: (dir: string, key: string) => lane.exclusive(() => discard(dir, key)),
  };
}

export type CopyActions = ReturnType<typeof createCopyActions>;
