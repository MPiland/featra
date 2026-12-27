/**
 * The cards of a worktree Featra is removing (BUG-112). Git deletes the folder's files, then forgets the worktree, which
 * takes seconds in a large folder. A scan that reads the files in between, or that asked git before and reads them
 * after, would find a worktree without its card and take the card as deleted. So a removal keeps the folder's cards as
 * they were when it began, and every scan that runs beside it reads from there what is no longer on disk. A card deleted
 * before the removal began isn't among them. It is the process's one channel because the removals and the scans are made
 * apart.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { CARDS_DIR } from "@featra/work-format";
import { samePath } from "./same-path.ts";

interface Removal {
  folder: string;
  /** The text of each card file, by its name. */
  cards: ReadonlyMap<string, string>;
}

/** The removals that run now. */
const running = new Set<Removal>();
/** For each scan that runs now, the removals that ran at any time since it began. */
const scans = new Set<Set<Removal>>();

async function cardsIn(folder: string): Promise<Map<string, string>> {
  const cards = join(folder, ...CARDS_DIR.split("/"));
  const names = await readdir(cards).catch((): string[] => []);
  const texts = new Map<string, string>();
  for (const name of names.filter((n) => n.endsWith(".md"))) {
    const text = await readFile(join(cards, name), "utf8").catch(() => null);
    if (text !== null) texts.set(name, text);
  }
  return texts;
}

/** Runs `remove`, which removes the worktree at `folder`; scans beside it still read the folder's cards. */
export async function keepingCards<T>(folder: string, remove: () => Promise<T>): Promise<T> {
  const removal: Removal = { folder, cards: await cardsIn(folder) };
  running.add(removal);
  for (const seen of scans) seen.add(removal);
  try {
    return await remove();
  } finally {
    running.delete(removal);
  }
}

/** The cards, by file name, that a folder had when its removal began; none for a folder no removal touched. */
export type KeptCards = (folder: string) => ReadonlyMap<string, string>;

const NONE: ReadonlyMap<string, string> = new Map();

/** Runs `scan` with the cards of each worktree removed at any time while it runs. */
export async function besideRemovals<T>(scan: (kept: KeptCards) => Promise<T>): Promise<T> {
  const seen = new Set(running);
  scans.add(seen);
  try {
    return await scan((folder) => [...seen].findLast((r) => samePath(r.folder, folder))?.cards ?? NONE);
  } finally {
    scans.delete(seen);
  }
}
