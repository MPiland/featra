/**
 * A Tester's start that git refuses to record shows in the Inbox (BUG-66): a real repository with FEAT-1 on its branch,
 * checked out in a second worktree whose commit hook refuses, the real scanner, watches, card lane, UAT service and
 * Inbox watch (uat-world.ts). Only the chat manager is faked, and a test can make its start fail.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  parseCard,
  serializeCard,
  setStatus,
  TESTER_ROLE,
  UAT_MESSAGES,
  uatStatusOf,
  type Inbox,
  type Scenario,
} from "@featra/work-format";
import { watchInbox } from "../src/api-inbox.ts";
import type { Connection } from "../src/api-types.ts";
import { createUatStalled } from "../src/uat-stalled.ts";
import { cardPath } from "./card-repo.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { BRANCH, uatWorld, type UatWorld } from "./uat-world.ts";

let w: UatWorld;
let side: string;

withoutInheritedGitConfig();

beforeEach(async () => {
  w = await uatWorld();
  await w.start({ story1: "In Progress" });
  side = join(w.repo.root, "side");
  w.repo.git(w.repo.main, "worktree", "add", "-q", side, BRANCH);
});

afterEach(async () => {
  await w.dispose();
});

const dir = () => w.repo.main;
const ONE: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
const stalled = () => w.uat.watchStalled(() => {}).stalled;

const hooks = () => join(w.repo.root, "hooks");
/** How many commits the hook refused. */
const refusals = async () => (await readFile(join(hooks(), "refused"), "utf8").catch(() => "")).length;

/** The checkout's commit hook refuses a commit whose message has `words`, printing `say` (lines), and counts it. */
async function refuse(words: string, say: readonly string[] = ["Not now"]) {
  await mkdir(hooks(), { recursive: true });
  const count = `printf x >> "${join(hooks(), "refused").replaceAll("\\", "/")}"`;
  const print = `printf '%s\\n' ${say.map((l) => `'${l}'`).join(" ")} >&2`;
  const hook = `#!/bin/sh\nif grep -q "${words}" "$1"; then ${count}; ${print}; exit 1; fi\nexit 0\n`;
  await writeFile(join(hooks(), "commit-msg"), hook, { mode: 0o755 });
  w.repo.git(dir(), "config", "core.hooksPath", hooks());
}

const allow = () => w.repo.git(dir(), "config", "--unset", "core.hooksPath");

/** STORY-1 at `status`, committed in the checkout, as its developer would. */
async function storyTo(status: string) {
  const file = join(side, cardPath("STORY-1"));
  const story = parseCard(await readFile(file, "utf8"));
  await writeFile(file, serializeCard(setStatus(story, status, "developer", "2026-12-01T11:00:00Z")));
  w.repo.git(side, "commit", "-q", "-m", `STORY-1 ${status}`, "--", cardPath("STORY-1"));
  await w.settle();
}

/** The one item, FEAT-1's, with git's reason `why` on its own: the Inbox says the rest (PR #146 visual review). */
function expectStalled(why: string) {
  const [item, ...more] = stalled();
  expect(more).toEqual([]);
  expect(item).toMatchObject({ project: dir(), feature: "FEAT-1", title: "Ship it", since: "2026-12-01T10:00:00Z" });
  expect(item?.why).toBe(why);
}

describe("BUG-66: a Tester's start that git refuses to record shows in the Inbox", () => {
  it("lists the feature with git's reason, and Try again starts the Tester once the checkout takes it", async () => {
    await refuse("being written");
    await storyTo("Done");
    expect(w.started).toEqual([]);
    expect(uatStatusOf(w.onBranch())).toBeNull();
    expectStalled("Not now");

    await expect(w.uat.retry(dir(), "FEAT-1")).rejects.toThrow("Not now");
    expectStalled("Not now");
    expect(await refusals()).toBe(2);

    allow();
    await w.uat.retry(dir(), "FEAT-1");
    expect(w.started).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(stalled()).toEqual([]);
  });

  it("lists a Tester that didn't start when git refuses to record that, leaving the card writing", async () => {
    await refuse("didn't start");
    w.startFails = "The provider isn't signed in.";
    await storyTo("Done");
    expect(w.started).toEqual([]);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expectStalled("Not now");

    w.startFails = null;
    await w.uat.retry(dir(), "FEAT-1");
    expect(w.started).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(stalled()).toEqual([]);
  });

  it("doesn't try again on its own in the checkout that refused, where each try would start the next", async () => {
    await refuse("being written");
    await storyTo("Done");
    for (let i = 0; i < 5; i++) await w.settle();
    expect(await refusals()).toBe(1);
    expectStalled("Not now");
  });

  it("keeps the last lines of a hook's long reason, without its blank lines", async () => {
    const input = ["⧗ input: FEAT-1: UAT scenarios being written", "", "  body"];
    const lint = ["✖ subject may not be empty", "✖ type may not be empty", ""];
    const end = ["✖ found 2 problems, 0 warnings", "ⓘ Get help: https://example.com/commitlint", "", "x", "y"];
    await refuse("being written", [...input, ...lint, ...end]);
    await storyTo("Done");
    expect(await refusals()).toBe(1);
    expectStalled(["…", ...lint.filter(Boolean), ...end.filter(Boolean)].join("\n"));
  });

  it("drops the item once the feature leaves UAT", async () => {
    await refuse("being written");
    await storyTo("Done");
    expectStalled("Not now");
    await storyTo("In Progress");
    expect(stalled()).toEqual([]);
    expect(w.started).toEqual([]);
  });

  it("tells the Inbox's watch, and tells it again once the item goes", async () => {
    const pushes: Inbox[] = [];
    const connection: Connection = {
      push: (_e, _id, data) => pushes.push(data as Inbox),
      keep: () => {},
      unwatch: () => true,
    };
    const chats = { ready: async () => {}, watchInbox: () => ({ inbox: { items: [] }, stop: () => {} }) };
    const deps = { chats, allowed: { has: () => true }, allow: (d: string) => d, uat: w.uat };
    expect(await watchInbox(deps, { dir: dir(), waitMs: 0 }, 1, connection)).toEqual({ items: [] });

    await refuse("being written");
    await storyTo("Done");
    expect(pushes.at(-1)?.stalled?.map((s) => s.feature)).toEqual(["FEAT-1"]);

    allow();
    await w.uat.retry(dir(), "FEAT-1");
    expect(pushes.at(-1)?.stalled).toBeUndefined();
  });
});

/** The start is recorded, the Tester doesn't start, and git refuses to record that: the card says `writing`. */
async function leftWriting() {
  await refuse("didn't start");
  w.startFails = "The provider isn't signed in.";
  await storyTo("Done");
  expect(uatStatusOf(w.onBranch())).toBe("writing");
  expectStalled("Not now");
  w.startFails = null;
}

describe("BUG-66: what a refused start leaves stays retryable, and no more (PR #146 review)", () => {
  it("drops the item once a Tester started from New chat saves, and Try again is then refused", async () => {
    await leftWriting();
    const tester = await w.chats.start(dir(), TESTER_ROLE, "FEAT-1");
    await w.uat.save(dir(), { feature: "FEAT-1", scenarios: [ONE] }, tester);
    expect(stalled()).toEqual([]);
    await expect(w.uat.retry(dir(), "FEAT-1")).rejects.toThrow(UAT_MESSAGES.notStuck("FEAT-1"));
    expect(uatStatusOf(w.onBranch())).toBe("ready");
    expect(w.started).toHaveLength(1);
  });

  it("refuses Try again while a Tester chat is on a feature that says writing", async () => {
    await leftWriting();
    await w.chats.start(dir(), TESTER_ROLE, "FEAT-1");
    await expect(w.uat.retry(dir(), "FEAT-1")).rejects.toThrow(UAT_MESSAGES.notStuck("FEAT-1"));
    expect(w.started).toHaveLength(1);
  });

  it("starts the Tester after a restart on a card left writing with no Tester chat", async () => {
    await leftWriting();
    allow();
    await w.restart();
    expect(w.started).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(stalled()).toEqual([]);
  });

  it("tries again on its own once a new commit lands where it was refused", async () => {
    await refuse("being written");
    await storyTo("Done");
    expectStalled("Not now");
    allow();
    await writeFile(join(side, "notes.txt"), "more\n");
    w.repo.git(side, "add", "notes.txt");
    w.repo.git(side, "commit", "-q", "-m", "More notes");
    await w.settle();
    expect(w.started).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(stalled()).toEqual([]);
  });

  it("starts the Tester on Try again when only an earlier run's Tester chat is still listed", async () => {
    w.others = [{ id: "tester-0", role: TESTER_ROLE, card: "FEAT-1", startedAt: "2026-11-30T10:00:00Z" }];
    await leftWriting();
    await w.uat.retry(dir(), "FEAT-1");
    expect(w.started).toHaveLength(1);
    expect(uatStatusOf(w.onBranch())).toBe("writing");
    expect(stalled()).toEqual([]);
  });

  it("waits for the saved chats before it starts a Tester on a card that says writing", async () => {
    await storyTo("Done");
    expect(w.started).toHaveLength(1);
    w.loading = true;
    await w.restart();
    expect(w.started).toHaveLength(1);
    expect(w.loading).toBe(false);
  });

  it("asks for the Tester chats again in the card lane, where it starts one", async () => {
    await leftWriting();
    const list = w.chats.list;
    let calls = 0;
    w.chats.list = (d) => {
      const listed = list(d);
      if (++calls === 1) w.started.push({ dir: dir(), role: TESTER_ROLE, card: "FEAT-1", id: "from-new-chat" });
      return listed;
    };
    await w.uat.retry(dir(), "FEAT-1");
    expect(w.started.map((c) => c.id)).toEqual(["from-new-chat"]);
  });

  it("holds no start back where no checkout has the branch: nothing there can loop", () => {
    const own = createUatStalled(() => new Date("2026-12-01T10:00:00Z"));
    own.set(dir(), { id: "FEAT-1", title: "Ship it" }, new Error("Not now"), null);
    expect(own.refusedAt(dir(), "FEAT-1", null)).toBe(false);
    own.set(dir(), { id: "FEAT-1", title: "Ship it" }, new Error("Not now"), "side\0abc");
    expect(own.refusedAt(dir(), "FEAT-1", "side\0abc")).toBe(true);
    expect(own.refusedAt(dir(), "FEAT-1", "side\0def")).toBe(false);
  });
});
