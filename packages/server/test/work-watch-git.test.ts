/**
 * A scan that reads git again (STORY-95): a commit onto a branch nobody has checked out moves only a ref, which a
 * watch can hear late (macOS). A plain rescan reuses what git said last time (ADR 0016); one asked for with `git`
 * reads it again. Real scanner, watches and git on a real repository; only the file watcher, which never fires.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner, type Scan } from "../src/work-scan.ts";
import { createWorkWatches } from "../src/work-watch.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";
import { silentWatch } from "./watch-spy.ts";

const BRANCH = "feature/1-ship";
let repo: CardRepo;
const real = createScanner(createRepoGit());

beforeAll(async () => {
  repo = await cardRepo();
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  repo.commit(repo.main, "plan");
  repo.git(repo.main, "branch", BRANCH);
});

afterAll(async () => {
  await real.close();
  await repo.dispose();
});

const headOf = (scan: Scan | null) => scan?.collected.git.branches.find((b) => b.name === BRANCH)?.head;

describe("a scan of a watched project after a branch moved unheard", () => {
  it("reuses git's old answer, and reads git again when asked to", async () => {
    const watches = createWorkWatches(real, () => {}, silentWatch);
    const { stop } = await watches.watch(repo.main, () => {});
    try {
      const before = repo.git(repo.main, "rev-parse", BRANCH);
      expect(headOf(await watches.scan(repo.main))).toBe(before);
      await repo.commitOn(BRANCH, (tree) => writeFile(join(tree, "work.txt"), "work\n"), "work");
      const after = repo.git(repo.main, "rev-parse", BRANCH);
      expect(after).not.toBe(before);
      expect(headOf(await watches.scan(repo.main))).toBe(before);
      expect(headOf(await watches.scan(repo.main, { git: true }))).toBe(after);
      expect(headOf(await watches.scan(repo.main))).toBe(after);
    } finally {
      stop();
      watches.close();
    }
  });
});
