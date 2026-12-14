/**
 * Temporary checkouts another Featra made, for the sweeps' tests (STORY-100, BUG-64): made by git alone, not by this
 * process, with an owner file naming a real other process, running or ended, or with none.
 */
import { spawn } from "node:child_process";
import { mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ABANDONED_MS, ownerFileOf } from "../src/temp-checkout.ts";
import type { CardRepo } from "./card-repo.ts";

const others: { kill: () => boolean }[] = [];

/** Ends the running processes `otherProcess` started. */
export function endOtherProcesses(): void {
  for (const other of others.splice(0)) other.kill();
}

/** Another process: still running, or `ended` once it has exited. Its id either way. */
export async function otherProcess(ended: boolean): Promise<number> {
  const child = spawn(process.execPath, ["-e", ended ? "" : "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  if (!ended) {
    others.push(child);
    return child.pid!;
  }
  await new Promise((resolve) => child.once("exit", resolve));
  return child.pid!;
}

/** A checkout of `repo` at `tip` named `prefix…`, made by `owner` (none when not given), and a day old when `old`. */
export async function leftoverCheckout(
  repo: CardRepo,
  tip: string,
  prefix: string,
  made: { owner?: number; old?: boolean } = {},
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  repo.git(repo.main, "worktree", "add", "--detach", "--quiet", folder, tip);
  if (made.owner) await writeFile(ownerFileOf(folder), `${made.owner}\n`);
  if (made.old) {
    const then = new Date(Date.now() - ABANDONED_MS - 60_000);
    await utimes(folder, then, then);
  }
  return folder;
}
