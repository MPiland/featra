/** A worktree's folder that goes away and comes back, and what the user is told meanwhile (BUG-102). */
import { cp, rm } from "node:fs/promises";

export const missing = (folder: string) =>
  `The folder ${folder} is missing. Bring it back, or if it's gone for good, run: git worktree remove "${folder}"`;

/** What an agent is told instead: not the command, which is the user's to run (BUG-107). */
export const missingForAgent = (folder: string) => `The folder ${folder} is missing. Ask the user to bring it back.`;

/** Moves a folder, as a copy: Windows doesn't rename one the watches look into. */
export async function move(from: string, to: string) {
  await cp(from, to, { recursive: true });
  await rm(from, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
