/**
 * BUG-137: Featra closes right after it merged a story on this computer, before the story settled. The merge stands, and
 * the story's folder and branch go when Featra starts again. The real services and git; only the clock is stood in for.
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { DEFAULT_CONFIG, isMerged, parseCard, withCheckEvidence } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import type { Connection } from "../src/api.ts";
import { createRepoGit, type RepoGit } from "../src/repo-git.ts";
import { createServices } from "../src/services.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { manualClock } from "./manual-clock.ts";
import { FEATURE_BRANCH, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { until } from "./until.ts";

const connection: Connection = { push: () => {}, keep: () => {}, unwatch: () => false };
let repo: CardRepo;
let tree: string;
let clock: ReturnType<typeof manualClock>;
let services: ReturnType<typeof createServices>;
let logs: string[];
/** Hears each read of git by a scan, before it runs. */
let onRead: () => void;

const merged = () => isMerged(parseCard(repo.show(repo.main, FEATURE_BRANCH, "STORY-1")));

function start() {
  const allowed = createAllowedProjects();
  allowed.set([repo.main]);
  const repoGit = Object.fromEntries(
    Object.entries(createRepoGit()).map(([name, read]: [string, (...args: unknown[]) => unknown]) => [
      name,
      (...args: unknown[]) => {
        onRead();
        return read(...args);
      },
    ]),
  ) as unknown as RepoGit;
  services = createServices({
    allowed,
    log: (line) => void logs.push(line),
    now: clock.now,
    dataDir: join(repo.root, "data"),
    repoGit,
    prTimers: clock.timers,
  });
}

beforeEach(async () => {
  logs = [];
  onRead = () => {};
  repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, storyCard("Ready"));
  repo.commit(repo.main, "plan");
  repo.git(repo.main, "branch", FEATURE_BRANCH);
  await repo.commitOn(FEATURE_BRANCH, (at) => writeFile(join(at, "feature.txt"), "one\n"), "feature work");
  tree = repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
  await writeFile(join(tree, "work.txt"), "story\n");
  await repo.write(tree, storyCard("In Review"));
  repo.commit(tree, "work");
  clock = manualClock(Date.parse("2026-12-29T10:00:00Z"));
  const head = repo.git(tree, "rev-parse", "HEAD").trim();
  const passed = { passed: true, acs: [{ ac: 1, passed: true }], head };
  const at = new Date(clock.now()).toISOString();
  await repo.write(tree, withCheckEvidence(storyCard("In Review"), DEFAULT_CONFIG, passed, "system", at));
});
afterEach(async () => {
  await services.close();
  await repo.dispose();
});

it.each([
  ["by itself", true],
  ["by the user's click", false],
])("settles a story that merged %s as Featra closed when Featra starts again", async (_how, autoMerge) => {
  await writeFile(
    join(repo.main, ".featra", "config.yaml"),
    `version: 1\nchecksWhere: local\nautoMerge: ${autoMerge}\n`,
  );
  let closing: Promise<unknown> | undefined;
  onRead = () => {
    if (merged()) closing ??= services.close();
  };
  start();
  const click = autoMerge
    ? null
    : services.api("story.merge", { dir: repo.main, id: "STORY-1" }, 1, connection).catch((err: unknown) => err);
  await until(() => closing !== undefined);
  await click;
  await closing;
  expect(merged()).toBe(true);

  onRead = () => {};
  start();
  await until(() => {
    clock.advance(120_000);
    return !existsSync(tree) && repo.git(repo.main, "branch", "--list", STORY_BRANCH).trim() === "";
  });
  expect(merged()).toBe(true);
});
