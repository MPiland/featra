/**
 * BUG-136, criterion 6 (the user's decision of 2026-12-30): a story merged on GitHub while its card was still In Review
 * is moved on to Acceptance by the user, with or without its folder, and accepted there. An open design review is
 * cleared first. The real services on a real repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { describe, expect, it } from "vitest";
import { ACCEPT_MESSAGES, designReviewState, evidenceState, MERGE_COPY, parseCard } from "@featra/work-format";
import { REPORT_MESSAGES } from "../src/card-report.ts";
import { MERGED_MOVE_MESSAGES } from "../src/merged-move.ts";
import { mergedInReviewWorld, type Review } from "./merged-in-review-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = mergedInReviewWorld(m);
const { accept, clear, merged, move, onFeature, view } = world;

const failing = async () => {
  throw new Error("The disk is away.");
};
const moves = () => onFeature().history.filter((e) => e.field === "status" && e.to === "Acceptance");
const folder = [
  ["without its folder", false],
  ["with its folder", true],
] as const;
const said = (v: Awaited<ReturnType<typeof view>>) =>
  MERGE_COPY.mergedInReview(v.mergedInto!, v.mergedNext!, v.evidence.accepted);

describe.each(folder)("a story merged while in review, %s", (_, kept) => {
  it("is moved to Acceptance on its card, saved on its feature's branch, and accepted", async () => {
    await merged(kept);
    const before = await view();
    expect(said(before)).toBe(`Already merged into ${FEATURE_BRANCH}. Move it to Acceptance, then accept it.`);
    expect(before.statusOptions.map((o) => o.value)).toContain("Acceptance");
    const result = await move();
    expect(result).toMatchObject({ ok: true, view: { status: "Acceptance", awaiting: true } });
    expect(result.view?.mergedNext).toBeUndefined();
    expect(onFeature().status).toBe("Acceptance");
    expect(moves()).toMatchObject([{ from: "In Review", by: "user" }]);
    expect(kept ? await w.read() : onFeature()).toEqual(onFeature());
    await accept();
    if (kept) await world.removeFolder();
    expect(await view()).toMatchObject({ status: "Done", evidence: { accepted: true } });
    expect(evidenceState(onFeature()).accepted).toBe(true);
    expect(await world.unfinished()).toBeNull();
  });

  it.each(["waiting", "findings"] as const)("has its design review (%s) cleared first, by the user", async (review) => {
    await merged(kept, review);
    const before = await view();
    expect(said(before)).toBe(
      `Already merged into ${FEATURE_BRANCH}. Clear its design review to move it to Acceptance.`,
    );
    expect(before.statusOptions.map((o) => o.value)).not.toContain("Acceptance");
    const tip = m.tip(FEATURE_BRANCH);
    expect(await move()).toMatchObject({
      ok: false,
      error: "Can't move to Acceptance: clear STORY-1's design review first.",
    });
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    await clear();
    expect(onFeature().status).toBe("Acceptance");
    const { config } = (await w.watches.scan(w.repo.main))!.collected;
    expect(designReviewState(onFeature(), config)?.status).toBe("cleared");
    expect(kept ? await w.read() : onFeature()).toEqual(onFeature());
    await accept();
    expect(onFeature().status).toBe("Done");
  });

  it("isn't sent back", async () => {
    await merged(kept);
    const [tip, card] = [m.tip(FEATURE_BRANCH), onFeature()];
    expect((await view()).sendBack).toBeUndefined();
    await expect(world.sendBack()).rejects.toThrow(
      "STORY-1 is already merged, so it can't be sent back. If something is still wrong, file a bug for it.",
    );
    await move();
    await expect(world.sendBack()).rejects.toThrow(ACCEPT_MESSAGES.merged("STORY-1"));
    expect((await view()).gaps.map((g) => g.action)).not.toContain("send-back");
    expect(tip).not.toBe(m.tip(FEATURE_BRANCH));
    expect(card.acs).toEqual(onFeature().acs);
    expect(onFeature().status).toBe("Acceptance");
  });
});

describe("a story merged while in review, without its folder", () => {
  it("offers only the move, and nothing else of the card is edited", async () => {
    await merged(false);
    const card = await view();
    expect(card.moveOnBranch).toBe(true);
    expect(card.statusOptions.map((o) => o.value)).toEqual(["In Review", "Acceptance"]);
    const tip = m.tip(FEATURE_BRANCH);
    expect(await move("In Progress")).toMatchObject({ ok: false, error: card.readOnly });
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });

  it("isn't moved by an agent, which is told to ask the user", async () => {
    await merged(false, "waiting");
    const tip = m.tip(FEATURE_BRANCH);
    await expect(world.leadReports({ designReview: { clear: true } })).rejects.toThrow(
      "STORY-1 is already merged. Ask the user to clear its design review on its card.",
    );
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });

  it("isn't moved by an agent when it has no design review either", async () => {
    await merged(false);
    await expect(world.leadReports({ stage: "Acceptance" })).rejects.toThrow(
      REPORT_MESSAGES.mergedInReview("STORY-1", { do: "move", stage: "Acceptance" }),
    );
    expect(onFeature().status).toBe("In Review");
  });

  it("is moved where its feature is checked out, as any card there", async () => {
    await merged(false);
    const tree = world.featureFolder();
    await w.settle();
    expect((await view()).readOnly).toBeNull();
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    expect(await w.repo.read(tree, "STORY-1")).toContain("status: Acceptance");
  });

  it("is moved once by two at the same time, and the second is told", async () => {
    await merged(false);
    const both = await Promise.all([move(), move()]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(moves()).toHaveLength(1);
  });

  it("is Done with the move when it was accepted before", async () => {
    await world.inReview();
    await w.moveOn("Acceptance");
    await accept();
    await w.moveOn("In Review");
    await world.merge(false);
    const before = await view();
    expect(before.status).toBe("In Review");
    expect(said(before)).toBe(`Already merged into ${FEATURE_BRANCH}. Move it to Acceptance.`);
    expect(await move()).toMatchObject({ ok: true, view: { status: "Done" } });
  });
});

describe("a story merged while in review, with its folder", () => {
  it("keeps a newer edit committed on the feature's branch, and one in the folder", async () => {
    await merged(true);
    await world.committed((card) => ({ ...card, notes: "A teammate's note" }));
    await w.repo.write(w.tree, { ...(await w.read()), title: "Mine" });
    await w.settle();
    expect(await move()).toMatchObject({ ok: true });
    expect(onFeature()).toMatchObject({ title: "Mine", notes: "A teammate's note", status: "Acceptance" });
    expect(await w.read()).toEqual(onFeature());
  });

  it("isn't moved when both changed the same, and nothing is written", async () => {
    await merged(true);
    await world.committed((card) => ({ ...card, title: "Theirs" }));
    await w.repo.write(w.tree, { ...(await w.read()), title: "Mine" });
    await w.settle();
    const [card, tip] = [await w.read(), m.tip(FEATURE_BRANCH)];
    const result = await move();
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.error).toContain("Nothing was moved. Make both the same, then try again.");
    expect(await w.read()).toEqual(card);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });

  it("is finished by the same move, or Clear, when the folder couldn't be written", async () => {
    await merged(true, "waiting");
    const saved = MERGED_MOVE_MESSAGES.savedInFeature("STORY-1");
    await expect(clear({ write: failing })).rejects.toThrow(`${saved} The disk is away.`);
    const [there, tip] = [onFeature(), m.tip(FEATURE_BRANCH)];
    expect(there.status).toBe("Acceptance");
    expect((await w.read()).status).toBe("In Review");
    await clear();
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(await w.read()).toEqual(there);
  });
});

const values = async () => (await view()).statusOptions.map((o) => o.value);

async function mergedAt(kept: boolean, review: Review = "none", stage = "In Progress") {
  await world.inReview(review);
  await w.moveOn(stage);
  await world.merge(kept);
  expect(onFeature().status).toBe(stage);
}

describe("a story merged while still in progress is edited as before (BUG-148)", () => {
  it("in its folder", async () => {
    await mergedAt(true);
    expect(await view()).toMatchObject({ status: "In Progress", readOnly: null });
  });

  it("not without one, but for the move that goes on", async () => {
    await mergedAt(false);
    const tip = m.tip(FEATURE_BRANCH);
    expect(await move("In Review")).toMatchObject({
      ok: false,
      error: `Switch the project to ${FEATURE_BRANCH} to edit it.`,
    });
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });
});

describe.each(folder)("a story merged while still in progress, %s (BUG-148)", (_, kept) => {
  const mergedInProgress = (review?: Review, stage?: string) => mergedAt(kept, review, stage);

  it.each(["New", "Ready"])("says so in %s too, and is moved to Acceptance from there", async (stage) => {
    await mergedInProgress("none", stage);
    expect(said(await view())).toBe(`Already merged into ${FEATURE_BRANCH}. Move it to Acceptance, then accept it.`);
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance" } });
    expect(moves()).toMatchObject([{ from: stage, by: "user" }]);
    expect(kept ? await w.read() : onFeature()).toEqual(onFeature());
  });
  it("says that it is merged, and is moved to Acceptance on its card, saved on its feature's branch, and accepted", async () => {
    await mergedInProgress();
    expect(said(await view())).toBe(`Already merged into ${FEATURE_BRANCH}. Move it to Acceptance, then accept it.`);
    // With its folder, all its moves stay; without, only the one that goes on.
    const all: unknown = expect.arrayContaining(["In Progress", "In Review", "Acceptance"]);
    expect(await values()).toEqual(kept ? all : ["In Progress", "Acceptance"]);
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance", awaiting: true } });
    expect(moves()).toMatchObject([{ from: "In Progress", by: "user" }]);
    await accept();
    if (kept) await world.removeFolder();
    expect(await view()).toMatchObject({ status: "Done", evidence: { accepted: true } });
    expect(await world.unfinished()).toBeNull();
  });

  it("is moved to Acceptance where its feature is checked out, and accepted", async () => {
    await mergedInProgress();
    const tree = world.featureFolder();
    await w.settle();
    expect(await move()).toMatchObject({ ok: true, view: { status: "Acceptance", awaiting: true } });
    const there = parseCard(await w.repo.read(tree, "STORY-1"));
    expect(there.status).toBe("Acceptance");
    expect(kept ? await w.read() : there).toEqual(there);
    await accept();
    expect(await view()).toMatchObject({ status: "Done", evidence: { accepted: true } });
    expect(parseCard(await w.repo.read(tree, "STORY-1")).status).toBe("Done");
  });

  it("has its design review cleared first, in In Review", async () => {
    await mergedInProgress("waiting");
    const before = await view();
    expect(before.mergedNext).toEqual({ do: "review", stage: "In Review" });
    expect(said(before)).toBe(
      `Already merged into ${FEATURE_BRANCH}. Move it to In Review, then clear its design review.`,
    );
    expect(await values()).not.toContain("Acceptance");
    expect(await move()).toMatchObject({ ok: false });
    await expect(clear()).rejects.toThrow("STORY-1 has no design review waiting.");
    expect(onFeature().status).toBe("In Progress");
    expect(await move("In Review")).toMatchObject({ ok: true, view: { status: "In Review" } });
    expect(onFeature().status).toBe("In Review");
    expect(said(await view())).toBe(
      `Already merged into ${FEATURE_BRANCH}. Clear its design review to move it to Acceptance.`,
    );
    await clear();
    expect(onFeature().status).toBe("Acceptance");
    await accept();
    expect(onFeature().status).toBe("Done");
  });

  it("isn't moved on by an agent, which is told to ask the user", async () => {
    await mergedInProgress("waiting");
    const tip = m.tip(FEATURE_BRANCH);
    const ask = "STORY-1 is already merged. Ask the user to move it to In Review on its card.";
    await expect(world.leadReports({ stage: "In Review" })).rejects.toThrow(ask);
    await expect(world.leadReports({ stage: "Acceptance" })).rejects.toThrow(ask);
    expect((await view()).status).toBe("In Progress");
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });
});
