/**
 * STORY-100: the checkouts a bug's or a feature's checks left behind at a quit are removed when their project opens;
 * one a check of this run still uses stays, and so do other temporary checkouts. Only ones clearly left behind go: made
 * by a process that has ended, or older than any check run; another running Featra's stay. The real sweep
 * (temp-checkout.ts), real git and a real repository; the other processes are real ones.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PREVIEW_PREFIX } from "../src/browser-preview.ts";
import { BUG_CHECKS_PREFIX } from "../src/bug-checks.ts";
import { FEATURE_CHECKS_PREFIX } from "../src/feature-checks.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { ABANDONED_MS, checkoutAt, createCheckoutSweep, ownerFileOf, removeCheckout } from "../src/temp-checkout.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo | null = null;
const others: { kill: () => boolean }[] = [];
afterEach(async () => {
  for (const other of others.splice(0)) other.kill();
  await repo?.dispose();
  repo = null;
});

/** Another process: still running, or `ended` once it has exited. Its id either way. */
async function otherProcess(ended: boolean): Promise<number> {
  const child = spawn(process.execPath, ["-e", ended ? "" : "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  if (!ended) {
    others.push(child);
    return child.pid!;
  }
  await new Promise((resolve) => child.once("exit", resolve));
  return child.pid!;
}

describe("Check checkouts a quit left behind", () => {
  it("are removed when their project opens; one in use, another Featra's, and other temporary checkouts are kept", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const r = repo;
    const git = createMergeGit();
    const tip = r.git(r.main, "rev-parse", "HEAD").trim();
    // Made by git alone, not by this process: by `owner`, or with no owner file, `old` or new.
    const leftover = async (prefix: string, made: { owner?: number; old?: boolean } = {}) => {
      const folder = await mkdtemp(join(tmpdir(), prefix));
      r.git(r.main, "worktree", "add", "--detach", "--quiet", folder, tip);
      if (made.owner) await writeFile(ownerFileOf(folder), `${made.owner}\n`);
      if (made.old) {
        const then = new Date(Date.now() - ABANDONED_MS - 60_000);
        await utimes(folder, then, then);
      }
      return folder;
    };
    // Left by a Featra that quit, and by an older one that named no owner a day ago.
    const bug = await leftover(BUG_CHECKS_PREFIX, { owner: await otherProcess(true) });
    const feature = await leftover(FEATURE_CHECKS_PREFIX, { old: true });
    // Another Featra's, still running; and one with no owner yet, just made.
    const another = await leftover(BUG_CHECKS_PREFIX, { owner: await otherProcess(false) });
    const fresh = await leftover(FEATURE_CHECKS_PREFIX);
    const preview = await leftover(PREVIEW_PREFIX);
    const inUse = await checkoutAt(git, r.main, tip, BUG_CHECKS_PREFIX);
    if (!inUse.ok) throw new Error("The checkout wasn't made.");
    const sweep = createCheckoutSweep(git, [BUG_CHECKS_PREFIX, FEATURE_CHECKS_PREFIX], () => {});

    sweep.sweep([r.main]);
    await sweep.idle();

    expect(existsSync(bug)).toBe(false);
    expect(existsSync(feature)).toBe(false);
    const listed = r.git(r.main, "worktree", "list");
    expect(listed).not.toContain(bug.split(/[\\/]/).at(-1));
    expect(listed).not.toContain(feature.split(/[\\/]/).at(-1));
    expect(existsSync(ownerFileOf(bug))).toBe(false);
    expect(existsSync(inUse.checkout.folder)).toBe(true);
    expect(existsSync(preview)).toBe(true);
    expect(existsSync(another)).toBe(true);
    expect(existsSync(fresh)).toBe(true);
    for (const folder of [preview, another, fresh]) await removeCheckout(git, { top: r.main, folder });
    await removeCheckout(git, inUse.checkout);
  });

  it("take with them an owner file whose checkout is gone, and leave one whose checkout is there", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const git = createMergeGit();
    const tip = repo.git(repo.main, "rev-parse", "HEAD").trim();
    // A checkout removed by hand, or by the OS, leaves its owner file behind.
    const stray = ownerFileOf(join(tmpdir(), `${BUG_CHECKS_PREFIX}gone${process.pid}`));
    await writeFile(stray, `${await otherProcess(true)}\n`);
    const inUse = await checkoutAt(git, repo.main, tip, BUG_CHECKS_PREFIX);
    if (!inUse.ok) throw new Error("The checkout wasn't made.");
    const sweep = createCheckoutSweep(git, [BUG_CHECKS_PREFIX], () => {});

    sweep.sweep([repo.main]);
    await sweep.idle();

    expect(existsSync(stray)).toBe(false);
    expect(existsSync(ownerFileOf(inUse.checkout.folder))).toBe(true);
    await removeCheckout(git, inUse.checkout);
  });
});
