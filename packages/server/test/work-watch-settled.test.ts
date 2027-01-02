/**
 * When a watch takes what it read as settled (BUG-157): a worktree that goes while Featra looks a second time, files
 * deleted in parts, a look that fails, and a watch that ends meanwhile. Nobody hears what hasn't settled.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SETTLE_MS } from "../src/work-watch.ts";
import { card } from "./card-repo.ts";
import { lostWorktree, missingLine, ON_BRANCH, shown } from "./lost-worktree.ts";

const w = lostWorktree();
const fails = () => {
  throw new Error("git is busy");
};

describe("a worktree that goes while Featra looks again", () => {
  it("keeps its feature when it is the second of two removed in a row", async () => {
    const { repo } = w;
    await repo.write(repo.main, card("FEAT-2", "feature", null, "approved", { title: "Two on main" }));
    repo.commit(repo.main, "plan two");
    const second = repo.worktree("feature/2-two", "second");
    await repo.write(second, card("FEAT-2", "feature", null, "active", { title: "Two on its branch" }));
    repo.commit(second, "start two");
    const both = [...ON_BRANCH, "Two on its branch: "];
    const watches = await w.watching("own", both);
    // Each goes after a look has read git and before it reads the folders.
    w.betweenReads = [w.removeSide, () => void repo.git(repo.main, "worktree", "remove", "--force", second)];
    await watches.fresh(repo.main);
    expect(w.betweenReads).toEqual([]);
    expect(w.heard.map(shown).filter((l) => l?.join() !== both.join())).toEqual([]);
    const { shown: seen } = await watches.last();
    expect(seen.cards.filter((c) => c.ownerUnread)).toEqual([]);
    expect(w.logged).toEqual([]);
  });

  it("asks git again for one whose last commit has no cards", async () => {
    const { repo } = w;
    const empty = repo.git(repo.main, "commit-tree", "-m", "none", repo.git(repo.main, "mktree"));
    const third = repo.worktree("feature/3-three", "third", empty);
    await mkdir(join(third, ".featra", "cards"), { recursive: true });
    await repo.write(repo.main, card("FEAT-3", "feature", null, "approved", { title: "Three" }));
    const watches = await w.watching("own", [...ON_BRANCH, "Three: "]);
    repo.git(repo.main, "worktree", "remove", "--force", third);
    await watches.scan(repo.main);
    expect((await watches.last()).away).toEqual(new Map());
    expect(await watches.now()).toEqual([...ON_BRANCH, "Three: "]);
  });

  it("keeps it when a half-written card was why Featra looks again", async () => {
    const watches = await w.watching("own");
    await writeFile(w.repo.file(w.side, "STORY-1"), "");
    w.afterLook = [w.removeSide];
    await watches.scan(w.repo.main);
    const scan = await watches.last();
    expect(shown(scan.list)).toEqual(ON_BRANCH);
    expect(scan.shown.cards.filter((c) => c.ownerUnread)).toEqual([]);
    expect(w.heardWithout()).toEqual([]);
    expect(w.logged).toEqual([]);
  });
});

describe("a worktree whose files go before git forgets it, as in a large one", () => {
  it("keeps its feature all the while, and can be worked on again only once git has answered", async () => {
    const watches = await w.watching("own");
    await w.loseFiles();
    await watches.scan(w.repo.main);
    expect(await watches.now()).toEqual(ON_BRANCH);
    expect((await watches.last()).shown.cards.map((c) => c.ownerUnread)).toEqual([true, true]);
    await w.loseFolder();
    await watches.scan(w.repo.main);
    expect(await watches.now()).toEqual(ON_BRANCH);
    w.repo.git(w.repo.main, "worktree", "prune");
    await watches.fresh(w.repo.main);
    expect(await watches.now()).toEqual(ON_BRANCH);
    expect((await watches.last()).shown.cards.map((c) => c.ownerUnread)).toEqual([undefined, undefined]);
    expect(w.heardWithout()).toEqual([]);
  });

  it("keeps it when a look finds only some of the cards gone", async () => {
    const watches = await w.watching("own");
    await rm(w.repo.file(w.side, "STORY-1"));
    w.afterLook = [w.loseFiles];
    await watches.scan(w.repo.main);
    expect(await watches.now()).toEqual(ON_BRANCH);
    expect(w.heardWithout()).toEqual([]);
  });

  it("gives the cards back as they are once the files are back", async () => {
    const watches = await w.watching("own");
    await w.loseFiles();
    await watches.scan(w.repo.main);
    await mkdir(join(w.side, ".featra", "cards"), { recursive: true });
    w.repo.git(w.side, "checkout", "--", ".featra");
    await watches.scan(w.repo.main);
    expect((await watches.last()).shown.cards.map((c) => c.ownerUnread)).toEqual([undefined, undefined]);
  });

  it("isn't how the project's own folder is taken: cards deleted there are gone", async () => {
    await w.watching("own");
    w.removeSide();
    w.repo.git(w.repo.main, "branch", "-D", "feature/1-ship");
    await rm(join(w.repo.main, ".featra", "cards"), { recursive: true });
    expect(shown((await w.scanner.scan(w.repo.main))?.list)).toEqual([]);
  });
});

describe("looking again", () => {
  it("leaves what it caught mid-change time to settle between two looks", async () => {
    const watches = await w.watching("own");
    w.removeSide();
    await watches.scan(w.repo.main);
    const [first, second] = w.looks;
    expect(w.looks).toHaveLength(2);
    // A timer may fire up to a millisecond early.
    expect((second?.from ?? 0) - (first?.to ?? 0)).toBeGreaterThanOrEqual(SETTLE_MS - 1);
  });

  it("keeps the last good list, with the problem, when the second look fails, and says the folder is missing later", async () => {
    const watches = await w.watching("own");
    await rm(w.repo.file(w.side, "STORY-1"));
    w.betweenReads = [fails, fails];
    w.afterLook = [w.loseFolder];
    expect(await watches.scan(w.repo.main)).toBeNull();
    expect(w.betweenReads).toEqual([]);
    expect(w.heard.map((l) => l.problems)).toEqual([["Can't read the cards: git is busy"]]);
    await watches.scan(w.repo.main);
    expect(await watches.now()).toEqual(ON_BRANCH);
    expect(w.heard.at(-1)?.problems).toEqual([]);
    expect(w.heardWithout()).toEqual([]);
    const failed = "work scan failed: git is busy";
    expect(w.logged).toEqual([failed, failed, missingLine(w.side)]);
  });

  it("says nothing of a missing folder when the watch ended before the second look", async () => {
    const watches = await w.watching("own");
    await w.loseFolder();
    w.afterLook = [watches.end];
    await watches.scan(w.repo.main);
    expect(w.looks).toHaveLength(1);
    expect(w.logged).toEqual([]);
  });
});
