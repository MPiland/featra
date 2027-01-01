/**
 * BUG-153: Featra closes while GitHub hasn't answered what it was asked. Closing waits for no answer, and the chats end
 * first, so their agents are told to stop while there is still time. The real services and git; only GitHub (`gh`), the
 * Agent SDK's `query` and the clock are stood in for.
 */
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CHAT_MESSAGES,
  DEFAULT_CONFIG,
  isMerged,
  parseCard,
  toIso,
  withCheckEvidence,
  type Card,
} from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import type { Connection } from "../src/api.ts";
import { createServices } from "../src/services.ts";
import { PASS } from "./accepted-world.ts";
import { bareRemote } from "./bare-remote.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh } from "./fake-gh.ts";
import { fakeClaude } from "./fake-query.ts";
import { manualClock } from "./manual-clock.ts";
import { FEATURE_BRANCH, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { until } from "./until.ts";

const PR = "https://github.com/acme/app/pull/1";
const connection: Connection = { push: () => {}, keep: () => {}, unwatch: () => false };

let repo: CardRepo;
let tree: string;
let gh: FakeGh;
let hold: string;
let clock: ReturnType<typeof manualClock>;
let claude: ReturnType<typeof fakeClaude>;
let services: ReturnType<typeof createServices>;

const ask = (method: string, params: object) =>
  services.api(method as Parameters<typeof services.api>[0], params, 1, connection);

/** Featra running, with a chat whose agent is in the middle of its turn. */
async function start() {
  const allowed = createAllowedProjects();
  allowed.set([repo.main]);
  claude = fakeClaude();
  services = createServices({
    allowed,
    log: () => {},
    now: clock.now,
    dataDir: join(repo.root, "data"),
    claude: claude.deps,
    ghCommand: gh.command,
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    prTimers: clock.timers,
  });
  const { id } = (await ask("chat.start", { dir: repo.main, role: "developer" })) as { id: string };
  await ask("chat.send", { id, text: "Build it" });
  await until(() => claude.runs[0]?.heard.length === 1);
}

/** The story in its folder as `story`, with Featra's own `config`, and GitHub holding back its answer to `call`. */
async function given(story: Card, config: string, call: string, prs: "open" | "none") {
  await writeFile(join(repo.main, ".featra", "config.yaml"), `version: 1\nchecksWhere: local\n${config}\n`);
  await repo.write(tree, story);
  await gh.change((s) => {
    s.hold = { call, file: hold };
    if (prs === "none") s.prs = [];
  });
  await start();
  await until(async () => {
    clock.advance(120_000);
    return (await gh.calls()).some((c) => c.args.join(" ").includes(call));
  });
}

const merged = () => isMerged(parseCard(repo.show(repo.main, FEATURE_BRANCH, "STORY-1")));

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, storyCard("Ready"));
  repo.commit(repo.main, "plan");
  const remote = bareRemote(join(repo.root, "github.com", "acme", "app.git"));
  repo.git(repo.main, "remote", "add", "origin", remote);
  repo.git(repo.main, "branch", FEATURE_BRANCH);
  await repo.commitOn(FEATURE_BRANCH, (at) => writeFile(join(at, "feature.txt"), "one\n"), "feature work");
  tree = repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
  await writeFile(join(tree, "work.txt"), "story\n");
  await repo.write(tree, storyCard("In Review", { pr: PR }));
  repo.commit(tree, "work");
  repo.git(repo.main, "push", "-q", "origin", "main", FEATURE_BRANCH, STORY_BRANCH);
  clock = manualClock(Date.parse("2026-12-31T10:00:00Z"));
  const pr = { number: 1, url: PR, head: STORY_BRANCH, base: FEATURE_BRANCH, state: "OPEN" as const, checks: PASS };
  gh = await fakeGh({ remote, prs: [pr], next: 2 });
  hold = join(gh.bin, "hold");
  await writeFile(hold, "");
});
afterEach(async () => {
  await rm(hold, { force: true });
  await services.close();
  await gh.dispose();
  await repo.dispose();
});

/** A story its checks passed on, which merges on its own. */
const ready = () => {
  const head = repo.git(tree, "rev-parse", "HEAD").trim();
  const passed = { passed: true, acs: [{ ac: 1, passed: true }], head };
  return withCheckEvidence(storyCard("In Review", { pr: PR }), DEFAULT_CONFIG, passed, "system", toIso(clock.now()));
};

describe("closing Featra while GitHub hasn't answered (BUG-153)", () => {
  it("ends the chats' agents, and doesn't wait for the merge of a story that merges on its own", async () => {
    await given(ready(), "autoMerge: true", "pr merge", "open");
    await services.close();
    expect(existsSync(hold)).toBe(true);
    expect(claude.runs[0]).toMatchObject({ ended: true, closed: true });
    expect(merged()).toBe(false);
    const text = await repo.read(tree, "STORY-1");

    // GitHub merges it all the same, which Featra finds when it starts again.
    await rm(hold);
    await until(async () => (await gh.load()).prs[0]?.state === "MERGED");
    expect(await repo.read(tree, "STORY-1")).toBe(text);
    expect(merged()).toBe(false);
    expect(claude.runs).toHaveLength(1);
    await gh.change((s) => void delete s.hold);
    await start();
    await until(() => {
      clock.advance(120_000);
      return merged();
    });
  });

  it("doesn't wait for a story's PR to open", async () => {
    await given(
      storyCard("In Review"),
      "autoMerge: false\nopenStoryPrs: true",
      `pr list --head ${STORY_BRANCH}`,
      "none",
    );
    await services.close();
    expect(existsSync(hold)).toBe(true);
    expect(claude.runs[0]).toMatchObject({ ended: true, closed: true });
  });

  it("tells the agents to end before it waits for anything", async () => {
    await start();
    void services.close();
    expect(claude.runs[0]?.ended).toBe(true);
  });

  it("starts no agent once it closes, also not one asked for just before", async () => {
    await start();
    const asked = ask("chat.start", { dir: repo.main, role: "developer" }).then(
      () => "started",
      (err: Error) => err.message,
    );
    await services.close();
    expect(await asked).toBe(CHAT_MESSAGES.noChat);
    expect(claude.runs).toHaveLength(1);
  });
});
