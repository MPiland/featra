/**
 * BUG-111: while a worktree's registration stays half made, as after a crash, git can't list the project's worktrees and
 * no scan can read the project. Start and Merge, by the user or the Dev Lead, are then refused with git's own words, never
 * as a card that is gone, and the project isn't read a second time at once. The real services, sockets and git, on a
 * watched project whose first scan worked; only the Agent SDK and the clock are faked. The watch's own test has a git
 * that says what a half-made registration makes it say.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError } from "../src/api-error.ts";
import { failed } from "../src/git-run.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner, type Scanner } from "../src/work-scan.ts";
import { createWorkWatches } from "../src/work-watch.ts";
import { card, cardRepo } from "./card-repo.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";
import { until } from "./until.ts";
import { silentWatch } from "./watch-spy.ts";

describe("with a registration that stays half made (BUG-111)", () => {
  let w: StoryWorld;
  let lead: Awaited<ReturnType<StoryWorld["devLead"]>>;
  beforeAll(async () => {
    w = await storyWorld({ watched: true });
    lead = await w.devLead();
    await w.repo.write(w.repo.main, card("FEAT-3", "feature", null, "approved"));
    await w.window.ask("work.list", { dir: w.dir });
    await halfRegister(w.repo);
  });
  afterAll(() => w.close());

  const window = (method: string, id: string) => () => w.window.ask(method, { dir: w.dir, id });
  it.each([
    ["Start of a story", window("story.start", "STORY-6")],
    ["Start of a feature", window("feature.start", "FEAT-3")],
    ["Merge", window("story.merge", "STORY-6")],
    ["the Dev Lead's start of a story", () => lead.agent.ask("story.spawn", { story: "STORY-6" })],
    ["the Dev Lead's request to merge", () => lead.agent.ask("story.requestMerge", { story: "STORY-6" })],
  ])("%s is refused in git's own words", async (_, ask) => {
    const answer = await ask();
    expect(answer.ok).toBe(false);
    expect(String(answer.error)).toMatch(/^Can't read the project's cards\. Git couldn't do its part\. It said: /);
    expect(String(answer.error)).toMatch(HALF_THERE);
  });

  it("has git's own failure in the log", () => {
    expect(w.logged.join("\n")).toMatch(/story\.merge refused: [^]*\(git worktree failed: fatal: /);
  });
});

/** How often a scan reads the project, and how `read` and `scan` answer, while git says `stderr`. */
async function readsWhile(stderr: string) {
  const repo = await cardRepo();
  const scanner = createScanner(createRepoGit());
  let broken = false;
  let reads = 0;
  const scan: Scanner["scan"] = async (...args) => {
    reads += 1;
    if (broken) throw failed("git worktree", { code: 128, stdout: "", stderr });
    return scanner.scan(...args);
  };
  const watches = createWorkWatches({ ...scanner, scan }, () => {}, silentWatch);
  try {
    await repo.write(repo.main, card("FEAT-1", "feature", null, "draft"));
    repo.commit(repo.main, "plan");
    const { stop } = await watches.watch(repo.main, () => {});
    // The watchers it started ask for one more look (BUG-12), which isn't one of those counted.
    await until(() => reads === 2);
    await watches.shown(repo.main);
    broken = true;
    reads = 0;
    const error: unknown = await watches.read(repo.main).catch((e: unknown) => e);
    const once = reads;
    const scanned = await watches.scan(repo.main);
    stop();
    return { error, once, scanned };
  } finally {
    watches.close();
    await scanner.close();
    await repo.dispose();
  }
}

describe("a watched project's scan that fails", () => {
  const HALF = "fatal: failed to read .git/worktrees/w3/commondir: No such file or directory\n";
  const OTHER = "fatal: unknown error occurred while reading the configuration files\n";

  it("isn't run again at once when git already waited for a half-made registration", async () => {
    const { error, once, scanned } = await readsWhile(HALF);
    expect(once).toBe(1);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      message: `Can't read the project's cards. Git couldn't do its part. It said: ${HALF.trim()}`,
      detail: `git worktree failed: ${HALF.trim()}`,
    });
    expect(scanned).toBeNull();
  });

  it("is still tried once more when git failed on something else (BUG-25)", async () => {
    expect(await readsWhile(OTHER)).toMatchObject({ once: 2 });
  });
});
