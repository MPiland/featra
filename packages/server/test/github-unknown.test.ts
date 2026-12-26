/**
 * BUG-92: while Featra can't tell whether GitHub is usable, a story's PR isn't treated as local mode's either: one moved
 * into review gets its PR once GitHub answers, Create PR says to try again, and Abandon changes nothing rather than
 * leave the PR open behind a branch that is gone. The real detection and modules; only `gh` is a stand-in.
 */
import { describe, expect, it } from "vitest";
import { ABANDON_MESSAGES } from "@featra/work-format";
import { OFFLINE, comeBack, goWrong } from "./sign-in-trouble.ts";
import { abandonWorld, PR, STORY_BRANCH } from "./story-abandon-world.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;

describe("a story's PR while Featra can't tell whether GitHub is usable (BUG-92)", () => {
  it("is opened once GitHub answers, for a story moved into review meanwhile", async () => {
    await a.start({ gh: { authFails: OFFLINE } });
    await w.move("In Review");
    expect((await w.read()).pr).toBeNull();
    await comeBack(w.gh, w.detection);
    w.clock.advance(15_000);
    // The read once GitHub answers, then the PR it opens.
    await w.settle();
    await w.settle();
    expect((await w.read()).pr).toBe(PR);
    expect((await w.gh.load()).prs).toHaveLength(1);
  });

  it("isn't opened for a story that left review again before GitHub answered", async () => {
    await a.start({ gh: { authFails: OFFLINE } });
    await w.moveOn("In Review");
    await w.moveOn("In Progress");
    await comeBack(w.gh, w.detection);
    w.clock.advance(15_000);
    await w.settle();
    await w.settle();
    expect((await w.gh.load()).prs).toEqual([]);
  });

  it("isn't created by a click, which says to try again", async () => {
    await a.start({ yaml: "openStoryPrs: false\n", gh: { authFails: OFFLINE } });
    await w.move("In Review");
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(
      "Couldn't check GitHub. Try again. If this goes on, run gh auth login.",
    );
  });

  it("keeps Create PR on the card after a click that says to try again", async () => {
    await a.start({ yaml: "openStoryPrs: false\n" });
    await w.move("In Review");
    await goWrong("erroring", w.gh, w.detection);
    w.clock.advance(61_000);
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow("Couldn't check GitHub. Try again.");
    expect(w.prs.prState(w.repo.main, "STORY-1")).toMatchObject({ create: true });
    await comeBack(w.gh, w.detection);
    w.clock.advance(5_000);
    await w.prs.createPr(w.repo.main, "STORY-1");
    expect((await w.read()).pr).toBe(PR);
  });

  it("isn't left open by Abandon, which changes nothing until GitHub answers", async () => {
    await a.start();
    await m.verified();
    const abandon = async () => a.abandon(false, (await a.check()).token);
    await goWrong("erroring", w.gh, w.detection);
    w.clock.advance(61_000);
    await expect(abandon()).rejects.toThrow(ABANDON_MESSAGES.noPr("STORY-1"));
    expect(a.treeExists()).toBe(true);
    expect(m.hasBranch(STORY_BRANCH)).toBe(true);
    expect((await w.gh.load()).prs[0]?.state).toBe("OPEN");

    await comeBack(w.gh, w.detection);
    w.clock.advance(15_000);
    await w.settle();
    await abandon();
    expect((await w.gh.load()).prs[0]?.state).toBe("CLOSED");
    expect(m.hasBranch(STORY_BRANCH)).toBe(false);
  });
});
