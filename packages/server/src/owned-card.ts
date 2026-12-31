/** Where a card's owner copy is, as a scan resolved it (ADR 0002): what every reader and writer of one card starts from. */
import { join } from "node:path";
import { sameLocation } from "@featra/work-format";
import { locationKey } from "./collect.ts";
import { folderMissing } from "./folder-missing.ts";
import type { Scan } from "./work-scan.ts";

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
  return !scan || folder === undefined ? null : folderMissing(folder, scan.collected.paths.top);
}

export type Found = NonNullable<ReturnType<typeof ownedIn>>;

/** The file at `path`, as a card's path is kept, in the folder `root`. */
export const fileIn = (root: string, path: string) => join(root, ...path.split("/"));
