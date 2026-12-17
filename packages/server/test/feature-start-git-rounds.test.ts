/**
 * BUG-81: on a busy Windows machine each git Start runs can take most of a second to start, so Start makes the
 * feature's branch after as few waits on git as it can: git commands that don't need each other's answers run at
 * once. Real git repository, scanner, review and start; the only fake is a watch on `execFile` that notes, for each git
 * started, whether another was still running then.
 */
import type * as ChildProcess from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { BRANCH, startFixture } from "./feature-start-fixture.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";

/** Every git started, with whether it started while another git was still running (so it waited on nothing new). */
const runs = vi.hoisted(() => ({ running: 0, started: [] as { args: string[]; alongside: boolean }[] }));

vi.mock("node:child_process", async (importOriginal) => {
  const cp = await importOriginal<typeof ChildProcess>();
  const execFile = ((file: string, args: string[], options: object, done: (...result: unknown[]) => void) => {
    runs.started.push({ args, alongside: runs.running > 0 });
    runs.running++;
    return cp.execFile(file, args, options, (...result: unknown[]) => {
      runs.running--;
      done(...result);
    });
  }) as unknown as typeof cp.execFile;
  return { ...cp, default: { ...cp, execFile }, execFile };
});

withoutInheritedGitConfig();
const { f, s, branches, approved } = startFixture();

/**
 * How many times Start waited on git between reading the cards and creating the branch: each git started while no
 * other was running is one more wait. From the first read of the base branch up to the `update-ref` that makes the
 * branch.
 */
function waitsOnGit(base: string) {
  const first = runs.started.findIndex((r) => r.args.includes(`refs/heads/${base}^{commit}`));
  const branch = runs.started.findIndex((r) => r.args[0] === "update-ref");
  expect(first).toBeGreaterThanOrEqual(0);
  expect(branch).toBeGreaterThan(first);
  return runs.started.slice(first, branch + 1).filter((r) => !r.alongside).length;
}

describe("BUG-81: Start waits on git as few times as it can", () => {
  it("runs its git reads together, and its commit's independent steps together, before the branch", async () => {
    const feature = await approved();
    runs.started = [];
    await expect(s.starts.start(f.repo.main, feature, "user")).resolves.toEqual({ branch: BRANCH });
    expect(branches()).toEqual([BRANCH, "main"]);
    // One for the reads of the base branch, the feature on it and the refs; one for the parent, the git folder and
    // the card's blob; then read-tree, update-index, write-tree, commit-tree; and the update-ref. One at a time, it
    // was twelve.
    expect(waitsOnGit("main")).toBeLessThanOrEqual(7);
  });
});
