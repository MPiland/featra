/**
 * BUG-136, criterion 6 (the user's side): the card of a story merged while In Review says that it is, and what to do
 * next, with its folder and without. The real App over a fake host with work-format's rules; the saves are the server's.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DESIGN_REVIEW_COPY,
  evidenceFolder,
  mergedStory,
  recordAcceptance,
  recordEvidence,
  type Card,
  type DesignReviewView,
} from "@featra/work-format";
import { findCard, findWorkList, PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const ID = "STORY-5";
const INTO = "feature/2-delegation";
const merged = (card: Card) => mergedStory(card, INTO, "system", "2026-11-12T11:00:00Z");

const LATER = "2026-11-12T12:00:00Z";
/** `card` accepted and Verified in Acceptance, as a save that was cut short left it. */
const leftBehind = (card: Card) =>
  recordAcceptance(recordEvidence({ ...card, status: "Acceptance" }, "verified", "system", LATER), true, "user", LATER);

/**
 * STORY-5, merged in review: with its folder unless `gone`, with a design review when `review` is given, and changed by
 * `also` when that is.
 */
async function openMerged({
  gone = false,
  review,
  also = (card) => card,
}: { gone?: boolean; review?: Partial<DesignReviewView>; also?: (card: Card) => Card } = {}) {
  const plain = cardOf({
    id: ID,
    type: "story",
    parent: "FEAT-2",
    status: "In Review",
    title: "Spawn five",
    acs: [0, 1],
  });
  const shot = `${evidenceFolder(plain)}ac1-page.png`;
  const card = review ? { ...plain, acs: [{ ...plain.acs[0]!, evidence: shot }] } : plain;
  const app = renderApp({
    cards: {
      [PROJECT.dir]: [
        cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
        also(merged(card)),
      ],
    },
    designReview: true,
    away: gone ? [ID] : [],
    cardProof: review ? { [ID]: { designReview: { status: "waiting", shots: [shot], ...review } } } : {},
  });
  await findWorkList();
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(
    within(screen.getByRole("row", { name: /Spawn five/ })).getByRole("button", { name: "Spawn five" }),
  );
  return { ...app, pane: await findCard(`${ID} card`) };
}

describe.each([
  ["with its folder", false],
  ["without its folder", true],
])("a story merged while in review, %s", (_, gone) => {
  it("says it is merged and is moved to Acceptance from its card", async () => {
    const { pane, user, calls } = await openMerged({ gone });
    within(pane).getByText(`Already merged into ${INTO}. Move it to Acceptance, then accept it.`);
    await user.click(within(pane).getByRole("button", { name: "Status: In Review" }));
    await user.click(await screen.findByRole("option", { name: "Acceptance" }));
    await waitFor(() => expect(calls).toContain(`updateCard:${PROJECT.dir}:${ID}:status`));
    await within(pane).findByText(`Merged into ${INTO}.`);
    expect(within(pane).queryByText(/Already merged/)).toBeNull();
    expect(within(pane).getByRole("button", { name: `Accept ${ID}` })).toBeTruthy();
  });

  it("is moved to Done from its card when it was left in Acceptance with nothing missing", async () => {
    const { pane, user, calls } = await openMerged({ gone, also: leftBehind });
    within(pane).getByText(`Already merged into ${INTO}. Move it to Done.`);
    await user.click(within(pane).getByRole("button", { name: "Status: Acceptance" }));
    await user.click(await screen.findByRole("option", { name: "Done" }));
    await waitFor(() => expect(calls).toContain(`updateCard:${PROJECT.dir}:${ID}:status`));
    await within(pane).findByText(`Merged into ${INTO}.`);
  });

  it("clears its open design review there, though its Dev Lead chat is still there, and isn't sent back", async () => {
    const { pane, user, calls } = await openMerged({ gone, review: {} });
    within(pane).getByText(`Already merged into ${INTO}. Clear its design review to move it to Acceptance.`);
    expect(within(pane).queryByRole("button", { name: `Send back ${ID}` })).toBeNull();
    await user.click(within(pane).getByRole("button", { name: DESIGN_REVIEW_COPY.clear }));
    await waitFor(() => expect(calls).toContain(`clearDesignReview:${PROJECT.dir}:${ID}`));
  });

  it("doesn't point to Send back when its Dev Lead chat is gone", async () => {
    const { pane } = await openMerged({ gone, review: { leadGone: true } });
    within(pane).getByText(`The Dev Lead chat that started ${ID} is gone. Clear the review.`);
    expect(within(pane).queryByRole("button", { name: `Send back ${ID}` })).toBeNull();
    expect(within(pane).getByRole("button", { name: DESIGN_REVIEW_COPY.clear })).toBeTruthy();
  });
});
