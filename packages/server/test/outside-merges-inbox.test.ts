/**
 * A story's PR merged on GitHub outside Featra, as the Inbox tells it (BUG-94, BUG-100): what Featra couldn't remove
 * after it, or what in the story's folder keeps it from showing as merged. Through the server's API as the window
 * calls it, with real services, git and cards; GitHub (the fake `gh` over a bare remote) and the clock are faked.
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { isMerged, parseCard, type Inbox, type WorkList } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import type { Connection } from "../src/api.ts";
import { REMOVE_NOTES } from "../src/merge-git.ts";
import { createServices } from "../src/services.ts";
import { bareRemote } from "./bare-remote.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh } from "./fake-gh.ts";
import { manualClock, MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import type { MergeWorld } from "./story-merge-world.ts";
import { FEATURE_BRANCH, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { rebase, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

const PR = "https://github.com/acme/app/pull/1";
const said = (items: Inbox["outside"]) => items?.map((i) => [i.project, i.story]);
let repo: CardRepo;
let gh: FakeGh;
let remote: string;
let tree: string;
let clock: ReturnType<typeof manualClock>;
let app: ReturnType<typeof featra>;

/** Featra with the project open, and what its window has been pushed. */
function featra() {
  clock = manualClock(Date.parse("2026-11-12T10:00:00Z"));
  const allowed = createAllowedProjects();
  allowed.set([repo.main]);
  const services = createServices({
    allowed,
    log: () => {},
    now: clock.now,
    ghCommand: gh.command,
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    prTimers: clock.timers,
  });
  const pushed: { event: string; watch: number; data: unknown }[] = [];
  const connection: Connection = {
    push: (event, watch, data) => void pushed.push({ event, watch, data }),
    keep: () => {},
    unwatch: () => false,
  };
  let asked = 0;
  const ask = (method: string, params: unknown) =>
    services.api(method as Parameters<typeof services.api>[0], params, ++asked, connection);
  const latest = (event: string): unknown => pushed.findLast((p) => p.event === event)?.data;
  const story = () =>
    (latest("work.list") as WorkList | undefined)?.epics
      .flatMap((e) => e.features.flatMap((f) => f.stories))
      .find((s) => s.id === "STORY-1");
  return {
    ask,
    close: () => services.close(),
    allowed,
    /** What the Inbox of project `dir` alone says of merges made outside Featra, now and later. */
    async inboxOf(dir: string) {
      const watch = asked + 1;
      const first = (await ask("inbox.watch", { dir, waitMs: 0 })) as Inbox;
      return () => ((pushed.findLast((p) => p.watch === watch)?.data as Inbox | undefined) ?? first).outside;
    },
    /** What the Inbox was last told of merges made outside Featra. */
    told: () => (latest("inbox.list") as Inbox | undefined)?.outside,
    async open() {
      const inbox = (await ask("inbox.watch", { waitMs: 0 })) as Inbox;
      await ask("work.watch", { dir: repo.main });
      return inbox;
    },
    /** STORY-1's PR was read as open, and each project's next reads wait on the clock: the stories' and the features'. */
    read: () => until(() => story()?.prStatus?.state === "open" && clock.timersSet() === 2 * allowed.dirs().length),
  };
}

const onFeature = () => parseCard(repo.show(repo.main, FEATURE_BRANCH, "STORY-1"));

/** The PR is merged on GitHub, and Featra's next read of it is due. */
async function mergedOnGithub() {
  mergeOutside(repo, remote);
  await gh.change((s) => {
    s.prs[0]!.state = "MERGED";
  });
  clock.advance(2 * MINUTE);
}

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, storyCard("Ready"));
  repo.commit(repo.main, "plan");
  remote = bareRemote(join(repo.root, "github.com", "acme", "app.git"));
  repo.git(repo.main, "remote", "add", "origin", remote);
  repo.git(repo.main, "branch", FEATURE_BRANCH);
  await repo.commitOn(FEATURE_BRANCH, (at) => writeFile(join(at, "feature.txt"), "feature\n"), "feature");
  tree = repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
  await writeFile(join(tree, "work.txt"), "story\n");
  repo.commit(tree, "work");
  repo.git(repo.main, "push", "-q", "origin", FEATURE_BRANCH, STORY_BRANCH);
  await repo.write(tree, storyCard("In Review", { pr: PR }));
  gh = await fakeGh({ remote, prs: [{ number: 1, url: PR, head: STORY_BRANCH, base: FEATURE_BRANCH, state: "OPEN" }] });
  app = featra();
});
afterEach(async () => {
  await app.close();
  await gh.dispose();
  await repo.dispose();
});

it("says in the Inbox what stayed after a merge on GitHub, also after a restart, until it is dismissed (BUG-94)", async () => {
  expect((await app.open()).outside).toBeUndefined();
  await app.read();
  await writeFile(join(tree, "draft.txt"), "unsaved\n");
  await mergedOnGithub();
  await until(() => app.told() !== undefined);
  const item = {
    project: repo.main,
    story: "STORY-1",
    title: "Open a PR",
    since: "2026-11-12T10:02:00Z",
    notes: [REMOVE_NOTES.kept(tree), REMOVE_NOTES.branch(STORY_BRANCH), REMOVE_NOTES.remote(STORY_BRANCH)],
  };
  expect(app.told()).toEqual([item]);
  expect(isMerged(onFeature())).toBe(true);

  await app.close();
  app = featra();
  const first = await app.open();
  await until(() => first.outside !== undefined || app.told() !== undefined);
  expect(first.outside ?? app.told()).toEqual([item]);
  await app.ask("outside.dismiss", { dir: repo.main, id: "STORY-1" });
  expect(app.told()).toBeUndefined();
  expect(existsSync(join(tree, "draft.txt"))).toBe(true);
});

it("says in the Inbox what a story merged on GitHub waits for, then settles it once that is done (BUG-100)", async () => {
  await app.open();
  await app.read();
  repo.git(tree, "commit", "-q", "-am", "its card");
  repo.git(tree, "push", "-q", "origin", STORY_BRANCH);
  rebase({ w: { repo, tree } } as MergeWorld);
  await mergedOnGithub();
  await until(() => app.told() !== undefined);
  expect(app.told()).toMatchObject([
    { story: "STORY-1", notes: [UNFINISHED, "Until then, it isn't shown as merged here."] },
  ]);
  expect(existsSync(tree)).toBe(true);
  expect(isMerged(onFeature())).toBe(false);

  repo.git(tree, "rebase", "--abort");
  await until(() => app.told() === undefined);
  await until(() => clock.timersSet() === 2);
  clock.advance(2 * MINUTE);
  await until(() => !existsSync(tree));
  // The read that settled it has ended.
  await until(() => clock.timersSet() === 2);
  expect(isMerged(onFeature())).toBe(true);
  expect(repo.git(repo.main, "branch", "--list", STORY_BRANCH).trim()).toBe("");
  expect(app.told()).toBeUndefined();
});

it("says it once with two folders of the repository open, and in the Inbox of each (BUG-105)", async () => {
  const other = repo.worktree("other", "other", "HEAD");
  app.allowed.set([repo.main, other]);
  await app.open();
  await app.read();
  await writeFile(join(tree, "draft.txt"), "unsaved\n");
  await mergedOnGithub();
  await until(() => app.told() !== undefined);
  const inMain = await app.inboxOf(repo.main);
  const inOther = await app.inboxOf(other);
  await until(() => inMain() !== undefined && inOther() !== undefined);
  expect(said(inMain())).toEqual([[repo.main, "STORY-1"]]);
  expect(said(inOther())).toEqual([[other, "STORY-1"]]);
  expect(said((await app.open()).outside)).toEqual([[repo.main, "STORY-1"]]);

  // The other folder still has it once the first is closed, and its Dismiss is for both.
  app.allowed.set([other]);
  await until(() => said(app.told())?.[0]?.[0] === other);
  expect(said(app.told())).toEqual([[other, "STORY-1"]]);
  await app.ask("outside.dismiss", { dir: other, id: "STORY-1" });
  expect(app.told()).toBeUndefined();
});
