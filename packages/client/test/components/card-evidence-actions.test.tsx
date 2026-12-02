/**
 * STORY-79, review of the card's actions: one action in one place with one busy state, and a bar that holds only
 * actions. While a gap offers Run checks or Create PR, the checks or PR section leaves out its own copy, and both run
 * through one shared state, so a second run can't start while one is in flight. The story's agent and model sit on a
 * line under the title. The real App over a fake host whose card server builds the view with work-format's rules.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import type { Card, CardChecks, CardPr } from "@featra/work-format";
import { CARD_COPY, PR_COPY } from "../../src/card-pane.ts";
import { EVIDENCE_COPY } from "../../src/card-evidence.ts";
import { PROJECT, renderApp } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

type Host = Parameters<typeof renderApp>[0];
const STORY = "STORY-5";
const NOT_RUN: CardChecks = { running: false, idle: null, last: null, failedAcs: [], note: null };
const NO_PR: CardPr = { status: null, create: true, opening: false, note: null };

const cards = (status: string, change: (c: Card) => Card = (c) => c) => ({
  [PROJECT.dir]: [
    cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Delegation" }),
    change({
      ...cardOf({ id: STORY, type: "story", parent: "FEAT-2", status, title: "Spawn five" }),
      acs: [{ text: "Spawns five", done: true, test: "e2e/spawn.spec.ts" }],
    }),
  ],
});

async function openPane(status: string, host: Host = {}, change?: (c: Card) => Card) {
  const app = renderApp({ cards: cards(status, change), ...host });
  await screen.findByRole("region", { name: "Work list" });
  await app.user.click(screen.getByRole("button", { name: "Delegation" }));
  await app.user.click(screen.getByRole("button", { name: "Spawn five" }));
  const pane = await screen.findByRole("complementary", { name: `${STORY} card` });
  await within(pane).findByRole("region", { name: "Acceptance criteria" });
  return { ...app, pane };
}
const gapsIn = (pane: HTMLElement) => within(pane).queryByRole("group", { name: EVIDENCE_COPY.gaps });
const section = (pane: HTMLElement, name: string) => within(pane).getByRole("region", { name });
const noop = (): void => {};
/** A host call that stays in flight until released. */
function held() {
  let release = noop;
  const call = () => new Promise<{ ok: true }>((done) => (release = () => done({ ok: true })));
  return { call, release: () => release() };
}

describe("one action in one place: a gap owns Run checks and Create PR while it offers them", () => {
  it("leaves Re-run out of the checks section while the gap offers Run checks, and shows it with no gap", async () => {
    const inReview = await openPane("In Review", { cardChecks: { [STORY]: NOT_RUN } });
    const gaps = gapsIn(inReview.pane) as HTMLElement;
    expect(within(gaps).getByRole("button", { name: GAP_COPY.actions["run-checks"] })).toBeTruthy();
    const checks = section(inReview.pane, CARD_COPY.checks.title);
    expect(within(checks).queryByRole("button", { name: CARD_COPY.checks.rerun })).toBeNull();
    cleanup();
    const building = await openPane("In Progress", { cardChecks: { [STORY]: NOT_RUN } });
    expect(gapsIn(building.pane)).toBeNull();
    const own = section(building.pane, CARD_COPY.checks.title);
    expect(within(own).getByRole("button", { name: CARD_COPY.checks.rerun })).toBeTruthy();
  });

  it("leaves Create PR out of the PR section while the gap offers it", async () => {
    const { pane } = await openPane("In Review", { cardPrs: { [STORY]: NO_PR } });
    const gaps = gapsIn(pane) as HTMLElement;
    expect(within(gaps).getByRole("button", { name: GAP_COPY.actions["create-pr"] })).toBeTruthy();
    expect(within(section(pane, CARD_COPY.pr)).queryByRole("button", { name: PR_COPY.create })).toBeNull();
  });
});

describe("one busy state: a run in flight can't be started again", () => {
  it("disables the gap's Run checks while its run is in flight, so a second press sends nothing", async () => {
    const slow = held();
    const { pane, user, calls } = await openPane("In Review", {
      cardChecks: { [STORY]: NOT_RUN },
      review: { rerunChecks: slow.call },
    });
    const run = within(gapsIn(pane) as HTMLElement).getByRole("button", { name: GAP_COPY.actions["run-checks"] });
    await user.click(run);
    await waitFor(() => expect((run as HTMLButtonElement).disabled).toBe(true));
    await user.click(run);
    expect(calls.filter((c) => c.startsWith("rerunChecks:"))).toEqual([`rerunChecks:${PROJECT.dir}:${STORY}`]);
    slow.release();
    await waitFor(() => expect((run as HTMLButtonElement).disabled).toBe(false));
  });

  it("shares Create PR's state with the PR section, which says the PR is opening while the gap's run is in flight", async () => {
    const slow = held();
    const { pane, user, calls } = await openPane("In Review", {
      cardPrs: { [STORY]: NO_PR },
      review: { createPr: slow.call },
    });
    const create = within(gapsIn(pane) as HTMLElement).getByRole("button", { name: GAP_COPY.actions["create-pr"] });
    await user.click(create);
    await within(section(pane, CARD_COPY.pr)).findByText(PR_COPY.opening);
    await user.click(create);
    expect(calls.filter((c) => c.startsWith("createPr:"))).toEqual([`createPr:${PROJECT.dir}:${STORY}`]);
    slow.release();
  });
});

describe("the bar holds only actions: the agent and model are on a line under the title", () => {
  it("shows the story's agent and model under the title, and not in the action bar", async () => {
    const { pane } = await openPane("In Progress", {}, (c) => ({
      ...c,
      agent: "Developer",
      model: "opus",
      sessions: ["story-chat-1"],
    }));
    const name = await within(pane).findByText("Developer · opus");
    const bar = within(pane).getByRole("group", { name: EVIDENCE_COPY.actions });
    expect(bar.contains(name)).toBe(false);
    const title = within(pane).getByRole("button", { name: "Title: Spawn five" });
    const ladder = within(pane).getByRole("list", { name: EVIDENCE_COPY.ladder });
    expect(title.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(name.compareDocumentPosition(ladder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
