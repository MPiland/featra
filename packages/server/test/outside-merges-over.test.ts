/**
 * When what the Inbox says of a merge on GitHub is over, or said already (BUG-105): once for each repository, not once
 * the folder's changes are committed or gone, and not again after Featra took it away. Real PR poller, merge, abandon,
 * settle, scanner, store and git; GitHub, the chats and the clock are faked. Two projects as the window sees them:
 * outside-merges-inbox.test.ts.
 */
import { mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { CANCELLED } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { REMOVE_NOTES } from "../src/merge-git.ts";
import { createOutsideMerges, waitingNotes } from "../src/outside-merges.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { abandonWorld, FEATURE_BRANCH, STORY_BRANCH } from "./story-abandon-world.ts";
import { rebase, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;
const file = () => join(w.repo.main, ".git", "featra", "outside-merges.json");
const shown = (outside = m.outside) => outside.watch(() => {}).items;
const notes = () => shown()[0]?.notes;
const scan = async () => (await w.watches.scan(w.repo.main))!;
const card = (id: string) => ({ id, title: "Open a PR" });
const left = (...said: string[]) => ({ folder: w.tree, branch: STORY_BRANCH, notes: said });

async function focus(outside = m.outside) {
  outside.focus();
  await outside.idle();
}
async function poll() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await w.settle();
}
/** STORY-1's PR, read as open, is merged on GitHub after `before`. */
async function mergedAfter(before: () => unknown) {
  await a.start();
  await m.verified();
  await poll();
  await before();
  mergeOutside(w.repo, w.remote);
  await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
  await poll();
}
const branches = () => [REMOVE_NOTES.branch(STORY_BRANCH), REMOVE_NOTES.remote(STORY_BRANCH)];

it("stops saying that the folder has changes once they are committed", async () => {
  await mergedAfter(() => a.scratch("draft.txt"));
  expect(notes()).toEqual([REMOVE_NOTES.kept(w.tree), ...branches()]);
  await a.commitInTree("draft.txt", "my draft");
  await until(() => notes()?.[0] !== REMOVE_NOTES.kept(w.tree));
  expect(notes()).toEqual([REMOVE_NOTES.folder(w.tree), ...branches()]);
  await focus();
  expect(notes()).toEqual([REMOVE_NOTES.folder(w.tree), ...branches()]);
});

it("stops saying it once the window is looked at again after they were deleted, and not while some are left", async () => {
  await mergedAfter(async () => {
    await a.scratch("draft.txt");
    await a.scratch("more.txt");
  });
  await rm(join(w.tree, "draft.txt"));
  await focus();
  expect(notes()?.[0]).toBe(REMOVE_NOTES.kept(w.tree));
  await rm(join(w.tree, "more.txt"));
  await focus();
  expect(notes()).toEqual([REMOVE_NOTES.folder(w.tree), ...branches()]);
});

it("goes on saying it while git can't tell what the folder has", async () => {
  await mergedAfter(() => a.scratch("draft.txt"));
  await rm(join(w.tree, "draft.txt"));
  const pointer = join(w.tree, ".git");
  const text = await readFile(pointer, "utf8");
  await rm(pointer);
  await focus();
  expect(notes()?.[0]).toBe(REMOVE_NOTES.kept(w.tree));
  await writeFile(pointer, "gitdir: nowhere\n");
  await focus();
  expect(notes()?.[0]).toBe(REMOVE_NOTES.kept(w.tree));
  await writeFile(pointer, text);
  await focus();
  expect(notes()?.[0]).toBe(REMOVE_NOTES.folder(w.tree));
});

it.each([
  ["kept as Cancelled", true],
  ["discarded", false],
])("no longer waits for a story abandoned here, its card %s, also when what follows that fails", async (_, keep) => {
  await mergedAfter(() => {
    w.repo.git(w.tree, "add", "-A");
    w.repo.git(w.tree, "commit", "-q", "-m", "its card");
    w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
    rebase(m);
  });
  expect(notes()).toEqual(waitingNotes(UNFINISHED));
  const { token } = await a.check();
  const status = () => a.cardOn(FEATURE_BRANCH)?.status;
  const after = keep ? CANCELLED : undefined;
  expect(status()).toBeDefined();
  m.gitRun = async (...args) => {
    // The fetch is the first git after the card is deleted; Cancelled, the scan says so by itself.
    if (status() === after && (keep || args[2].includes("fetch"))) throw new Error("git isn't there");
    return runGit(...args);
  };
  await expect(a.abandon(keep, token)).rejects.toThrow("git isn't there");
  m.gitRun = undefined;
  expect(status()).toBe(after);
  await w.settle();
  await focus();
  expect(shown()).toEqual([]);
  await poll();
  expect(shown()).toEqual([]);
});

type Outside = typeof m.outside;
const drop = async (outside: Outside) => outside.drop(w.repo.main, await scan(), "STORY-1");
const replace = async (outside: Outside) => {
  await outside.set(w.repo.main, await scan(), card("STORY-1"), left("New."));
  await outside.set(w.repo.main, await scan(), card("STORY-1"), left());
};
it.each([
  ["taken away", drop],
  ["replaced, then taken away", replace],
])("keeps an item gone that was %s while its file couldn't be read", async (_, change) => {
  await a.start();
  for (const id of ["STORY-1", "STORY-2"]) await m.outside.set(w.repo.main, await scan(), card(id), left("Old."));
  const text = await readFile(file(), "utf8");
  await rm(file());
  await mkdir(file());
  const { observe } = w.watches;
  const again = createOutsideMerges({ observe, allowed: w.allowed, now: w.clock.now, log: () => {} });
  await again.idle();
  await change(again);
  await rmdir(file());
  await writeFile(file(), text);
  await focus(again);
  expect(shown(again).map((i) => i.story)).toEqual(["STORY-2"]);
  const saved = JSON.parse(await readFile(file(), "utf8")) as { story: string }[];
  expect(saved.map((i) => i.story)).toEqual(["STORY-2"]);
  again.close();
});
