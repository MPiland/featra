/**
 * STORY-100, the user's side: a bug's checks run on its feature's branch wherever that is, so its card offers them
 * though nobody has the branch checked out and the card itself can't be edited here. A failure shows the output and
 * the same next step a story gets, Run checks, which asks the server to run them again. The real App over a fake host
 * whose card server builds the view with work-format's own rules.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import { BUG_CHECKS_COPY, type Card, type CardChecks } from "@featra/work-format";
import { CARD_COPY } from "../../src/card-pane.ts";
import { EVIDENCE_COPY } from "../../src/card-evidence.ts";
import { PROJECT, renderApp, type HostOptions } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" });
const BUG = cardOf({ id: "BUG-3", type: "bug", parent: "FEAT-2", status: "Acceptance", title: "Lost focus" });
const FAILED: CardChecks = {
  running: false,
  idle: null,
  last: { passed: false, command: "node check.cjs", at: "2026-11-12T10:00:00Z", output: "still loses focus" },
  failedAcs: [],
  note: null,
};

/** Opens `card`'s pane, its branch checked out nowhere and its checks failed. */
async function openAway(card: Card, host: HostOptions = {}) {
  const app = renderApp({
    ...host,
    away: [card.id],
    cardChecks: host.cardChecks ?? { [card.id]: FAILED },
    cards: { [PROJECT.dir]: [FEATURE, card] },
  });
  await screen.findByRole("region", { name: "Work list" });
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(screen.getByRole("button", { name: card.title }));
  const pane = await screen.findByRole("complementary", { name: `${card.id} card` });
  return { ...app, pane };
}

describe("a bug's checks on a branch nobody has checked out", () => {
  it("show a failure on its card, with Run checks, which runs them again", async () => {
    const { pane, user, calls } = await openAway(BUG);
    const checks = await within(pane).findByRole("region", { name: CARD_COPY.checks.title });
    expect(within(checks).getByLabelText("Failing output").textContent).toBe("still loses focus");
    const gaps = within(pane).getByRole("group", { name: EVIDENCE_COPY.gaps });
    await user.click(within(gaps).getByRole("button", { name: GAP_COPY.actions["run-checks"] }));
    await waitFor(() => expect(calls).toContain(`rerunChecks:${PROJECT.dir}:BUG-3`));
  });

  it("say where they run, when that depends on whether a PR includes the bug's commit", async () => {
    const where = { ...FAILED, where: BUG_CHECKS_COPY.local };
    const { pane } = await openAway(BUG, { cardChecks: { [BUG.id]: where } });
    const checks = await within(pane).findByRole("region", { name: CARD_COPY.checks.title });
    expect(within(checks).getByText(BUG_CHECKS_COPY.local)).toBeTruthy();
  });

  it("offers a story's none while it is read-only", async () => {
    const story = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "In Review", title: "Lost focus" });
    const { pane } = await openAway(story);
    const gaps = within(pane).queryByRole("group", { name: EVIDENCE_COPY.gaps });
    expect(gaps && within(gaps).queryByRole("button", { name: GAP_COPY.actions["run-checks"] })).toBeFalsy();
    expect(within(pane).queryByRole("button", { name: CARD_COPY.checks.rerun })).toBeNull();
  });
});
