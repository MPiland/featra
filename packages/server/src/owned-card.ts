/** Where a card's owner copy is, as a scan resolved it (ADR 0002): what every reader and writer of one card starts from. */
import { join } from "node:path";
import { sameLocation, type OwnedCard } from "@featra/work-format";
import { locationKey } from "./collect.ts";
import { filesMissing, FolderMissing } from "./folder-missing.ts";
import type { FolderWait } from "./merge-route.ts";
import type { Scan } from "./work-scan.ts";

/**
 * The folder the owner's copy of `owned` is written in: null when the owner isn't checked out, or when the copy shown
 * isn't the owner's (none, or one that can't be read: BUG-24). A writer that wrote the shown copy there would put a stale
 * card over the owner's (ADR 0002).
 */
export const rootOf = (scan: Scan, owned: OwnedCard): string | null =>
  sameLocation(owned.shownFrom, owned.owner) && !owned.ownerUnread
    ? (scan.collected.roots.get(locationKey(owned.owner)) ?? null)
    : null;

/** Card `id` as Featra acts on it in `scan`, and the folder its owner's copy is written in (`rootOf`). */
export function ownedIn(scan: Scan | null, id: string) {
  const owned = scan?.resolution.cards.find((c) => c.card.id === id);
  return scan && owned ? { owned, root: rootOf(scan, owned) } : null;
}

/**
 * What card `id` waits for when its owner's folder is missing (BUG-102) or has lost its files (BUG-157), in the words of
 * the user and of an agent; null when neither.
 */
export function waitFor(scan: Pick<Scan, "collected" | "away" | "shown"> | null, id: string): FolderWait | null {
  if (!scan) return null;
  const { paths, roots } = scan.collected;
  const away = scan.away.get(id);
  if (away !== undefined) return new FolderMissing(away, paths.top);
  const owned = scan.shown.cards.find((c) => c.card.id === id);
  const folder = owned?.lost === "files" ? roots.get(locationKey(owned.owner)) : undefined;
  return owned && folder !== undefined ? filesMissing(folder, owned.path) : null;
}

/** What the user is told of that. */
export const awayFor = (scan: Scan | null, id: string): string | null => waitFor(scan, id)?.message ?? null;

export type Found = NonNullable<ReturnType<typeof ownedIn>>;

/** The file at `path`, as a card's path is kept, in the folder `root`. */
export const fileIn = (root: string, path: string) => join(root, ...path.split("/"));
