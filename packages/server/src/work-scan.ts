/**
 * One pass over a repository: collect every copy, resolve owners, build the Work list, and record the owners in the
 * index. Indexes stay open per repository (by git common dir) until the scanner closes.
 */
import {
  buildWorkList,
  DEFAULT_CONFIG,
  EMPTY_WORK_LIST,
  idFromFileName,
  orphans,
  readOnlyReason,
  resolveCopies,
  type CardCopy,
  type OwnedCard,
  type Resolution,
  type WorkList,
} from "@featra/work-format";
import { indexFile, openCardIndex, type CardIndex } from "./card-index.ts";
import { collect, locationKey, type CollectDeps, type Collected, type GitState } from "./collect.ts";
import { countedCards } from "./counted-cards.ts";
import { isMissing } from "./folder-missing.ts";
import type { RepoGit, RepoPaths } from "./repo-git.ts";

export interface Scan {
  collected: Collected;
  /** The cards that Featra reads and acts on. */
  resolution: Resolution;
  /**
   * The cards the user sees: those, and the ones of a worktree that has lost its cards (`Collected.lost`), from its last
   * commit, marked `ownerUnread` (BUG-157). Nothing may act on these.
   */
  shown: Resolution;
  list: WorkList;
  /** The cards whose owner is a worktree git lists but whose folder isn't there, by ID, with that folder (BUG-102). */
  away: ReadonlyMap<string, string>;
  /** The cards whose owner's folder doesn't have them, though its HEAD does: `resolution` leaves them out. */
  lost: ReadonlySet<string>;
}

export interface Scanner {
  /**
   * Null when `dir` isn't a Featra project in git. With `reuse`, git isn't asked again (ADR 0016). `onPaths` hears the
   * repository's paths before the rest of git is read.
   */
  scan: (dir: string, reuse?: GitState, onPaths?: (paths: RepoPaths) => void | Promise<void>) => Promise<Scan | null>;
  /** The Work list of `dir`: empty when it isn't a Featra project in git. */
  list: (dir: string) => Promise<WorkList>;
  /** Waits for scans in flight, then closes the indexes (a later scan opens them again). */
  close: () => Promise<void>;
}

/** Where a card was deleted: only from its owner's folder, or in a commit. Null when it wasn't. */
type Deleted = "folder" | "commit" | null;

/**
 * Whether the owner of `owned`, which has no copy of it, deleted it (STORY-58): its HEAD still has the file, so it went
 * from the working tree, or its history had it. Asked once per card and per read of git.
 */
async function deletedAtOwner(git: RepoGit, state: GitState, owned: OwnedCard, seen: Map<string, Deleted>) {
  const owner = locationKey(owned.owner);
  const key = `${owner}|${owned.card.id}`;
  const known = seen.get(key);
  if (known !== undefined) return known;
  const source = state.sources.find((s) => locationKey(s.location) === owner);
  const isCard = (path: string) => idFromFileName(path.split("/").at(-1) ?? "") === owned.card.id;
  const committed = async (rev: string) =>
    (await git.hadCard(state.paths.top, rev, owned.card.id)) ? ("commit" as const) : null;
  let gone: Deleted = null;
  if (source && "tree" in source) {
    const head = source.tree.head;
    if ([...source.inHead.keys()].some(isCard)) gone = "folder";
    else if (head !== null) gone = await committed(head);
  } else if (source) {
    const branch = owned.owner.kind === "main" ? state.baseBranch : owned.owner.branch;
    gone = await committed(`refs/heads/${branch}`);
  }
  seen.set(key, gone);
  return gone;
}

export interface ScannerOptions {
  /**
   * The app's default for `autoMerge` (`readAppAutoMerge`), undefined when it sets none. A project's config that leaves
   * the key out takes it, so a scan's config carries the setting in effect and Hold shows only while auto-merge is on
   * (STORY-61). Left out, Featra's own default applies.
   */
  appAutoMerge?: () => Promise<boolean | undefined>;
  /** The host's log, told when the index can't use write-ahead logging on the project's file system. */
  log?: (message: string) => void;
  /** Tells whether the base reverted a feature (BUG-124): the one judge the feature end asks too. */
  reverts?: CollectDeps["reverts"];
}

export function createScanner(git: RepoGit, { appAutoMerge, log, reverts }: ScannerOptions = {}): Scanner {
  const deletions = new WeakMap<GitState, Map<string, Deleted>>();
  /** `copies` resolved, leaving out the cards their owner deleted, with what it found of them. */
  const resolve = async (
    copies: readonly CardCopy[],
    collected: Collected,
  ): Promise<Pick<Scan, "resolution" | "lost"> & { orphaned: OwnedCard[] }> => {
    const { state } = collected;
    const first = resolveCopies(copies, state);
    // An owner whose file can't be read is mid-write or broken, never deleted: the card stays shown (BUG-24).
    const orphaned = orphans(first).filter((o) => !o.ownerUnread);
    const gone = new Set<string>();
    const lost = new Set<string>();
    const seen = deletions.get(collected.git) ?? new Map<string, Deleted>();
    deletions.set(collected.git, seen);
    for (const owned of orphaned) {
      const where = await deletedAtOwner(git, collected.git, owned, seen);
      if (where !== null) gone.add(owned.card.id);
      if (where === "folder") lost.add(owned.card.id);
    }
    return { resolution: gone.size ? resolveCopies(copies, state, gone) : first, lost, orphaned };
  };
  /** The cards Featra acts on and those the user sees, and the ones whose owner's folder is missing. */
  const resolveBoth = async (collected: Collected): Promise<Pick<Scan, "resolution" | "shown" | "away" | "lost">> => {
    const { resolution, lost, orphaned } = await resolve(collected.copies, collected);
    const shown = collected.lost.size ? (await resolve(collected.shown, collected)).resolution : resolution;
    const away = new Map<string, string>();
    for (const owned of [...orphaned, ...shown.cards.filter((c) => c.lost === "folder")]) {
      const folder = collected.roots.get(locationKey(owned.owner));
      if (folder !== undefined && isMissing(folder)) away.set(owned.card.id, folder);
    }
    return { resolution, shown, away, lost };
  };
  const indexes = new Map<string, CardIndex>();
  const indexOf = ({ common }: { common: string }) => {
    let index = indexes.get(common);
    if (!index) {
      index = openCardIndex(indexFile(common), log);
      indexes.set(common, index);
    }
    return index;
  };

  const inFlight = new Set<Promise<Scan | null>>();
  const scanNow = async (
    dir: string,
    reuse?: GitState,
    onPaths?: (paths: RepoPaths) => void | Promise<void>,
  ): Promise<Scan | null> => {
    const fallback = await appAutoMerge?.();
    const defaults = fallback === undefined ? DEFAULT_CONFIG : { ...DEFAULT_CONFIG, autoMerge: fallback };
    const collected = await collect(dir, { git, index: indexOf, defaults, onPaths, reverts }, reuse);
    if (!collected) return null;
    const { resolution, shown, away, lost } = await resolveBoth(collected);
    const { config } = collected;
    const list = buildWorkList(
      shown,
      config,
      (owned) => readOnlyReason(owned, collected.roots.has(locationKey(owned.owner)), config.baseBranch) === null,
      countedCards({ collected, resolution, shown, away }),
    );
    list.problems.unshift(...collected.problems);
    indexOf(collected.paths).setOwners(
      resolution.cards.map((c) => ({
        cardId: c.card.id,
        type: c.card.type,
        parent: c.card.parent,
        status: c.card.status,
        owner: locationKey(c.owner).replace(/\|$/, ""),
        path: c.path,
      })),
    );
    return { collected, resolution, shown, list, away, lost };
  };
  const scan: Scanner["scan"] = (dir, reuse, onPaths) => {
    const running = scanNow(dir, reuse, onPaths);
    inFlight.add(running);
    void running.then(
      () => inFlight.delete(running),
      () => inFlight.delete(running),
    );
    return running;
  };

  return {
    scan,
    list: async (dir) => (await scan(dir))?.list ?? EMPTY_WORK_LIST,
    async close() {
      while (inFlight.size) await Promise.allSettled(inFlight);
      for (const index of indexes.values()) index.close();
      indexes.clear();
    },
  };
}
