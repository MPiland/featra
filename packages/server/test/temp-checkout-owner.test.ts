/**
 * STORY-100 re-review: a check checkout whose owner file can't be written isn't made, and leaves nothing behind, so a
 * sweep never finds an empty folder of this process's. The file system stands in for one that refuses the write;
 * git and the repository are real.
 */
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import type * as Fs from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMergeGit } from "../src/merge-git.ts";
import { checkoutAt } from "../src/temp-checkout.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";

vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof Fs>();
  return {
    ...fs,
    writeFile: (async (path, ...rest) => {
      if (typeof path === "string" && path.endsWith(".owner")) throw new Error("ENOSPC: no space left on device");
      return fs.writeFile(path, ...rest);
    }) as typeof fs.writeFile,
  };
});

const PREFIX = `featra-owner-refused-${process.pid}-`;
let repo: CardRepo | null = null;
afterEach(async () => {
  await repo?.dispose();
  repo = null;
});

describe("A check checkout whose owner file can't be written", () => {
  it("isn't made, says why, and leaves no folder behind", async () => {
    repo = await cardRepo();
    repo.commit(repo.main, "first");
    const tip = repo.git(repo.main, "rev-parse", "HEAD").trim();

    const made = await checkoutAt(createMergeGit(), repo.main, tip, PREFIX);

    expect(made).toEqual({ ok: false, error: "ENOSPC: no space left on device" });
    expect((await readdir(tmpdir())).filter((name) => name.startsWith(PREFIX))).toEqual([]);
    expect(repo.git(repo.main, "worktree", "list")).not.toContain(PREFIX);
    expect(existsSync(repo.main)).toBe(true);
  });
});
