/**
 * BUG-136, from its second review: a merged story whose folder is still there moves on to Acceptance or Done only by the
 * user, only with its design review cleared, and always on its feature's branch; and one that has all that Done needs
 * gets there, also when half of an earlier save, or its checks, reached only one of its two cards. The real services on
 * a real repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { describe, expect, it } from "vitest";
import { evidenceState, MERGE_COPY, recordAcceptance } from "@featra/work-format";
import { MERGED_MOVE_MESSAGES } from "../src/merged-move.ts";
import { FAIL, PASS } from "./accepted-world.ts";
import { mergedInReviewWorld } from "./merged-in-review-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = mergedInReviewWorld(m);
const { accept, clear, merge, merged, move, onFeature, view } = world;

const failing = async () => {
  throw new Error("The disk is away.");
};
const values = async () => (await view()).statusOptions.map((o) => o.value);

/** CI's checks of the merged commit pass, and Featra reads them. */
async function pass(head: string) {
  await world.checksAre(PASS, head);
  for (let i = 0; i < 16; i++) await world.nextPoll();
}
/** STORY-1 is Done in both places, and stays it without its folder. */
async function doneForGood() {
  expect(onFeature().status).toBe("Done");
  expect(await w.read()).toEqual(onFeature());
  await world.removeFolder();
  expect(await view()).toMatchObject({ status: "Done", evidence: { accepted: true, verified: true } });
  expect(await world.unfinished()).toBeNull();
}

describe("a merged story that has all that Done needs", () => {
  it("is Done with the second Accept, when its checks passed after the first was half saved", async () => {
    await world.inAcceptance(FAIL);
    const head = await merge(true);
    await expect(accept(undefined, failing)).rejects.toThrow("Accept it again to finish.");
    await pass(head);
    expect(evidenceState(await w.read())).toMatchObject({ verified: true, accepted: false });
    expect(evidenceState(onFeature())).toMatchObject({ verified: false, accepted: true });
    await accept();
    await doneForGood();
  });

  it("is Done with the second move, when its checks passed after the first was half saved", async () => {
    await world.inAcceptance(FAIL);
    await accept();
    await w.moveOn("In Review");
    const head = await merge(true);
    const saved = MERGED_MOVE_MESSAGES.savedInFeature("STORY-1");
    expect(await move("Acceptance", { write: failing })).toMatchObject({
      ok: false,
      error: `${saved} The disk is away.`,
    });
    expect(onFeature().status).toBe("Acceptance");
    await pass(head);
    expect(evidenceState(await w.read()).verified).toBe(true);
    expect(await move()).toMatchObject({ ok: true, view: { status: "Done" } });
    await doneForGood();
  });

  it("is moved to Done by the user when it was left in Acceptance and its folder is gone", async () => {
    await world.inAcceptance(PASS);
    await merge(false);
    await world.committed((card) => recordAcceptance(card, true, "user", w.clock.now().toISOString()));
    const before = await view();
    expect(before).toMatchObject({ status: "Acceptance", moveOnBranch: true });
    expect(MERGE_COPY.mergedInReview(before.mergedInto!, before.mergedNext!, before.evidence.accepted)).toBe(
      `Already merged into ${FEATURE_BRANCH}. Move it to Done.`,
    );
    expect(await values()).toEqual(["Acceptance", "Done"]);
    expect(await world.unfinished()).not.toBeNull();
    expect(await move("Done")).toMatchObject({ ok: true, view: { status: "Done" } });
    expect(onFeature().status).toBe("Done");
    expect((await view()).mergedNext).toBeUndefined();
    expect(await world.unfinished()).toBeNull();
  });
});

describe("an agent's report on a merged story whose folder is still there", () => {
  const ASK = "STORY-1 is already merged. Ask the user to move it to Acceptance on its card.";

  it("doesn't move it to Acceptance, from the Dev Lead or from its own session, in any stage", async () => {
    await merged(true);
    const card = await w.read();
    await expect(world.leadReports({ stage: "Acceptance" })).rejects.toThrow(ASK);
    await expect(world.sessionReports({ stage: "acceptance" })).rejects.toThrow(ASK);
    expect(await w.read()).toEqual(card);
    await move("In Progress");
    await expect(world.sessionReports({ stage: "Acceptance" })).rejects.toThrow(ASK);
    expect((await w.read()).status).toBe("In Progress");
  });

  it("doesn't clear its design review, with the move or without", async () => {
    await merged(true, "waiting");
    const card = await w.read();
    const ask = "STORY-1 is already merged. Ask the user to clear its design review on its card.";
    await expect(world.leadReports({ designReview: { clear: true } })).rejects.toThrow(ask);
    await expect(world.leadReports({ designReview: { clear: true }, stage: "Acceptance" })).rejects.toThrow(ask);
    expect(await w.read()).toEqual(card);
  });

  it("still brings its evidence", async () => {
    await merged(true);
    await world.sessionReports({ criteria: [{ criterion: "It opens" }], note: "Seen." });
    expect(await w.read()).toMatchObject({ status: "In Review", acs: [{ done: true }] });
    await w.settle();
    expect(await move()).toMatchObject({ ok: true });
    expect(onFeature()).toMatchObject({ status: "Acceptance", acs: [{ done: true }] });
  });
});

describe("the user's moves of a merged story whose folder is still there", () => {
  it("don't pass its open design review by way of In Progress", async () => {
    await merged(true, "waiting");
    await move("In Progress");
    expect(await values()).not.toContain("Acceptance");
    expect(await move()).toMatchObject({
      ok: false,
      error: "Can't move to Acceptance: move it to In Review and clear STORY-1's design review first.",
    });
    expect(await move("In Review")).toMatchObject({ ok: true });
    await clear();
    expect(onFeature().status).toBe("Acceptance");
  });

  it("don't pass it straight to Done when it was accepted earlier", async () => {
    await world.inReview("waiting");
    await w.moveOn("Acceptance");
    await accept();
    await w.moveOn("In Review");
    await merge(true);
    const tip = m.tip(FEATURE_BRANCH);
    expect(await values()).not.toContain("Done");
    expect(await move("Done")).toMatchObject({
      ok: false,
      error: "Can't move to Done: clear STORY-1's design review first.",
    });
    expect([(await w.read()).status, m.tip(FEATURE_BRANCH)]).toEqual(["In Review", tip]);
    await clear();
    await doneForGood();
  });

  it.each(["In Review", "In Progress"])("to Done from %s are saved in its feature", async (from) => {
    await world.inReview();
    await w.moveOn("Acceptance");
    await accept();
    await w.moveOn("In Review");
    await merge(true);
    if (from !== "In Review") await move(from);
    expect(await move("Done")).toMatchObject({ ok: true, view: { status: "Done" } });
    await doneForGood();
  });

  it("to Acceptance from In Progress, and back to it from Done, are saved in its feature", async () => {
    await merged(true);
    await move("In Progress");
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    expect(onFeature().status).toBe("Acceptance");
    await accept();
    expect(onFeature().status).toBe("Done");
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    expect(onFeature()).toEqual(await w.read());
    expect(onFeature().status).toBe("Acceptance");
    expect(await move("Done")).toMatchObject({ ok: true, view: { status: "Done" } });
    await doneForGood();
  });
});
