/**
 * BUG-133 (the user's side): a story the user accepted whose PR was merged on GitHub though its checks failed. Its card
 * says why it isn't Verified and offers Mark done anyway, which asks once; then it is Done and still reads Not verified.
 * The real App over a fake host whose card server applies work-format's real rules.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import {
  mergedStory,
  recordAcceptance,
  UNVERIFIED_WHY,
  type Card,
  type CardPr,
  type PrChecks,
} from "@featra/work-format";
import { EVIDENCE_COPY } from "../../src/card-evidence.ts";
import { findCard, findWorkList, PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { actionGroupProblems } from "./action-groups.ts";

afterEach(cleanup);

type Host = Parameters<typeof renderApp>[0];
const STORY = "STORY-5";
const AT = "2026-11-03T00:00:00Z";
const NAME = GAP_COPY.actions["mark-done"];
const COPY = EVIDENCE_COPY.markDone(STORY);
const prWith = (checks: PrChecks): CardPr => ({
  status: { state: "merged", checks },
  create: false,
  opening: false,
  note: null,
});
/** Accepted by the user and merged, with no pass of its checks. */
const stuck = (): Card => {
  const card = cardOf({ id: STORY, type: "story", parent: "FEAT-2", status: "Acceptance", title: "Spawn five" });
  const pr = "https://github.com/acme/app/pull/14";
  return { ...recordAcceptance(mergedStory(card, "feature/2", "system", AT), true, "user", AT), pr };
};

async function openPane(checks: PrChecks = "failing", host: Host = {}) {
  const feature = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" });
  const app = renderApp({
    cards: { [PROJECT.dir]: [feature, stuck()] },
    cardPrs: { [STORY]: prWith(checks) },
    ...host,
  });
  await findWorkList();
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(screen.getByRole("button", { name: "Spawn five" }));
  const pane = await findCard(`${STORY} card`);
  const gaps = await within(pane).findByRole("group", { name: EVIDENCE_COPY.gaps });
  return { ...app, pane, gaps };
}
const pips = () => screen.getByRole("row", { name: /Spawn five/ }).querySelector<HTMLElement>(".ladder-pips")!;
const marks = (calls: string[]) => calls.filter((c) => c.startsWith("markDone:"));

describe("Mark done anyway", () => {
  it("is offered beside why the story isn't verified, asks once, and leaves it Done and not verified", async () => {
    const { pane, gaps, user, calls } = await openPane();
    expect(gaps.textContent).toContain(`Not verified: ${UNVERIFIED_WHY.prFailed}.`);
    await user.click(within(gaps).getByRole("button", { name: NAME }));
    const question = screen.getByRole("alertdialog", { name: NAME });
    expect(question.textContent).toContain(COPY.ask);
    expect(question.textContent).toContain(COPY.after);
    expect(actionGroupProblems(pane)).toEqual([]);
    expect(marks(calls)).toEqual([]);

    await user.click(within(question).getByRole("button", { name: COPY.go }));
    await waitFor(() => expect(marks(calls)).toEqual([`markDone:${PROJECT.dir}:${STORY}`]));
    await waitFor(() => expect(gaps.textContent).toContain(GAP_COPY.doneAnyway));
    expect(gaps.textContent).toContain(`Not verified: ${UNVERIFIED_WHY.prFailed}.`);
    expect(within(gaps).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(pane));
    const ladder = within(pane).getByRole("list", { name: EVIDENCE_COPY.ladder });
    expect(within(ladder).getByText("Verified").closest("li")?.textContent).toBe("Verified: no");
    expect(within(ladder).getByText("Accepted").closest("li")?.textContent).toBe("Accepted: yes");
  });

  it("does nothing on Cancel or Escape, and gives focus back to its button", async () => {
    const { gaps, user, calls } = await openPane();
    for (const answer of ["Cancel", "Escape"]) {
      await user.click(within(gaps).getByRole("button", { name: NAME }));
      const question = screen.getByRole("alertdialog", { name: NAME });
      const cancel = within(question).getByRole("button", { name: EVIDENCE_COPY.cancel });
      expect(document.activeElement).toBe(cancel);
      if (answer === "Cancel") await user.click(cancel);
      else await user.keyboard("{Escape}");
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(document.activeElement).toBe(within(gaps).getByRole("button", { name: NAME }));
    }
    expect(marks(calls)).toEqual([]);
  });

  it("says why it was refused, and stays offered", async () => {
    const error = "The checks of STORY-5 are still running. It becomes Done by itself if they pass.";
    const { gaps, user } = await openPane("failing", { review: { markDone: async () => ({ ok: false, error }) } });
    await user.click(within(gaps).getByRole("button", { name: NAME }));
    await user.click(screen.getByRole("button", { name: COPY.go }));
    expect((await within(gaps).findByRole("alert")).textContent).toBe(error);
    expect(document.activeElement).toBe(within(gaps).getByRole("button", { name: NAME }));
    // Asked again, the refusal goes.
    await user.click(within(gaps).getByRole("button", { name: NAME }));
    expect(within(gaps).queryByRole("alert")).toBeNull();
  });

  it("isn't offered while its checks run", async () => {
    const { gaps } = await openPane("pending");
    expect(within(gaps).queryByRole("button", { name: NAME })).toBeNull();
  });

  it("shows on the story's Work row that it was accepted without being verified", async () => {
    await openPane();
    expect(pips().dataset.tip).toBe(EVIDENCE_COPY.rowTip("accepted", 0, 0, true));
    expect(pips().dataset.tip).toContain("Accepted, not verified");
    expect(pips().textContent).not.toContain("Verified");
  });
});
