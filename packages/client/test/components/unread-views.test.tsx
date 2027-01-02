/**
 * BUG-157: the UAT view, an open run, a review screen and a feature's card keep what they show while the feature's
 * worktree has lost its files, say why, and offer nothing. Real App over the fake host, whose lists, cards and reviews
 * work-format builds.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  CHANGES_COPY,
  FEATURE_END_COPY,
  recordChangesAsked,
  withFeedback,
  withScenarios,
  withUatResult,
  withUatStarted,
  withUatStatus,
  type Card,
  type CardChecks,
  type Scenario,
} from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { CARD_COPY } from "../../src/card-pane.ts";
import { UNREAD_COPY } from "../../src/work-list.ts";
import { LOST_WORDS } from "../card-server.ts";
import { findCard, findReview, findWorkList, PROJECT, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const AT = "2026-12-01T10:05:00Z";
const LOST = ["FEAT-2", "STORY-5"];
const scenario = (title: string): Scenario => ({ title, steps: [title], expected: `${title} works`, story: "STORY-5" });
const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Sign-in" });
const STORY = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Done", title: "Password" });
const ready = withScenarios(withUatStarted(FEATURE, AT), [scenario("Sign in"), scenario("Sign out")], "session:t", AT);
type Host = Parameters<typeof renderApp>[0];

/** The App, and what makes the server see the feature's files as missing, or back. */
function start(feature: Card, host: Host = {}) {
  const lost: string[] = [];
  const app = renderApp({ cards: { [PROJECT.dir]: [feature, STORY] }, lost, ...host });
  return {
    ...app,
    see: (ids: string[]) => {
      lost.splice(0, lost.length, ...ids);
      app.pushCard(PROJECT.dir, feature);
    },
  };
}
const item = () => screen.getByRole("region", { name: UAT_COPY.view }).querySelector<HTMLElement>(".uat-item")!;
const run = () => screen.getByRole("region", { name: "FEAT-2: Sign-in" });
const button = (el: HTMLElement, name: string) => within(el).queryByRole<HTMLButtonElement>("button", { name });

async function inUat(feature: Card, host: Host = {}) {
  const app = start(feature, { uat: true, ...host });
  await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
  return app;
}

describe.each(["folder", "files"] as const)("the UAT view while a feature's %s can't be read", (lostAs) => {
  it("keeps the feature, where it stands and its run, and says why", async () => {
    const app = await inUat(ready, { lostAs });
    const before = item().querySelector(".uat-status")!.textContent;
    app.see(LOST);
    expect(item().querySelector(".uat-status")!.textContent).toBe(before);
    expect(within(item()).getByText(UNREAD_COPY.why[lostAs])).toBeTruthy();
    await app.user.click(button(item(), UAT_COPY.openRun)!);
    expect(within(run()).getByText(`${UNREAD_COPY.why[lostAs]} ${UNREAD_COPY.next}`)).toBeTruthy();
  });
});

describe("a run that is open when its feature's folder goes", () => {
  it("stays on its scenario and takes no result until the folder is back, when what was typed is still there", async () => {
    const app = await inUat(ready);
    await app.user.click(button(item(), UAT_COPY.openRun)!);
    await app.user.click(button(within(run()).getByRole("navigation"), `${UAT_COPY.notRun}Sign out`)!);
    const current = () => within(run()).getByRole("region", { name: "Sign out" });
    await app.user.click(button(current(), UAT_COPY.fail)!);
    await app.user.type(within(current()).getByLabelText(UAT_COPY.note), "It hangs");
    await app.user.type(within(run()).getByPlaceholderText(UAT_COPY.feedbackHint), "Nice");

    app.see(LOST);
    expect(run().querySelector(".page-description")!.textContent).toBe("0 of 2 passed");
    for (const name of [UAT_COPY.fail, UAT_COPY.sendNow]) expect(button(current(), name)!.disabled).toBe(true);
    expect(button(run(), UAT_COPY.sendFeedback)).toBeNull();

    app.see([]);
    expect(within(run()).queryByText(UNREAD_COPY.next, { exact: false })).toBeNull();
    expect(within(current()).getByLabelText<HTMLTextAreaElement>(UAT_COPY.note).value).toBe("It hangs");
    expect(within(run()).getByPlaceholderText<HTMLTextAreaElement>(UAT_COPY.feedbackHint).value).toBe("Nice");
    await app.user.click(button(current(), UAT_COPY.fail)!);
    expect(app.calls).toContain(`uatResult:${PROJECT.dir}:FEAT-2:1:failed:It hangs`);
  });

  it("keeps the failures and the feedback it shows, with no way to send them", async () => {
    const failed = ["Sign in", "Sign out"].reduce(
      (c, t, i) => withUatResult(c, i, t, "failed", AT, `${t} broke`)!,
      ready,
    );
    const app = await inUat(withFeedback(failed, "Bigger text").card);
    await app.user.click(button(item(), UAT_COPY.openRun)!);
    expect(button(run(), UAT_COPY.send)).toBeTruthy();
    app.see(LOST);
    expect(within(run()).getByRole("region", { name: UAT_COPY.unsentLabel }).textContent).toContain("Sign out broke");
    expect(within(run()).getByText("Bigger text")).toBeTruthy();
    expect(button(run(), UAT_COPY.send)).toBeNull();
  });
});

describe("a feature whose Tester couldn't start, and whose folder is missing", () => {
  it("says so on the UAT view, its run and its card, without Write scenarios again", async () => {
    const app = await inUat(withUatStatus(FEATURE, "no-tools", AT));
    expect(button(item(), UAT_COPY.retry)).toBeTruthy();
    app.see(LOST);
    const stuck = UAT_COPY.stuck["no-tools"];
    expect(within(item()).getByText(stuck)).toBeTruthy();
    expect(button(item(), UAT_COPY.retry)).toBeNull();
    await app.user.click(button(item(), UAT_COPY.openRun)!);
    expect(within(run()).getByText(stuck)).toBeTruthy();
    expect(button(run(), UAT_COPY.retry)).toBeNull();
    await app.user.click(button(run(), UAT_COPY.openCard)!);
    const pane = await findCard("FEAT-2 card");
    expect(within(pane).getByText(stuck)).toBeTruthy();
    expect(button(pane, UAT_COPY.retry)).toBeNull();
    app.see([]);
    expect(button(pane, UAT_COPY.retry)).toBeTruthy();
  });
});

describe("a review screen that is open when its feature's folder goes", () => {
  const RERUN = CARD_COPY.checks.rerun;
  const checks: CardChecks = { running: false, idle: null, last: null, failedAcs: [], note: null };

  async function open() {
    const app = start(recordChangesAsked(FEATURE, "Rename Save.", "user", AT), {
      cardMerges: { "FEAT-2": { mergeable: true, blocked: null } },
      cardChecks: { "FEAT-2": checks },
      reviewDiffs: { "FEAT-2": { files: 4, added: 45, removed: 2 } },
    });
    await findWorkList();
    await app.user.click(await screen.findByRole("button", { name: "Review FEAT-2" }));
    const shown = await findReview("Review FEAT-2");
    await within(shown).findByRole("button", { name: FEATURE_END_COPY.approveOf("FEAT-2") });
    return { app, shown };
  }

  it("keeps the stories, the changes asked and the diff, says why, and has nothing to do but go back", async () => {
    const { app, shown } = await open();
    expect(button(shown, RERUN)).toBeTruthy();
    const diff = shown.querySelector(".rv-facts")!.textContent;
    app.see(LOST);
    expect(within(shown).getByText("Password")).toBeTruthy();
    expect(within(shown).getByText("Rename Save.")).toBeTruthy();
    expect(shown.querySelector(".rv-facts")!.textContent).toBe(diff);
    expect(within(shown).getByText(LOST_WORDS.folder)).toBeTruthy();
    for (const name of [RERUN, CHANGES_COPY.dismiss, CHANGES_COPY.notYet, FEATURE_END_COPY.approveOf("FEAT-2")])
      expect(button(shown, name)).toBeNull();
  });

  it("has no Re-run on the feature's card either, whose checks stay", async () => {
    const { app, shown } = await open();
    await app.user.click(button(shown, "Back")!);
    await findWorkList();
    await app.user.click(screen.getByRole("button", { name: "Feature progress of FEAT-2" }));
    const progress = await screen.findByRole("complementary", { name: "FEAT-2 progress" });
    await app.user.click(within(progress).getByRole("button", { name: "FEAT-2 card" }));
    const pane = await findCard("FEAT-2 card");
    expect(button(pane, RERUN)).toBeTruthy();
    app.see(LOST);
    expect(within(pane).getByRole("region", { name: CARD_COPY.checks.title })).toBeTruthy();
    expect(button(pane, RERUN)).toBeNull();
  });
});
