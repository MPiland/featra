/**
 * BUG-137: Featra closes while an action waits for GitHub. Once GitHub answers, the action asks it for nothing more and
 * reads and writes nothing of the project, whose index a scan would open again. What GitHub did by then stands, and
 * settles when Featra starts again. The real services; only GitHub (`gh`) and the clock are stood in for.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  evidenceState,
  parseCard,
  serializeCard,
  toIso,
  withCheckEvidence,
  withScenarios,
  withUatResult,
  withUatStarted,
  type Card,
} from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import type { Connection } from "../src/api.ts";
import type { Timers } from "../src/inbox.ts";
import { FOCUS_SETTLE_MS } from "../src/pr-poller.ts";
import { createServices } from "../src/services.ts";
import { PASS } from "./accepted-world.ts";
import { bareRemote } from "./bare-remote.ts";
import { card, cardPath, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { countedGit } from "./counted-git.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh, type FakeGhState } from "./fake-gh.ts";
import { manualClock } from "./manual-clock.ts";
import { FEATURE_BRANCH, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { until } from "./until.ts";

const DONE_BRANCH = "feature/2-done";
const urlOf = (n: number) => `https://github.com/acme/app/pull/${n}`;
const connection: Connection = { push: () => {}, keep: () => {}, unwatch: () => false };

let repo: CardRepo;
let tree: string;
let gh: FakeGh;
let clock: ReturnType<typeof manualClock>;
let services: ReturnType<typeof createServices>;
/** The waits for the next read of the stories' PRs and of the features', the only ones without a name. */
let nextReads: Set<unknown>;
/** The reads of git the project's scans made. */
let reads: string[];
let logs: string[];

/** The clock's timers, which keep `nextReads`. */
function readTimers(): Timers {
  const waits = new Set<unknown>();
  nextReads = waits;
  const { set, clear } = clock.timers;
  return {
    set(run, ms, what) {
      const timer = set(() => {
        waits.delete(timer);
        return run();
      }, ms);
      if (what === undefined && ms > FOCUS_SETTLE_MS) waits.add(timer);
      return timer;
    },
    clear(timer) {
      waits.delete(timer);
      clear(timer);
    },
  };
}
/**
 * Whether no PR is being read: each of the two waits for its next read only once the last is over. Closing doesn't wait
 * for one, so a `gh` it had started just before could write its call down only after.
 */
const nothingRead = () => nextReads.size === 2;

function start() {
  logs = [];
  const { git, calls } = countedGit();
  reads = calls;
  const allowed = createAllowedProjects();
  allowed.set([repo.main]);
  services = createServices({
    allowed,
    log: (line) => void logs.push(line),
    now: clock.now,
    dataDir: join(repo.root, "data"),
    repoGit: git,
    ghCommand: gh.command,
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    prTimers: readTimers(),
  });
}

const ask = (method: string, id: string, more: object = {}) =>
  services.api(method as Parameters<typeof services.api>[0], { dir: repo.main, id, ...more }, 1, connection);
const callsOf = async (kind: string) => (await gh.calls()).filter((c) => c.args.join(" ").startsWith(kind));
const onBranch = (branch: string, id: string) => parseCard(repo.show(repo.main, branch, id));

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await writeFile(join(repo.main, ".featra", "config.yaml"), "version: 1\nchecksWhere: ci\nautoMerge: false\n");
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, card("FEAT-2", "feature", null, "active"));
  await repo.write(repo.main, storyCard("Ready"));
  repo.commit(repo.main, "plan");
  const remote = bareRemote(join(repo.root, "github.com", "acme", "app.git"));
  repo.git(repo.main, "remote", "add", "origin", remote);
  repo.git(repo.main, "branch", FEATURE_BRANCH);
  repo.git(repo.main, "branch", DONE_BRANCH);
  await repo.commitOn(FEATURE_BRANCH, (at) => writeFile(join(at, "feature.txt"), "one\n"), "feature work");
  await repo.commitOn(
    DONE_BRANCH,
    async (at) => {
      await writeFile(join(at, "done.txt"), "two\n");
      await repo.write(at, card("FEAT-2", "feature", null, "active", { pr: urlOf(2) }));
      await repo.write(at, card("STORY-2", "story", "FEAT-2", "Done"));
    },
    "finished work",
  );
  tree = repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
  await repo.write(tree, storyCard("Acceptance", { pr: urlOf(1) }));
  await writeFile(join(tree, "work.txt"), "story\n");
  repo.commit(tree, "work");
  repo.git(repo.main, "push", "-q", "origin", "main", FEATURE_BRANCH, STORY_BRANCH, DONE_BRANCH);
  const pr = { state: "OPEN" as const, checks: PASS };
  const prs = [
    { ...pr, number: 1, url: urlOf(1), head: STORY_BRANCH, base: FEATURE_BRANCH },
    { ...pr, number: 2, url: urlOf(2), head: DONE_BRANCH, base: "main" },
  ];
  gh = await fakeGh({ remote, prs, next: 3 });
  clock = manualClock(Date.parse("2026-12-29T10:00:00Z"));
  start();
});
afterEach(async () => {
  await services.close();
  await gh.dispose();
  await repo.dispose();
});

/** STORY-1 Verified by CI. */
const verified = () =>
  until(async () => {
    clock.advance(120_000);
    return evidenceState(parseCard(await repo.read(tree, "STORY-1"))).verified;
  });

/** The same, and accepted by the user, which opens its feature's PR. */
async function accepted() {
  await verified();
  await ask("story.accept", "STORY-1");
  await until(() => onBranch(FEATURE_BRANCH, "FEAT-1").pr !== null);
}

/** `gh` answers each call with `held` in it once the file returned is gone. */
async function holding(held: string) {
  const file = join(gh.bin, "hold");
  await writeFile(file, "");
  await gh.change((s) => void (s.hold = { call: held, file }));
  return file;
}
const isHeld = async (held: string) => (await gh.calls()).some((c) => c.args.join(" ").includes(held));

/** Featra started again with settings `yaml`, GitHub not answering yet whether a PR can merge: the file that holds it. */
async function startHeld(yaml: string) {
  await services.close();
  await writeFile(join(repo.main, ".featra", "config.yaml"), `version: 1\nchecksWhere: ci\n${yaml}\n`);
  const file = await holding("mergeable");
  start();
  await until(async () => {
    clock.advance(120_000);
    return isHeld("mergeable");
  });
  return file;
}
/** Closes Featra, lets GitHub answer once that began, and waits until `call` was run or kept from it, logged as `name`. */
async function closedThenAnswered(file: string, call = "pr merge", name = call) {
  const closing = services.close();
  await rm(file);
  await closing;
  await until(async () => logs.includes(`gh ${name} wasn't run: Featra is closing`) || (await isHeld(call)));
}

/**
 * Closes Featra while `action` alone waits for `gh`'s answer to `held`, then lets GitHub answer: how the action ended,
 * once it is over, and that it asked GitHub for nothing more, and read nothing.
 */
async function closedDuring(held: NonNullable<FakeGhState["hold"]>["call"], action: () => Promise<unknown>) {
  const file = await holding(held);
  const before = (await gh.calls()).length;
  const over = action().then(
    (value) => ({ value }),
    (err: Error) => ({ refused: err.message }),
  );
  await until(async () => (await gh.calls()).length > before && (await isHeld(held)) && nothingRead());
  await services.close();
  const asked = (await gh.calls()).length;
  const read = reads.length;
  await rm(file);
  const ended = await over;
  expect(reads.slice(read)).toEqual([]);
  expect((await gh.calls()).slice(asked).map((c) => c.args)).toEqual([]);
  return ended;
}

/** The call that opens a PR. */
const OPENS = "api repos/{owner}/{repo}/pulls";
const CLOSED = "Can't read the project's cards. Featra is closing.";

describe("closing Featra while an action waits for GitHub (BUG-137)", () => {
  it("settles the story GitHub merged when Featra starts again", async () => {
    await accepted();
    const text = await repo.read(tree, "STORY-1");
    const ended = await closedDuring("pr merge", () => ask("story.merge", "STORY-1"));
    expect(ended).toEqual({
      value: {
        remains: [
          "STORY-1 is merged, but its folder and branch are still there. Featra removes them once the project can be read.",
          CLOSED,
        ],
      },
    });
    expect(await repo.read(tree, "STORY-1")).toBe(text);
    start();
    await until(() => {
      clock.advance(120_000);
      return onBranch(FEATURE_BRANCH, "STORY-1").history.some((e) => e.field === "merged");
    });
  });

  it("doesn't ask GitHub to merge a story any more", async () => {
    await accepted();
    const ended = await closedDuring("mergeable", () => ask("story.merge", "STORY-1"));
    expect(ended).toHaveProperty("refused");
    expect(await callsOf("pr merge")).toEqual([]);
  });

  it("merges a story on its own only once Featra starts again", async () => {
    await accepted();
    const head = repo.git(tree, "rev-parse", "HEAD").trim();
    const proven = { passed: true, acs: [{ ac: 1, passed: true }], head };
    const story = parseCard(await repo.read(tree, "STORY-1"));
    await repo.write(tree, withCheckEvidence(story, DEFAULT_CONFIG, proven, "system", toIso(clock.now())));
    const file = await startHeld("autoMerge: true");
    const text = await repo.read(tree, "STORY-1");
    await closedThenAnswered(file);
    expect(await callsOf("pr merge")).toEqual([]);
    expect(await repo.read(tree, "STORY-1")).toBe(text);
    start();
    await until(() => {
      clock.advance(120_000);
      return onBranch(FEATURE_BRANCH, "STORY-1").history.some((e) => e.field === "merged");
    });
  });

  it("doesn't open a feature's PR any more", async () => {
    await verified();
    const file = await holding(`pr list --head ${FEATURE_BRANCH}`);
    await ask("story.accept", "STORY-1");
    await until(() => isHeld(`pr list --head ${FEATURE_BRANCH}`));
    await closedThenAnswered(file, OPENS, "api");
    expect(await callsOf(OPENS)).toEqual([]);
    expect(onBranch(FEATURE_BRANCH, "FEAT-1").pr).toBeNull();
  });

  it("doesn't ask for the checks of a feature's PR any more", async () => {
    await verified();
    const file = await holding(`pr view ${urlOf(3)}`);
    await ask("story.accept", "STORY-1");
    await until(() => isHeld(`pr view ${urlOf(3)}`));
    await closedThenAnswered(file, `pr checks ${urlOf(3)}`, "pr checks");
    expect(await callsOf(`pr checks ${urlOf(3)}`)).toEqual([]);
  });

  it("doesn't merge a feature that UAT accepted any more", async () => {
    const at = toIso(clock.now());
    const scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-2" };
    const ready = withScenarios(withUatStarted(onBranch(DONE_BRANCH, "FEAT-2"), at), [scenario], "session:chat-1", at);
    const run = withUatResult(ready, 0, scenario.title, "passed", at) as Card;
    await repo.commitOn(DONE_BRANCH, (on) => writeFile(join(on, cardPath("FEAT-2")), serializeCard(run)), "UAT");
    repo.git(repo.main, "push", "-q", "origin", DONE_BRANCH);
    const file = await startHeld("autoMerge: false\nuat: true");
    await closedThenAnswered(file);
    expect(await callsOf("pr merge")).toEqual([]);
    expect(onBranch("main", "FEAT-2").status).toBe("active");
  });

  it("changes nothing of a story it was abandoning", async () => {
    await verified();
    const { token } = (await ask("story.abandonCheck", "STORY-1")) as { token: string };
    const text = await repo.read(tree, "STORY-1");
    const ended = await closedDuring("pr close", () => ask("story.abandon", "STORY-1", { keep: true, token }));
    expect(ended).toEqual({ refused: `Its PR was closed. ${CLOSED}` });
    expect(await repo.read(tree, "STORY-1")).toBe(text);
  });

  it("settles the feature GitHub merged when Featra starts again", async () => {
    const ended = await closedDuring("pr merge", () => ask("feature.approve", "FEAT-2"));
    expect(ended).toHaveProperty("value");
    expect(onBranch("main", "FEAT-2").status).toBe("active");
    start();
    await until(() => {
      clock.advance(120_000);
      return onBranch("main", "FEAT-2").status === "done";
    });
  });
});
