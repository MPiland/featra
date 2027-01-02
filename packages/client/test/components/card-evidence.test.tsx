/**
 * STORY-79 (the user's side): evidence first on the card. The ladder stepper leads the card pane's header and a story's
 * Work row; a criterion ticked without a passing linked test reads Reported; each gap says what is missing and offers
 * its action; the card's actions sit in one bar ending in More; the PR never contradicts the stage. The real App over a
 * fake host whose card server builds the view with work-format's real rules.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EVIDENCE_WORDS, GAP_COPY, LADDER_LABELS, LADDER_STEPS } from "@featra/work-format/evidence-ladder";
import { PR_STAGE_COPY } from "@featra/work-format/pr-stage";
import {
  ABANDON_COPY,
  mergedStory,
  provenEvent,
  recordAcceptance,
  recordEvidence,
  setStatus,
  VERIFIED,
  type Card,
  type CardChecks,
  type CardPr,
} from "@featra/work-format";
import { CARD_COPY } from "../../src/card-pane.ts";
import { EVIDENCE_COPY } from "../../src/card-evidence.ts";
import { PROJECT, findWorkList, renderApp, findCard } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { actionGroupProblems, variantOf } from "./action-groups.ts";

afterEach(cleanup);

type Host = Parameters<typeof renderApp>[0];

const STORY = "STORY-5";
const URL = "https://github.com/acme/app/pull/14";
/** STORY-5 with its first criterion ticked and linked to a test that hasn't passed, its second open with no test. */
const written = (c: Card): Card => ({
  ...c,
  acs: [
    { text: "Spawns five", done: true, test: "e2e/spawn.spec.ts" },
    { text: "Shows them", done: false, test: null },
  ],
});
const cards = (status: string, change: (c: Card) => Card = (c) => c) => ({
  [PROJECT.dir]: [
    cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
    change(written(cardOf({ id: STORY, type: "story", parent: "FEAT-2", status, title: "Spawn five" }))),
  ],
});
const NOT_RUN: CardChecks = { running: false, idle: null, last: null, failedAcs: [], note: null };

/** Moved to review by its session: an agent's word on the card. */
const reported = (c: Card) => setStatus(c, "In Review", "session:a1", "2026-11-03T00:00:00Z");
/** AC 1, or `ac`, proven by a passing linked test. */
const proven = (c: Card, ac = 1) => recordEvidence(c, provenEvent(ac), "system", "2026-11-03T00:00:00Z");
/** Verified, and accepted by the user. */
const accepted = (c: Card) =>
  recordAcceptance(recordEvidence(c, VERIFIED, "system", "2026-11-03T00:00:00Z"), true, "user", "2026-11-04T00:00:00Z");
/** Merged into its feature by Featra, with its PR recorded. */
const merged = (c: Card) => ({ ...mergedStory(c, "feature/2", "system", "2026-11-03T00:00:00Z"), pr: URL });

const rowOf = () => screen.getByRole("row", { name: /Spawn five/ });

async function openPane(status: string, host: Host = {}, change?: (c: Card) => Card) {
  const app = renderApp({ cards: cards(status, change), ...host });
  await findWorkList();
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(screen.getByRole("button", { name: "Spawn five" }));
  const pane = await findCard(`${STORY} card`);
  await within(pane).findByRole("region", { name: "Acceptance criteria" });
  return { ...app, pane };
}

describe("AC1: the ladder leads the card's header and the story's Work row", () => {
  it("draws the title, then the ladder as a stepper, with no step current while none is reached", async () => {
    const { pane } = await openPane("In Review");
    const title = within(pane).getByRole("button", { name: "Title: Spawn five" });
    const ladder = within(pane).getByRole("list", { name: EVIDENCE_COPY.ladder });
    expect(title.compareDocumentPosition(ladder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const steps = within(ladder).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["Reported: no", "Verified: no", "Proven: no", "Accepted: no"]);
    expect(steps.filter((s) => s.getAttribute("aria-current") === "step")).toEqual([]);
  });

  it("marks the step an agent reported as current", async () => {
    const { pane } = await openPane("In Progress", {}, reported);
    const ladder = within(pane).getByRole("list", { name: EVIDENCE_COPY.ladder });
    const current = within(ladder)
      .getAllByRole("listitem")
      .filter((s) => s.getAttribute("aria-current") === "step");
    expect(current.map((s) => s.textContent)).toEqual(["Reported: yes"]);
  });

  it("leads the story's Work row with its ladder, which says the steps held and the proven count on hover", async () => {
    const app = renderApp({ cards: cards("In Review") });
    await findWorkList();
    await app.user.click(screen.getByRole("button", { name: "Delegation" }));
    const pips = rowOf().querySelector<HTMLElement>(".ladder-pips") as HTMLElement;
    const title = within(rowOf()).getByRole("button", { name: "Spawn five" });
    expect(pips.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pips.textContent).toBe(EVIDENCE_COPY.rowHeld([], 0, 2));
    expect(pips.getAttribute("data-tip")).toBe(EVIDENCE_COPY.rowTip(null, 0, 2));
  });

  it.each([
    ["Acceptance", "one of its criteria isn't proven", (c: Card) => accepted(proven(c)), 1, "no"],
    ["Done", "one of its criteria isn't proven", (c: Card) => accepted(proven(c)), 1, "no"],
    ["Acceptance", "every criterion is proven", (c: Card) => accepted(proven(proven(c), 2)), 2, "yes"],
  ])(
    "draws Proven on an accepted story in %s as its count says: %s (BUG-154)",
    async (status, _, change, done, says) => {
      const { pane } = await openPane(status, {}, change);
      const steps = within(within(pane).getByRole("list", { name: EVIDENCE_COPY.ladder })).getAllByRole("listitem");
      expect(steps.map((s) => s.textContent)).toEqual([
        "Reported: yes",
        "Verified: yes",
        `Proven: ${says}`,
        "Accepted: yes",
      ]);
      expect(within(pane).getByRole("region", { name: "Acceptance criteria" }).textContent).toContain(
        EVIDENCE_COPY.proven(done, 2),
      );
      const pips = rowOf().querySelector<HTMLElement>(".ladder-pips") as HTMLElement;
      const held = LADDER_STEPS.filter((step) => step !== "proven" || says === "yes");
      expect(pips.textContent).toBe(EVIDENCE_COPY.rowHeld(held, done, 2));
      expect([...pips.querySelectorAll("i")].map((i) => !i.classList.contains("tone-idle"))).toEqual(
        LADDER_STEPS.map((step) => held.includes(step)),
      );
      expect(pips.dataset.tip).toBe(EVIDENCE_COPY.rowTip("accepted", done, 2));
    },
  );
});

describe("AC2: a criterion ticked without a passing linked test is Reported", () => {
  it("shows Reported, not a tick, and counts only proven criteria", async () => {
    const { pane } = await openPane("In Review");
    const section = within(pane).getByRole("region", { name: "Acceptance criteria" });
    const ticked = within(section).getByText("Spawns five").closest("li") as HTMLElement;
    expect(within(ticked).getByText(LADDER_LABELS.reported).getAttribute("data-tip")).toBe(EVIDENCE_WORDS.Reported);
    expect(ticked.getAttribute("data-standing")).toBe("reported");
    expect(section.textContent).toContain(EVIDENCE_COPY.proven(0, 2));
  });

  it("shows a criterion whose linked test passed as proven", async () => {
    const { pane } = await openPane("In Review", {}, proven);
    const section = within(pane).getByRole("region", { name: "Acceptance criteria" });
    const ticked = within(section).getByText("Spawns five").closest("li") as HTMLElement;
    expect(within(ticked).queryByText(LADDER_LABELS.reported)).toBeNull();
    expect(section.textContent).toContain(EVIDENCE_COPY.proven(1, 2));
  });
});

describe("AC3: the card says what evidence is missing and offers the action that supplies it", () => {
  it("offers Run checks for checks that haven't run, and runs them", async () => {
    const { pane, user, calls } = await openPane("In Review", { cardChecks: { [STORY]: NOT_RUN } });
    const gaps = within(pane).getByRole("group", { name: EVIDENCE_COPY.gaps });
    expect(gaps.textContent).toContain(GAP_COPY.checksNotRun);
    expect(gaps.textContent).toContain(GAP_COPY.notProven("1 not run yet, 1 with no linked test"));
    const run = within(gaps).getAllByRole("button");
    expect(run.map((b) => b.textContent)).toEqual([GAP_COPY.actions["run-checks"]]);
    await user.click(run[0]!);
    await waitFor(() => expect(calls).toContain(`rerunChecks:${PROJECT.dir}:${STORY}`));
  });

  it("offers Create PR when the story has none, and creates it", async () => {
    const pr: CardPr = { status: null, create: true, opening: false, note: null };
    const { pane, user, calls } = await openPane("In Review", { cardPrs: { [STORY]: pr } });
    const gaps = within(pane).getByRole("group", { name: EVIDENCE_COPY.gaps });
    expect(gaps.textContent).toContain(GAP_COPY.noPr);
    await user.click(within(gaps).getByRole("button", { name: GAP_COPY.actions["create-pr"] }));
    await waitFor(() => expect(calls).toContain(`createPr:${PROJECT.dir}:${STORY}`));
  });

  it("points a story waiting on the user to Accept and Send back in the bar, with no second button", async () => {
    const { pane } = await openPane("Acceptance");
    const gaps = within(pane).getByRole("group", { name: EVIDENCE_COPY.gaps });
    expect(gaps.textContent).toContain(GAP_COPY.notAccepted);
    expect(gaps.textContent).toContain(EVIDENCE_COPY.sendBackHint);
    expect(within(gaps).queryByRole("button", { name: GAP_COPY.actions.accept })).toBeNull();
    const bar = within(pane).getByRole("group", { name: EVIDENCE_COPY.actions });
    expect(within(bar).getByRole("button", { name: CARD_COPY.acceptOf(STORY) })).toBeTruthy();
  });

  it("says nothing is missing on a story still being built", async () => {
    const { pane } = await openPane("In Progress", { cardChecks: { [STORY]: NOT_RUN } });
    expect(within(pane).queryByRole("group", { name: EVIDENCE_COPY.gaps })).toBeNull();
  });
});

describe("AC4: the card's actions sit in one bar, ending in More", () => {
  it("puts the stage's main action first and More last, with one primary", async () => {
    const { pane } = await openPane("Acceptance");
    const bar = within(pane).getByRole("group", { name: EVIDENCE_COPY.actions });
    const buttons = within(bar).getAllByRole("button");
    expect(buttons[0]?.getAttribute("aria-label")).toBe(CARD_COPY.acceptOf(STORY));
    expect(variantOf(buttons[0]!)).toBe("primary");
    expect(buttons.at(-1)?.getAttribute("aria-label")).toBe(EVIDENCE_COPY.moreOf(STORY));
    expect(actionGroupProblems(pane)).toEqual([]);
  });

  it("opens More by keyboard, asks before Abandon, and gives focus back to More", async () => {
    const { pane, user, calls } = await openPane("In Progress");
    const more = within(pane).getByRole("button", { name: EVIDENCE_COPY.moreOf(STORY) });
    more.focus();
    await user.keyboard("{ArrowDown}");
    const menu = await screen.findByRole("menu", { name: EVIDENCE_COPY.moreOf(STORY) });
    const abandon = within(menu).getByRole("menuitem", { name: EVIDENCE_COPY.abandon });
    expect(document.activeElement).toBe(abandon);
    expect(abandon.getAttribute("data-variant")).toBe("danger");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more);
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(calls).toContain(`abandonCheck:${PROJECT.dir}:${STORY}`));
    const dialog = await screen.findByRole("alertdialog", { name: ABANDON_COPY.abandon });
    await user.click(within(dialog).getByRole("button", { name: ABANDON_COPY.cancel }));
    await waitFor(() => expect(document.activeElement).toBe(more));
    expect(calls.some((c) => c.startsWith("abandonStory:"))).toBe(false);
  });
});

describe("AC6: the PR never contradicts the story's stage", () => {
  it("shows a PR read before the story merged as merged once it has", async () => {
    const pr: CardPr = { status: { state: "open", checks: "passing" }, create: false, opening: false, note: null };
    const { pane } = await openPane("Done", { cardPrs: { [STORY]: pr } }, merged);
    const section = within(pane).getByRole("region", { name: "PR" });
    expect(within(section).getByText("Merged")).toBeTruthy();
    expect(within(section).queryByText("Open")).toBeNull();
  });

  it("says why when the PR was merged outside Featra and the story wasn't", async () => {
    const pr: CardPr = { status: { state: "merged", checks: "passing" }, create: false, opening: false, note: null };
    const { pane } = await openPane("In Review", { cardPrs: { [STORY]: pr } }, (c) => ({ ...c, pr: URL }));
    const section = within(pane).getByRole("region", { name: "PR" });
    expect(section.textContent).toContain(PR_STAGE_COPY.mergedOutside);
  });
});
