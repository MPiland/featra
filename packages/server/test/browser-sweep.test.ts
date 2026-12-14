/**
 * STORY-74, BUG-64: the feature preview checkouts a quit left behind are removed when their project opens, and nothing
 * else is: only ones clearly left behind go, made by a process that has ended or older than any preview runs, so
 * another running Featra's and this one's stay. The real Browser pane services (browser-preview.ts), real git and a
 * real repository; the other processes are real ones, and nothing runs a dev server.
 */
import { existsSync } from "node:fs";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBrowserPreview, PREVIEW_PREFIX } from "../src/browser-preview.ts";
import { createDevServers } from "../src/dev-servers.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { createProofSettings } from "../src/proof-settings.ts";
import { checkoutAt, removeCheckout } from "../src/temp-checkout.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";
import { endOtherProcesses, leftoverCheckout, otherProcess } from "./leftover-checkout.ts";

/** No project reads as a work folder: nothing here starts a dev server. */
const scan = async () => null;
let repo: CardRepo | null = null;
afterEach(async () => {
  endOtherProcesses();
  await repo?.dispose();
  repo = null;
});

async function sweptRepo() {
  repo = await cardRepo();
  repo.commit(repo.main, "first");
  const git = createMergeGit();
  const tip = repo.git(repo.main, "rev-parse", "HEAD").trim();
  const browser = createBrowserPreview({
    scan,
    git,
    servers: createDevServers(),
    settings: createProofSettings({ scan }),
  });
  return { r: repo, git, tip, browser };
}

const nameOf = (folder: string) => folder.split(/[\\/]/).at(-1)!;

describe("Preview checkouts a quit left behind", () => {
  it("are removed when their project opens, and other temporary checkouts are kept", async () => {
    const { r, git, tip, browser } = await sweptRepo();
    // Left by a Featra that quit.
    const left = await leftoverCheckout(r, tip, PREVIEW_PREFIX, { owner: await otherProcess(true) });
    const other = await checkoutAt(git, r.main, tip, "featra-feature-checks-");
    if (!other.ok) throw new Error("The checkout wasn't made.");

    browser.sweep([r.main]);
    await browser.close();

    expect(existsSync(left)).toBe(false);
    const listed = r.git(r.main, "worktree", "list");
    expect(listed).not.toContain(nameOf(left));
    expect(existsSync(other.checkout.folder)).toBe(true);
    await removeCheckout(git, other.checkout);
  });

  // Regression (BUG-64): the sweep removed every preview checkout, another running Featra's too.
  it("keep another running Featra's and this one's; ones a day old go", async () => {
    const { r, git, tip, browser } = await sweptRepo();
    const another = await leftoverCheckout(r, tip, PREVIEW_PREFIX, { owner: await otherProcess(false) });
    const old = await leftoverCheckout(r, tip, PREVIEW_PREFIX, { old: true });
    const mine = await checkoutAt(git, r.main, tip, PREVIEW_PREFIX);
    if (!mine.ok) throw new Error("The checkout wasn't made.");

    browser.sweep([r.main]);
    await browser.close();

    expect(existsSync(another)).toBe(true);
    expect(existsSync(mine.checkout.folder)).toBe(true);
    expect(existsSync(old)).toBe(false);
    const listed = r.git(r.main, "worktree", "list");
    expect(listed).toContain(nameOf(another));
    expect(listed).not.toContain(nameOf(old));
    await removeCheckout(git, { top: r.main, folder: another });
    await removeCheckout(git, mine.checkout);
  });

  // Regression (BUG-64 review): macOS's temp folder (/var/folders) is a link to /private/var, and git lists a worktree
  // by its real path, so the sweep didn't know this one's own in-use checkout and removed it. A link stands in for it.
  it("keep this one's in use when the temp folder is reached through a link", async () => {
    const { r, git, tip, browser } = await sweptRepo();
    const real = await mkdtemp(join(tmpdir(), "featra-linked-temp-"));
    const link = `${real}-link`;
    await symlink(real, link, "junction");
    const was = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
    try {
      Object.assign(process.env, { TMPDIR: link, TEMP: link, TMP: link });
      const mine = await checkoutAt(git, r.main, tip, PREVIEW_PREFIX);
      if (!mine.ok) throw new Error("The checkout wasn't made.");

      browser.sweep([r.main]);
      await browser.close();

      expect(existsSync(mine.checkout.folder)).toBe(true);
      expect(r.git(r.main, "worktree", "list")).toContain(nameOf(mine.checkout.folder));
      await removeCheckout(git, mine.checkout);
    } finally {
      for (const [name, value] of Object.entries(was)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await rm(link, { force: true });
      await rm(real, { recursive: true, force: true });
    }
  });
});
