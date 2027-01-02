/**
 * UAT waits for a story whose folder or files are missing while it isn't finished (BUG-157): no Tester starts, and what
 * the run or the Tester asks is refused with the folder. A real repository, scanner, watches, card lane and UAT service
 * (uat-world.ts); only the chats are faked.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  failureBug,
  mergedStory,
  scenariosOf,
  serializeCard,
  UAT_MESSAGES,
  uatStatusOf,
  type Scenario,
} from "@featra/work-format";
import { agentWords } from "../src/folder-missing.ts";
import { card, cardPath } from "./card-repo.ts";
import { ID, LOST, ownTree } from "./lost-story.ts";
import { errorOf } from "./story-stop-world.ts";
import { BRANCH, LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";

const AT = "2026-12-01T10:00:00Z";
const ONE: Scenario = { title: "Sign in", steps: ["Sign in"], expected: "Home shows", story: "STORY-1" };
let w: UatWorld;
beforeEach(async () => {
  w = await uatWorld();
});
afterEach(async () => {
  await w.dispose();
});

const put = async (c: ReturnType<typeof card>) => {
  await w.repo.commitOn(BRANCH, (tree) => writeFile(join(tree, cardPath(c.id)), serializeCard(c)), c.id);
  await w.settle();
  await w.settle();
};
/** STORY-1 done on the feature's branch: with STORY-2 finished too, a Tester starts. */
const finish = () => put(card("STORY-1", "story", "FEAT-1", "Done", { title: "Sign in" }));
const merged = (branch: string) =>
  put(mergedStory(card(ID, "story", "FEAT-1", "Done", { branch }), BRANCH, "system", AT));

const save = () => w.uat.save(w.repo.main, { feature: "FEAT-1", scenarios: [ONE] }, "chat-1");
const pass = () => w.uat.result({ dir: w.repo.main, id: "FEAT-1", scenario: 0, title: ONE.title, result: "passed" });

const atUat = async (saved: boolean, branch: string, run: () => Promise<unknown> = async () => {}) => {
  await w.start();
  w.others = LEAD_CHATS;
  expect(w.started).toHaveLength(1);
  if (saved) await save();
  await run();
  return ownTree(w.repo, BRANCH, branch, "In Progress");
};

describe("the Tester's start", () => {
  it.each(LOST)("waits while an unfinished story's %s is missing, on %s", async (way, branch) => {
    await w.start({ story1: "In Progress" });
    const story = await ownTree(w.repo, BRANCH, branch, "In Progress");
    await story.lose(way);
    await finish();
    expect(w.started).toEqual([]);
    expect(uatStatusOf(w.onBranch())).toBeNull();
  });

  it.each(LOST)("goes on when a merged story's %s is missing, on %s", async (way, branch) => {
    await w.start({ story1: "In Progress" });
    const story = await ownTree(w.repo, BRANCH, branch, "Done");
    await merged(branch);
    await story.lose(way);
    await finish();
    expect(w.started).toHaveLength(1);
  });
});

describe("a feature at UAT that gets a story whose folder or files then go missing", () => {
  it.each(LOST)("refuses a Pass and names the folder while its %s is missing, on %s", async (way, branch) => {
    const story = await atUat(true, branch);
    await story.lose(way);
    await w.settle();
    const before = serializeCard(w.onBranch());
    expect(await errorOf(pass())).toBe(story.why(way));
    expect(serializeCard(w.onBranch())).toBe(before);
    expect(w.uat.watch(() => {}).ready).toEqual([]);
  });

  it("refuses the Tester's scenarios, and tells it to ask the user, not to have git forget the folder", async () => {
    const story = await atUat(false, "work/x");
    await story.lose("folder");
    await w.settle();
    const err = await save().catch((e: unknown) => e);
    expect((err as Error).message).toBe(story.why("folder"));
    expect(agentWords(err)).toContain(`${ID} can't be read.`);
    expect(agentWords(err)).toContain("Ask the user to bring it back.");
    expect(agentWords(err)).not.toContain("git worktree");
  });

  it("names it to whoever asks for more: Write scenarios again, the Tester's picks and the Dev Lead's reopen", async () => {
    const one = { dir: w.repo.main, id: "FEAT-1", scenario: 0, title: ONE.title };
    const story = await atUat(true, "story/2-more", () => w.uat.result({ ...one, result: "failed", note: "No" }));
    await story.lose("files");
    await w.settle();
    const why = story.why("files");
    expect(await errorOf(w.uat.retry(w.repo.main, "FEAT-1"))).toBe(why);
    const picks = { feature: "FEAT-1", scenarios: [ONE.title] };
    expect(await errorOf(w.uat.markAffected(w.repo.main, picks, "chat-1"))).toBe(why);
    const to = { feature: "FEAT-1", scenario: ONE.title, to: "story" as const, story: ID };
    const said = await errorOf(w.uat.routeFailure(w.repo.main, to, LEAD));
    expect(said).toBe(why.replace(`${ID} can't be read. `, ""));
  });

  it("finds the bug it filed for a failure before, whose folder is missing now, and files no second one", async () => {
    await w.start();
    w.others = LEAD_CHATS;
    await save();
    await w.uat.result({ dir: w.repo.main, id: "FEAT-1", scenario: 0, title: ONE.title, result: "failed", note: "No" });
    const failed = scenariosOf(w.onBranch())[0]!;
    // Filed, and its fix begun, but the scenario doesn't say so: that write failed.
    const { title, description } = failureBug(failed, "Home is blank");
    const tree = w.repo.worktree("bug/1-home", "own", BRANCH);
    const bug = card("BUG-1", "bug", "FEAT-1", "In Progress", { title, description, branch: "bug/1-home" });
    await w.repo.write(tree, bug);
    w.repo.commit(tree, "BUG-1");
    await rm(tree, { recursive: true, force: true });
    await w.settle();

    const to = { feature: "FEAT-1", scenario: ONE.title, to: "bug" as const, title };
    await w.uat.routeFailure(w.repo.main, to, LEAD);
    expect(scenariosOf(w.onBranch())[0]?.sentTo).toBe("BUG-1");
    const files = w.repo.git(w.repo.main, "ls-tree", "--name-only", BRANCH, ".featra/cards/").split("\n");
    expect(files.filter((f) => f.includes("/BUG-"))).toEqual([]);
  });

  it("names the feature's own folder when that is the one missing", async () => {
    await w.start();
    const side = join(w.repo.root, "side");
    w.repo.git(w.repo.main, "worktree", "add", "-q", side, BRANCH);
    await w.settle();

    await rm(side, { recursive: true, force: true });
    await w.settle();
    for (const asked of [save(), pass()]) expect(await errorOf(asked)).toContain(`The folder ${side} is missing.`);
  });

  it("still says the feature isn't at UAT when nothing is missing", async () => {
    await atUat(true, "work/x");
    await w.settle();
    expect(await errorOf(pass())).toBe(UAT_MESSAGES.notWaiting("FEAT-1"));
  });
});
