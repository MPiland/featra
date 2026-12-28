/**
 * BUG-103 review: a merge that conflicted when the story's session can't be told, its card can't be moved back, or
 * both. The user, the Dev Lead and the log hear all of it; the card's history never gets a path on this computer. The
 * real merge and auto-merge on a real repository (auto-merge-world.ts); only the chats, the clock and the disk's rename
 * (refused as Windows does for a file in use) are faked.
 */
import { rm } from "node:fs/promises";
import type * as FsPromises from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { MERGE_MESSAGES, notMergedOf, notMergedSummary } from "@featra/work-format";
import { agentWords } from "../src/folder-missing.ts";
import { StoryRefusal } from "../src/story-refusal.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { cardPath } from "./card-repo.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";
import { FEATURE_BRANCH, LEAD, SESSION, STORY_BRANCH } from "./story-merge-world.ts";

const disk = vi.hoisted(() => ({ held: false, failsOnce: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      if (!disk.held && !disk.failsOnce) return real.rename(...args);
      const [path, dest] = args.map(String);
      const [code, why] = disk.held ? ["EBUSY", "resource busy or locked"] : ["EIO", "i/o error"];
      disk.failsOnce = false;
      const message = `${code}: ${why}, rename '${path}' -> '${dest}'`;
      throw Object.assign(new Error(message), { code, syscall: "rename", path, dest });
    },
  };
});

const { m, w, autoMerge, proven, settled, stopAll } = autoMergeWorld();
afterEach(() => {
  disk.held = false;
  stopAll();
});

const ID = "STORY-1";
const FILES = ["work.txt"];
const TOLD = `Nothing was merged: work.txt conflict. ${ID}'s session was told, but its card couldn't be moved back.`;
const UNTOLD = `Nothing was merged: work.txt conflict. ${ID}'s session couldn't be told and its card couldn't be moved back.`;
const HELD = `${ID}-card.md can't be opened or changed. Another program may have it open`;

/** The story's merge, with its card's file held by another program until it ends. */
const heldMerge: typeof m.merges.merge = async (...args) => {
  disk.held = true;
  try {
    return await m.merges.merge(...args);
  } finally {
    disk.held = false;
  }
};
/** STORY-1 Proven at a commit whose work.txt conflicts with the feature branch's. */
async function conflicting(before = () => {}) {
  await m.start({ remote: false });
  await m.onFeature("work.txt", "feature's\n");
  before();
  await proven();
}
const refusal = (merge = m.merges.merge) =>
  merge(w.repo.main, ID).then(
    () => expect.unreachable("it merged"),
    (err: unknown) => err as StoryRefusal,
  );

describe("a conflicted merge whose card is held by another program (BUG-103)", () => {
  it.each([
    ["was told", null, TOLD],
    ["couldn't be told", new Error("The chat is gone."), UNTOLD],
  ])("names the files and the card in the way when its session %s", async (_, refuse, said) => {
    await conflicting();
    m.refuse = refuse;
    const err = await refusal(heldMerge);
    expect(err).toBeInstanceOf(StoryRefusal);
    expect(err.message.startsWith(`${said} `)).toBe(true);
    expect(err.message).toContain(HELD);
    expect(err.message).not.toContain("EBUSY");
    expect(m.logs).toContainEqual(expect.stringMatching(/^STORY-1's card couldn't be moved back .*: EBUSY: /));
    expect((await w.read()).status).toBe("In Review");
  });

  it.each([
    ["was told", null, TOLD],
    ["couldn't be told", new Error("The chat is gone."), UNTOLD],
  ])("tells the Dev Lead, and records it without the path, when its session %s", async (_, refuse, said) => {
    let auto!: ReturnType<typeof autoMerge>;
    await conflicting(() => {
      m.refuse = refuse;
      auto = autoMerge(heldMerge);
    });
    await settled(auto);
    expect(m.notices).toEqual([
      { chat: LEAD, notice: { story: ID, outcome: "not merged", summary: notMergedSummary(FEATURE_BRANCH, said) } },
    ]);
    expect(notMergedOf(await w.read())?.reason).toBe(said);
    const text = await w.repo.read(w.tree, ID);
    expect(text).not.toContain("can't be opened");
    expect(text).not.toContain(w.tree);
  });
});

describe("a conflicted merge whose session can't be told (BUG-103)", () => {
  it.each([
    ["doesn't take the message", () => void (m.refuse = new Error("The chat is gone."))],
    [
      "isn't there",
      () => {
        const gone = vi.spyOn(m.chats, "storySession").mockReturnValue(null);
        onTestFinished(() => gone.mockRestore());
      },
    ],
  ])("moves the story back and says to tell it, when the session %s", async (_, away) => {
    await conflicting();
    away();
    const { message } = await refusal();
    expect(message).toBe(MERGE_MESSAGES.conflict(ID, FILES, "In Progress", false));
    expect(message).toBe(
      `Nothing was merged: work.txt conflict. ${ID} is back in In Progress, but its session couldn't be told. Send it a message about the conflict.`,
    );
    expect((await w.read()).status).toBe("In Progress");
  });
});

describe("a conflicted merge whose card is saved at the second try (BUG-103)", () => {
  it("says the story is back, not that its card is in the way", async () => {
    await conflicting();
    disk.failsOnce = true;
    const { message } = await refusal();
    expect(disk.failsOnce).toBe(false);
    expect(message).toBe(MERGE_MESSAGES.conflict(ID, FILES, "In Progress"));
    expect((await w.read()).status).toBe("In Progress");
  });
});

describe("a conflicted merge whose story is gone by the time its card is written (BUG-103)", () => {
  it("says it wasn't moved, never an empty stage", async () => {
    await conflicting();
    const sending = vi.spyOn(m.chats, "send").mockImplementation(async (chat, text) => {
      m.sent.push({ chat, text });
      // Only the feature's branch has the card now, which nobody has checked out: there is nowhere to write it.
      for (const tree of [w.tree, w.repo.main]) await rm(dirname(join(tree, cardPath(ID))), { recursive: true });
    });
    onTestFinished(() => sending.mockRestore());
    const { message } = await refusal();
    expect(message).toBe(`${TOLD} The card or its folder isn't there any more.`);
    expect(m.sent.map((s) => s.chat)).toEqual([SESSION]);
  });

  it("says why the project can't be read when it can't, never that the card is gone (BUG-110)", async () => {
    await conflicting();
    const sending = vi.spyOn(m.chats, "send").mockImplementation(async () => void (await halfRegister(w.repo)));
    onTestFinished(() => sending.mockRestore());
    const err = await refusal();
    expect(err.message.startsWith(`${TOLD} Can't read the project's cards. Git couldn't do its part. It said: `)).toBe(
      true,
    );
    expect(err.message).toMatch(HALF_THERE);
    expect(err.message).not.toContain("Tell the user.");
    expect(agentWords(err)).toBe(`${err.message}. Don't delete or repair it. Tell the user.`);
  });

  it("doesn't read the project a second time once the first read was refused (BUG-115)", async () => {
    const reads = vi.spyOn(w.watches, "read");
    await conflicting();
    let before = 0;
    const sending = vi.spyOn(m.chats, "send").mockImplementation(async () => {
      before = reads.mock.calls.length;
      await halfRegister(w.repo);
    });
    onTestFinished(() => sending.mockRestore());
    await refusal();
    expect(before).toBe(1);
    expect(reads.mock.calls.length - before).toBe(1);
  });

  it("changes no other copy when only the story's own names its branch (BUG-110)", async () => {
    await conflicting();
    // Work on a branch whose name says nothing of the story: once its own copy is gone, the feature's is the story's.
    w.repo.git(w.tree, "branch", "-m", STORY_BRANCH, "adopted");
    await w.repo.write(w.tree, { ...(await w.read()), branch: "adopted" });
    w.repo.git(w.repo.main, "switch", "-q", FEATURE_BRANCH);
    await w.settle();
    const others = await w.repo.read(w.repo.main, ID);
    const sending = vi.spyOn(m.chats, "send").mockImplementation(async () => rm(join(w.tree, cardPath(ID))));
    onTestFinished(() => sending.mockRestore());
    const { message } = await refusal();
    expect(message).toBe(`${TOLD} The card or its folder isn't there any more.`);
    expect(await w.repo.read(w.repo.main, ID)).toBe(others);
    expect(w.repo.git(w.repo.main, "status", "--porcelain")).toBe("");
  });
});
