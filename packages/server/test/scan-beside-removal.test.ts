/**
 * BUG-112: a scan that runs while Featra removes a story's folder doesn't take its card as deleted. The real scanner,
 * watches, abandon, merge and git on a real repository; the order is forced where git runs: the folder's cards go, a
 * scan runs, then git finishes.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CardView } from "@featra/work-format";
import { cardViewIn } from "../src/card-actions.ts";
import { runGit } from "../src/git-run.ts";
import { abandonWorld } from "./story-abandon-world.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;

/** From here on, what STORY-1's card pane hears, and a scan while its folder is half removed. */
async function watchedRemoval() {
  const heard: (CardView | null)[] = [];
  let during = 0;
  const { stop } = await w.watches.observe(
    w.repo.main,
    (scan) => cardViewIn(scan, "STORY-1"),
    (view) => heard.push(view),
  );
  m.gitRun = async (...args) => {
    if (args[2][0] === "worktree" && args[2][1] === "remove") {
      await rm(join(w.tree, ".featra"), { recursive: true });
      await a.scan();
      during += 1;
    }
    return runGit(...args);
  };
  return { heard, stop, during: () => during };
}
const statuses = (heard: (CardView | null)[]) => heard.map((v) => v?.status ?? "gone");

describe("the card pane while a story's folder is removed", () => {
  it("never loses the card of a story kept as Cancelled", async () => {
    await a.start();
    const { token } = await a.check();
    const { heard, stop, during } = await watchedRemoval();
    await a.abandon(true, token);
    stop();
    expect(during()).toBe(1);
    expect(statuses(heard)).not.toContain("gone");
    expect(statuses(heard).at(-1)).toBe("Cancelled");
  });

  it("never loses the card of a story being merged", async () => {
    await a.start({ remote: false });
    await m.verified();
    const { heard, stop, during } = await watchedRemoval();
    await m.merges.merge(w.repo.main, "STORY-1");
    stop();
    expect(during()).toBe(1);
    expect(statuses(heard)).not.toContain("gone");
    expect(heard.at(-1)?.mergedInto).toBeTruthy();
  });

  it("loses a discarded card at once, and doesn't bring it back meanwhile", async () => {
    await a.start();
    const { token } = await a.check();
    const { heard, stop, during } = await watchedRemoval();
    await a.abandon(false, token);
    const after = await a.scan();
    stop();
    expect(during()).toBe(1);
    expect(statuses(heard).slice(statuses(heard).indexOf("gone"))).toEqual(["gone"]);
    expect(cardViewIn(after, "STORY-1")).toBeNull();
  });
});
