/**
 * A story merged on GitHub while its card is still In Review (BUG-136, criterion 6), in the merge world: with or
 * without screenshots its design review waits on, and with its folder gone or still there. The user's move of its card,
 * Clear and Send back, and the agents' reports, are the real services'.
 */
import { writeFile } from "node:fs/promises";
import { expect } from "vitest";
import {
  appendHistory,
  designReviewState,
  evidenceFolder,
  isMerged,
  serializeCard,
  type Card,
  type ReportInput,
} from "@featra/work-format";
import { cardViewIn, createCardActions, type CardActionDeps } from "../src/card-actions.ts";
import { createCardReport } from "../src/card-report.ts";
import { createDesignReviews, type DesignReviewDeps } from "../src/design-reviews.ts";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { acceptedWorld, PASS } from "./accepted-world.ts";
import { FEATURE_BRANCH, LEAD, SESSION, type MergeWorld } from "./story-merge-world.ts";

export const FINDINGS = "The button is cut off.";
/** Where the story's design review stands: none (no screenshots), waiting, or with findings. */
export type Review = "none" | "waiting" | "findings";

export function mergedInReviewWorld(m: MergeWorld) {
  const { w } = m;
  const world = acceptedWorld(m);
  const at = () => w.clock.now().toISOString();
  const deps = () => ({ scan: w.watches.scan, read: w.watches.read, now: w.clock.now, lane: m.lane });
  const chats = {
    storySession: () => SESSION,
    storyLead: () => LEAD,
    list: () => [],
    open: async () => {},
    send: () => {},
    notifyFrom: () => {},
  };

  /** STORY-1 in review with CI's checks passed and its PR open. */
  async function inReview(review: Review = "none") {
    await m.start({ yaml: `checksWhere: ci\ndesignReview: ${review !== "none"}\n` });
    await world.working("test/open.test.ts");
    const card = await w.read();
    const shot = { text: "It opens", done: false, test: null, evidence: `${evidenceFolder(card)}ac1-page.png` };
    if (review !== "none") await w.repo.write(w.tree, { ...card, acs: [shot] });
    await w.moveOn("In Review");
    if (review === "findings") {
      const found = {
        at: at(),
        field: "design-review",
        from: null,
        to: `findings: ${FINDINGS}`,
        by: `session:${LEAD}`,
      };
      await w.repo.write(w.tree, appendHistory(await w.read(), found as Card["history"][number]));
    }
    await w.settle();
    await world.checksAre(PASS);
    await world.nextPoll();
  }
  /** Someone merges it on GitHub, and its folder stays when `kept`. */
  async function merge(kept: boolean) {
    if (kept) world.lockFolder();
    const head = await world.mergedOnGithub();
    await world.nextPoll();
    expect(m.treeExists()).toBe(kept);
    expect(isMerged(world.onFeature())).toBe(true);
    return head;
  }
  const actions = (more: Partial<CardActionDeps> = {}) => createCardActions({ ...deps(), ...more });
  const reviews = (more: Partial<DesignReviewDeps> = {}) => createDesignReviews({ ...deps(), chats: chats, ...more });
  const shown = async () => (await w.watches.scan(w.repo.main))!;

  return {
    ...world,
    inReview,
    merged: async (kept: boolean, review: Review = "none") => {
      await inReview(review);
      await merge(kept);
      expect(world.onFeature().status).toBe("In Review");
      const state = designReviewState(world.onFeature(), (await shown()).collected.config);
      expect(state?.status ?? "none").toBe(review);
    },
    merge,
    view: async () => cardViewIn(await shown(), "STORY-1")!,
    /** The user picks `to` as STORY-1's status on its card. */
    move: async (to = "Acceptance", more?: Partial<CardActionDeps>) => {
      const from = (await w.watches.scan(w.repo.main))!.resolution.cards.find((c) => c.card.id === "STORY-1")!.card;
      const result = await actions(more).update(w.repo.main, "STORY-1", { field: "status", from: from.status, to });
      await w.settle();
      return result;
    },
    clear: async (more?: Partial<DesignReviewDeps>) => {
      await reviews(more).clear(w.repo.main, "STORY-1");
      await w.settle();
    },
    sendBack: () =>
      createStoryAcceptance({ ...deps(), chats: { ...chats, storySession: () => SESSION } }).sendBack(
        w.repo.main,
        "STORY-1",
        "Not right",
        false,
      ),
    /** What the Dev Lead's `update_card` reports on STORY-1. */
    leadReports: (input: ReportInput) =>
      createCardReport({ ...deps(), leads: () => [LEAD] }).report(
        w.repo.main,
        { chat: LEAD, story: null },
        "Dev Lead",
        { card: "STORY-1", ...input },
        w.repo.main,
      ),
    /** What the session of STORY-1, in its own folder, reports on it. */
    sessionReports: (input: ReportInput) =>
      createCardReport({ ...deps(), leads: () => [LEAD] }).report(
        w.repo.main,
        { chat: SESSION, story: "STORY-1" },
        "Session",
        input,
        w.tree,
      ),
    /** `change` of the card committed on the feature's branch, by hand. */
    committed: async (change: (card: Card) => Card) => {
      await w.repo.commitOn(
        FEATURE_BRANCH,
        (tree) => writeFile(w.repo.file(tree, "STORY-1"), serializeCard(change(world.onFeature()))),
        "Edit the card",
      );
      await w.settle();
    },
  };
}
