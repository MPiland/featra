/**
 * Featra's own commits, heard by the Work list's watches (BUG-61, ADR 0066). A commit Featra publishes onto a branch
 * nobody has checked out moves only a ref, which a file watcher can hear late (macOS) or not at all, and a rescan
 * reuses git's last answer until one hears it (ADR 0016): a writer reading the card again right after would see the old
 * copy and be refused as "moved". So the commit helper says here that it committed, and every watch of that repository
 * reads git again at its next scan. It is the process's one channel because the writers and the watches are made
 * apart; the repository's shared git folder is what they both know it by.
 */
import { resolve } from "node:path";

/** Hears the shared git folder (`common`) of a repository Featra just committed in. */
export type OwnCommitListener = (common: string) => void;

const listeners = new Set<OwnCommitListener>();

/** Calls `listener` after each of Featra's own commits, until the returned stop. */
export function onOwnCommit(listener: OwnCommitListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Featra committed in the repository whose shared git folder is `common`: every listener hears it, now. */
export function ownCommit(common: string): void {
  const key = resolve(common);
  for (const listener of listeners) listener(key);
}
