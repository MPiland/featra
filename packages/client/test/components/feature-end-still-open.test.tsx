/**
 * BUG-147: a feature that merged while its branch is still open in the project. Its review screen says that it merged
 * and what stays to do, once, and offers nothing more. The real App over a fake host, as in feature-end.test.tsx.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { FEATURE_END_COPY, type Card, type FeatureMergeState } from "@featra/work-format";
import { findReview, findWorkList, PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const ID = "FEAT-2";
const LEFT = "feature/2-delegation is still open in the project, so its cards stay there. Switch the project to main.";
/** What the server says of it: merged, while its card on the open branch is still in progress. */
const MERGED: FeatureMergeState = { mergeable: false, blocked: LEFT, merged: true };
const FEATURE: Card = cardOf({ id: ID, type: "feature", status: "active", title: "Delegation" });

/** The review screen of FEAT-2, with every story done, opened from Work. */
async function openReview(state: FeatureMergeState) {
  const host: Parameters<typeof renderApp>[0] = {
    cards: { [PROJECT.dir]: [FEATURE, cardOf({ id: "STORY-5", type: "story", parent: ID, status: "Done" })] },
    cardMerges: { [ID]: state },
    review: { approveFeature: async () => ({ ok: true, remains: [LEFT] }) },
  };
  const app = renderApp(host);
  await app.user.click(screen.getByRole("button", { name: "Work" }));
  await findWorkList();
  await app.user.click(await screen.findByRole("button", { name: `Review ${ID}` }));
  return { app, host, shown: await findReview(`Review ${ID}`) };
}

/** Once it says that the feature merged: how often it says what stays to do, and its buttons that would merge it. */
async function merged(shown: HTMLElement) {
  await within(shown).findByText(FEATURE_END_COPY.merged("main"));
  return {
    left: within(shown).queryAllByText(LEFT).length,
    buttons: within(shown).queryAllByRole("button", { name: /^(Approve|Merge) / }).length,
  };
}

it("says that it merged and what stays to do, with no button", async () => {
  expect(await merged((await openReview(MERGED)).shown)).toEqual({ left: 1, buttons: 0 });
});

it("still says it once when the click that merged it said it too", async () => {
  const { app, host, shown } = await openReview({ mergeable: true, blocked: null });
  await app.user.click(await within(shown).findByRole("button", { name: FEATURE_END_COPY.approveOf(ID) }));
  await within(shown).findByText(LEFT);
  host.cardMerges![ID] = MERGED;
  app.pushCard(PROJECT.dir, { ...FEATURE, title: "Delegation again" });
  expect(await merged(shown)).toEqual({ left: 1, buttons: 0 });
});
