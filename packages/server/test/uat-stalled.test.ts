/**
 * A Tester's start that git refuses to record shows in the Inbox (BUG-66): a real repository with FEAT-1 on its branch,
 * checked out in a second worktree whose commit hook refuses, the real scanner, watches, card lane, UAT service and
 * Inbox watch (uat-world.ts). Only the chat manager is faked, and a test can make its start fail.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCard, serializeCard, setStatus, UAT_MESSAGES, uatStatusOf, type Inbox } from "@featra/work-format";
import { watchInbox } from "../src/api-inbox.ts";
import type { Connection } from "../src/api-types.ts";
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
const stalled = () => w.uat.watchStalled(() => {}).stalled;

const hooks = () => join(w.repo.root, "hooks");
/** How many commits the hook refused. */
const refusals = async () => (await readFile(join(hooks(), "refused"), "utf8").catch(() => "")).length;

/** The checkout's commit hook refuses a commit whose message has `words`, saying "Not now", and counts it. */
async function refuse(words: string) {
  await mkdir(hooks(), { recursive: true });
  const count = `printf x >> "${join(hooks(), "refused").replaceAll("\\", "/")}"`;
  const hook = `#!/bin/sh\nif grep -q "${words}" "$1"; then ${count}; echo "Not now" >&2; exit 1; fi\nexit 0\n`;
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

function expectStalled(why: string) {
  const [item, ...more] = stalled();
  expect(more).toEqual([]);
  expect(item).toMatchObject({ project: dir(), feature: "FEAT-1", title: "Ship it", since: "2026-12-01T10:00:00Z" });
  expect(item?.why.startsWith(UAT_MESSAGES.notCommitted("FEAT-1", "").trim())).toBe(true);
  expect(item?.why).toContain(why);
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
