/**
 * BUG-115: a story's merge that went through, whose project can't be read afterwards, is said as merged with what stays,
 * and merging again only finishes it: the feature's branch gets no second merge commit. A card that was saved is said as
 * saved, whatever the scan after it does. The real merge, card actions, watches and git on a real repository with a
 * worktree registered halfway; only the chats, GitHub and the clock are faked.
 */
import { describe, expect, it } from "vitest";
import { isMerged, parseCard } from "@featra/work-format";
import { createCardActions } from "../src/card-actions.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";
import { FEATURE_BRANCH, LEAD, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const ID = "STORY-1";
const merge = () => m.merges.merge(w.repo.main, ID);
const onFeature = () => parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, ID));

/** What a merge says that got its project unreadable just before it settled, and how to make it readable again. */
async function mergedUnread() {
  let half!: Awaited<ReturnType<typeof halfRegister>>;
  m.onRetire = async () => {
    m.onRetire = undefined;
    half = await halfRegister(w.repo);
  };
  const { remains } = await merge();
  return { said: remains.join(" "), finish: () => half.finish() };
}

describe("a merge whose project can't be read afterwards", () => {
  it("on this computer, says the folder is still there, and merging again makes no second merge commit", async () => {
    await m.start({ remote: false });
    await m.verified();
    const { said, finish } = await mergedUnread();
    expect(said.startsWith(`${SETTLE_NOTES.unreadHere(ID)} Can't read the project's cards. `)).toBe(true);
    expect(said).toMatch(HALF_THERE);
    expect(m.treeExists()).toBe(true);
    expect(isMerged(onFeature())).toBe(true);
    const tip = m.tip(FEATURE_BRANCH);
    expect(m.logs.join("\n")).toMatch(/STORY-1 merged, but the project couldn't be read: git worktree failed: /);

    await finish();
    await expect(merge()).resolves.toEqual({ remains: [] });
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(m.treeExists()).toBe(false);
    expect(isMerged(onFeature())).toBe(true);
  });

  it("tells the Dev Lead, who asked for it, to leave git's record of the folder alone, once", async () => {
    await m.start({ remote: false });
    await m.verified();
    m.onRetire = async () => {
      m.onRetire = undefined;
      await halfRegister(w.repo);
    };
    await m.requests.request(w.repo.main, { story: ID }, LEAD);
    m.answer(true);
    const [told] = await m.noticed(1);
    expect(told).toMatchObject({ chat: LEAD, notice: { story: ID, outcome: "merged" } });
    expect(told?.notice.summary.startsWith(`${FEATURE_BRANCH}. ${SETTLE_NOTES.unreadHere(ID)} `)).toBe(true);
    expect(told?.notice.summary.split(" Don't delete or repair it. Tell the user.")).toEqual([expect.any(String), ""]);
  });

  it("merges work committed to the story since with a merge commit of its own", async () => {
    await m.start({ remote: false });
    await m.verified();
    const { finish } = await mergedUnread();
    const tip = m.tip(FEATURE_BRANCH);
    await finish();
    await m.verified("In Review", "more.txt");
    await expect(merge()).resolves.toEqual({ remains: [] });
    expect(m.parents(w.repo.main, FEATURE_BRANCH)[0]).toBe(tip);
    expect(w.repo.git(w.repo.main, "show", `${FEATURE_BRANCH}:more.txt`)).toBe("story");
  });

  it("merges a story whose branch someone merged by hand, whose card doesn't say so yet", async () => {
    await m.start({ remote: false });
    await m.verified();
    const git = (...args: string[]) => w.repo.git(w.repo.main, ...args).trim();
    const [into, story] = [m.tip(FEATURE_BRANCH), m.tip(STORY_BRANCH)];
    const byHand = git("commit-tree", `${story}^{tree}`, "-p", into, "-p", story, "-m", "By hand");
    git("update-ref", `refs/heads/${FEATURE_BRANCH}`, byHand, into);
    expect(isMerged(onFeature())).toBe(false);
    await expect(merge()).resolves.toEqual({ remains: [] });
    expect(isMerged(onFeature())).toBe(true);
    expect(m.parents(w.repo.main, FEATURE_BRANCH)[0]).toBe(byHand);
  });

  it("on GitHub, says the folder is still there and that Featra removes it, and it does", async () => {
    await m.start();
    await m.verified();
    const { said, finish } = await mergedUnread();
    expect(said.startsWith(`${SETTLE_NOTES.unreadGithub(ID)} Can't read the project's cards. `)).toBe(true);
    expect(m.treeExists()).toBe(true);
    await finish();
    await w.settle();
    await w.prs.refresh(w.repo.main);
    await w.settle();
    expect(m.treeExists()).toBe(false);
    expect(isMerged(onFeature())).toBe(true);
  });
});

describe("a card that was saved before its project couldn't be read", () => {
  it("is said as saved, as it is now", async () => {
    await m.start({ remote: false });
    const cards = createCardActions({
      read: w.watches.read,
      scan: async (dir) => {
        if ((await w.read()).title === "Renamed") await halfRegister(w.repo);
        return w.watches.scan(dir);
      },
      now: w.clock.now,
    });
    const saved = await cards.update(w.repo.main, ID, { field: "title", from: (await w.read()).title, to: "Renamed" });
    expect(saved).toMatchObject({ ok: true, view: { id: ID, title: "Renamed", readOnly: null } });
    expect((await w.read()).title).toBe("Renamed");
  });
});
