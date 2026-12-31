/**
 * The folder a feature's branch is checked out in, when it doesn't have the feature's card though its last commit does:
 * the folder is missing (BUG-126), or it was emptied (BUG-142). The feature is then as its branch has it, and a story
 * that would merge into it on its own waits.
 */
import { resolve } from "node:path";
import { CARDS_DIR, idFromFileName, parseCard, type Card } from "@featra/work-format";
import { locationKey } from "./collect.ts";
import { FolderMissing, isMissing } from "./folder-missing.ts";
import { FolderWait } from "./merge-route.ts";
import type { Scan } from "./work-scan.ts";

interface WithoutCard {
  folder: string;
  /** The project's checkout. */
  repo: string;
  /** The feature, and its card's file in the last commit of its branch. */
  id: string;
  path: string;
  /** The card as committed there; null when that can't be read (BUG-143). */
  card: Card | null;
}

const idAt = (path: string) => idFromFileName(path.slice(CARDS_DIR.length + 1));

function committed(text: string, path: string): Card | null {
  try {
    return parseCard(text, path);
  } catch {
    return null;
  }
}

/** Feature `id`'s folder when it has lost the card that the last commit of `branch` has; null otherwise. */
export function folderWithoutCard(scan: Scan, branch: string, id: string | null): WithoutCard | null {
  const { git, copies, paths } = scan.collected;
  const source = git.sources.find((s) => s.location.kind === "feature" && s.location.branch === branch);
  if (!source || !("inHead" in source)) return null;
  const file = [...source.inHead].find(([path]) => idAt(path) === id);
  if (!file || id === null) return null;
  const here = locationKey(source.location);
  if (copies.some((c) => c.workingTree && idAt(c.path) === id && locationKey(c.location) === here)) return null;
  const [path, text] = file;
  return { folder: source.tree.path, repo: paths.top, id, path, card: committed(text, path) };
}

/**
 * Whether the feature of `found` is still being built, as far as can be told: its committed card says so, or that can't
 * be read and no other copy has it finished or cancelled.
 */
export const stillBuilt = (scan: Scan, { id, card }: WithoutCard): boolean =>
  card
    ? card.status === "active"
    : !scan.collected.copies.some(({ card: c }) => c?.id === id && (c.status === "done" || c.status === "cancelled"));

/** What a story's own merge into the feature of `found` waits for. The words an agent gets ask the user. */
export function featureFolderWait({ folder, repo, id, path, card }: WithoutCard): FolderWait {
  const at = resolve(folder);
  const lost = `The folder ${at} is missing files from its last commit`;
  const files = `${lost}, such as ${path}.`;
  const wait = isMissing(folder)
    ? new FolderMissing(folder, repo)
    : new FolderWait(`${files} Put them back.`, `${files} Ask the user to put them back.`, `${lost}. Trying again.`);
  if (card) return wait;
  const broken = `${id}'s card in it, ${path}, can't be read either`;
  const { message, forAgent, retrying } = wait;
  return new FolderWait(
    `${message} ${broken}: fix it too.`,
    `${forAgent} ${broken}: ask them to fix it.`,
    `${retrying} ${broken}.`,
  );
}
