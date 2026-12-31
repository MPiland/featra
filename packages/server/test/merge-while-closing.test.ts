/**
 * Featra closes while a story that someone merged on GitHub settles (BUG-152, BUG-137): it asks GitHub for nothing more,
 * and what it could not ask takes no Verified away. The story settles by the same rules when Featra starts again.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, isMerged } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { PASS } from "./accepted-world.ts";
import { mergeOn } from "./bare-remote.ts";
import { localChecksWorld, STAYED_DONE } from "./local-checks-world.ts";
import { FEATURE_BRANCH, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";
import { until } from "./until.ts";

const m = mergeWorld();
const { w } = m;
const world = localChecksWorld(m);
const git = (cwd: string, ...args: string[]) => w.repo.git(cwd, ...args).trim();
const cardText = () => w.repo.read(w.tree, "STORY-1");

/** STORY-1, Verified by CI, gets another commit, which CI passes too, and someone merges that on GitHub. */
async function laterMerged() {
  await writeFile(join(w.tree, "later.txt"), "story\n");
  git(w.tree, "add", "later.txt");
  git(w.tree, "commit", "-q", "-m", "Add later.txt");
  git(w.tree, "push", "-q", w.remote, `HEAD:refs/heads/${STORY_BRANCH}`);
  await world.checksAre(PASS);
  await world.mergedOnGithub();
}

/** Featra starts closing while `work` waits for CI's checks of that commit, which GitHub then gives: how `work` ended. */
async function closedAtChecks<T>(work: () => Promise<T>): Promise<T> {
  const file = join(w.gh.bin, "hold");
  await writeFile(file, "");
  await w.gh.change((s) => void (s.hold = { call: "pr checks", file }));
  const before = (await w.callsOf("pr checks")).length;
  const over = work();
  await until(async () => (await w.callsOf("pr checks")).length > before);
  const asked = (await w.gh.calls()).length;
  w.closing = true;
  await rm(file);
  const ended = await over;
  expect((await w.gh.calls()).slice(asked).map((c) => c.args)).toEqual([]);
  return ended;
}
async function startedAgain() {
  w.closing = false;
  await w.restart();
  await world.nextPoll();
}

describe("Featra closes while a story merged on GitHub settles", () => {
  it("leaves a story Done on another commit's pass as it is, and keeps it Done when it starts again", async () => {
    await world.inAcceptance(PASS);
    await world.accept();
    await laterMerged();
    const text = await cardText();
    await closedAtChecks(world.nextPoll);
    expect([await cardText(), isMerged(world.onFeature())]).toEqual([text, false]);
    await startedAgain();
    expect(world.onTheWay()).toEqual(STAYED_DONE);
  });

  it("leaves a story that waits for the user's Accept Verified", async () => {
    await world.inAcceptance(PASS);
    await laterMerged();
    const text = await cardText();
    await closedAtChecks(world.nextPoll);
    expect([await cardText(), isMerged(world.onFeature())]).toEqual([text, false]);
    expect(evidenceState(await w.read()).verified).toBe(true);
    await startedAgain();
    expect(world.onTheWay()).toEqual([true, "Acceptance", true, 1]);
  });

  it("tells the user who merges it then that it settles later", async () => {
    await world.inAcceptance(PASS);
    await world.accept();
    await laterMerged();
    const text = await cardText();
    const { remains } = await closedAtChecks(() => m.merges.merge(w.repo.main, "STORY-1"));
    expect(remains).toEqual([
      "STORY-1 is merged, but its folder and branch are still there. Featra removes them once the project can be read.",
      "Can't read the project's cards. Featra is closing.",
    ]);
    expect(await cardText()).toBe(text);
    await startedAgain();
    expect(world.onTheWay()).toEqual(STAYED_DONE);
  });

  it("doesn't fetch the merged commit any more", async () => {
    await world.done();
    await m.onFeature("other.txt", "other\n");
    git(w.repo.main, "push", "-q", w.remote, `${FEATURE_BRANCH}:${FEATURE_BRANCH}`);
    mergeOn(w.repo.git, w.remote, STORY_BRANCH, FEATURE_BRANCH);
    await world.mergedOnGithub("squash", true);
    const text = await cardText();
    const fetched: string[][] = [];
    m.gitRun = async (command, root, args, options) => {
      if (w.closing && args.includes("fetch")) fetched.push(args);
      return runGit(command, root, args, options);
    };
    m.onRetire = async () => void (w.closing = true);
    await world.nextPoll();
    expect(w.closing).toBe(true);
    expect([fetched, await cardText(), isMerged(world.onFeature())]).toEqual([[], text, false]);
    m.onRetire = undefined;
    await startedAgain();
    expect(world.onTheWay()).toEqual(STAYED_DONE);
  });
});

it("asks GitHub nothing about a run that ends in a merged story's folder while Featra closes", async () => {
  const checks = await world.accepted("node check.cjs");
  await world.mergedKept();
  const text = await cardText();
  const asked = (await w.gh.calls()).length;
  w.closing = true;
  await checks.rerun(w.repo.main, "STORY-1");
  await world.checksIdle();
  expect((await w.gh.calls()).slice(asked).map((c) => c.args)).toEqual([]);
  expect(await cardText()).toBe(text);
});
