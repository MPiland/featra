/**
 * STORY-100: the checkouts a bug's or a feature's checks left behind at a quit are removed when their project opens;
 * one a check of this run still uses stays, and so do other temporary checkouts. The real sweep (temp-checkout.ts),
 * real git and a real repository.
 */
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PREVIEW_PREFIX } from "../src/browser-preview.ts";
import { BUG_CHECKS_PREFIX } from "../src/bug-checks.ts";
import { FEATURE_CHECKS_PREFIX } from "../src/feature-checks.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { checkoutAt, createCheckoutSweep, removeCheckout } from "../src/temp-checkout.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo | null = null;
afterEach(async () => {
  await repo?.dispose();
  repo = null;
});

describe("Check checkouts a quit left behind", () => {
  it("are removed when their project opens; one in use and other temporary checkouts are kept", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const r = repo;
    const git = createMergeGit();
    const tip = r.git(r.main, "rev-parse", "HEAD").trim();
    // Left by an earlier run: made by git alone, not by this process.
    const leftover = async (prefix: string) => {
      const folder = await mkdtemp(join(tmpdir(), prefix));
      r.git(r.main, "worktree", "add", "--detach", "--quiet", folder, tip);
      return folder;
    };
    const bug = await leftover(BUG_CHECKS_PREFIX);
    const feature = await leftover(FEATURE_CHECKS_PREFIX);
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
    expect(existsSync(inUse.checkout.folder)).toBe(true);
    expect(existsSync(preview)).toBe(true);
    await removeCheckout(git, inUse.checkout);
    await removeCheckout(git, { top: r.main, folder: preview });
  });
});
