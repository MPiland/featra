/**
 * STORY-93 (the user's side): the UAT view lists the features waiting at UAT with where each stands, a feature's card
 * says it too, and each links to the other; the Inbox says when a feature is ready to test; Project settings has the
 * switch. The real App over a fake host: the card server builds the Work list and card views with work-format's rules,
 * and the cards change as the server's UAT service changes them (its own tests prove that side).
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { SERVER_UNAVAILABLE } from "../../src/bridge.ts";
import { afterEach, describe, expect, it } from "vitest";
import { withScenarios, withUatStarted, withUatStatus, type Card, type Scenario } from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { CHAT_COPY } from "../../src/chats.ts";
import { INBOX_COPY } from "../../src/inbox.ts";
import { PROJECT, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { main, openSettings, WORK } from "./settings/helpers.tsx";

afterEach(cleanup);

const SCENARIO: Scenario = {
  title: "Sign in",
  steps: ["Open the app", "Sign in with a password"],
  expected: "The home page shows",
  story: "STORY-5",
};
const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Sign-in" });
const STORY = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Done", title: "Password" });
const writing = withUatStarted(FEATURE, "2026-12-01T10:00:00Z");
const ready = withScenarios(writing, [SCENARIO], "session:tester-1", "2026-12-01T10:05:00Z");
const noTools = withUatStatus(FEATURE, "no-tools", "2026-12-01T10:00:00Z");
const failed = withUatStatus(writing, "failed", "2026-12-01T10:01:00Z");
const WEBSITE = { dir: "/home/me/website", name: "website" };
const cards = (feature: Card) => ({ [PROJECT.dir]: [feature, STORY] });

type App = ReturnType<typeof renderApp>;
const uatButton = () => within(sidebar()).queryByRole("button", { name: UAT_COPY.view });
const page = () => screen.getByRole("region", { name: UAT_COPY.view });
/** A feature's run, in place of the list. */
const runPage = () => screen.getByRole("region", { name: "FEAT-2: Sign-in" });
/** The feature whose run the page shows: the page holds it in data-run. */
const runOf = () => runPage().closest<HTMLElement>(".page")!.dataset.run;
const item = () => page().querySelector<HTMLElement>('.uat-item[data-feature="FEAT-2"]')!;

/** The server tells the Inbox FEAT-2 is ready to test. */
const tell = (app: App) =>
  app.chats.inbox.ready([{ project: PROJECT.dir, feature: "FEAT-2", title: "Sign-in", since: "2026-12-01T10:05:00Z" }]);

async function openUat(feature: Card = writing, host: Parameters<typeof renderApp>[0] = {}) {
  const app = renderApp({ cards: cards(feature), uat: true, ...host });
  await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
  return app;
}

describe("AC1: with UAT off nothing changes", () => {
  it("has no UAT view in the sidebar, nor a UAT line on the feature's card", async () => {
    const { user } = renderApp({ cards: cards(writing) });
    await screen.findByRole("region", { name: "Work list" });
    expect(uatButton()).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Feature progress of FEAT-2" }));
    const progress = await screen.findByRole("complementary", { name: "FEAT-2 progress" });
    await user.click(within(progress).getByRole("button", { name: "FEAT-2 card" }));
    const pane = await screen.findByRole("complementary", { name: "FEAT-2 card" });
    expect(pane.querySelector(".card-uat")).toBeNull();
  });
});

/** New chat's list of roles, once `count` have loaded. */
async function newChat(count: number, host: Parameters<typeof renderApp>[0]) {
  const { user } = renderApp(host);
  await user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const list = await screen.findByRole("list", { name: CHAT_COPY.roles });
  await expect.poll(() => within(list).queryAllByRole("button").length).toBe(count);
  return list;
}

describe("AC1: New chat offers the Tester only while the project has UAT on", () => {
  it("leaves the Tester out with UAT off", async () => {
    const list = await newChat(5, {});
    expect(within(list).queryByRole("button", { name: /^Tester/ })).toBeNull();
  });

  it("offers the Tester with UAT on", async () => {
    const list = await newChat(6, { uat: true });
    expect(within(list).getByRole("button", { name: /^Tester/ })).toBeTruthy();
  });
});

describe("AC1: the switch in Project settings", () => {
  it("is off by default, and saves uat when the user turns it on", async () => {
    const app = renderApp();
    await openSettings(app.user, WORK);
    const section = await within(main()).findByRole("region", { name: UAT_COPY.view });
    const toggle = within(section).getByRole("switch", { name: UAT_COPY.setting });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await app.user.click(toggle);
    await within(section).findByRole("switch", { name: UAT_COPY.setting, checked: true });
    expect(app.calls).toContain(`checks.set:${PROJECT.dir}:{"uat":true}`);
  });
});

describe("AC3: the UAT view lists the features waiting at UAT", () => {
  it("says none is waiting while none is", async () => {
    await openUat(FEATURE);
    expect(within(page()).getByRole("heading", { level: 2, name: UAT_COPY.view })).toBeTruthy();
    expect(within(page()).getByText(UAT_COPY.empty)).toBeTruthy();
  });

  it("shows the feature writing its scenarios, then ready to test with how many, as its card changes", async () => {
    const app = await openUat();
    expect(item().dataset.status).toBe("writing");
    expect(within(item()).getByText("Sign-in")).toBeTruthy();
    expect(within(item()).getByText(UAT_COPY.status.writing)).toBeTruthy();
    app.pushCard(PROJECT.dir, ready);
    expect(item().dataset.status).toBe("ready");
    expect(item().querySelector(".uat-status")!.textContent).toBe("Ready to test · 1 scenario");
  });

  it("opens the run, which lists each scenario with its steps, result and story, and goes back", async () => {
    const { user } = await openUat(ready);
    await user.click(within(item()).getByRole("button", { name: UAT_COPY.openRun }));
    const run = runPage();
    expect(runOf()).toBe("FEAT-2");
    expect(within(run).getByRole("heading", { level: 2, name: "FEAT-2: Sign-in" })).toBeTruthy();
    // STORY-94 made the run a checklist: the scenario being run is a region named by its title.
    const scenario = within(run).getByRole("region", { name: "Sign in" });
    expect(within(scenario).getByRole("heading", { level: 3, name: "Sign in" })).toBeTruthy();
    expect(within(scenario).getByText(UAT_COPY.from("STORY-5"))).toBeTruthy();
    expect(within(scenario).getByText("Sign in with a password")).toBeTruthy();
    expect(within(scenario).getByText("The home page shows")).toBeTruthy();
    await user.click(within(run).getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("region", { name: "FEAT-2: Sign-in" })).toBeNull();
    expect(item()).toBeTruthy();
  });

  it("links the run to the feature's card, and the card's status back to the run", async () => {
    const { user } = await openUat(ready);
    await user.click(within(item()).getByRole("button", { name: UAT_COPY.openRun }));
    await user.click(within(runPage()).getByRole("button", { name: UAT_COPY.openCard }));
    const pane = await screen.findByRole("complementary", { name: "FEAT-2 card" });
    const line = pane.querySelector<HTMLElement>(".card-uat")!;
    expect(line.dataset.uat).toBe("ready");
    expect(line.textContent).toContain(UAT_COPY.status.ready);
    await user.click(within(line).getByRole("button", { name: UAT_COPY.openRun }));
    expect(runOf()).toBe("FEAT-2");
  });

  it("opens the card from the list too, where it says the scenarios are being written", async () => {
    const { user } = await openUat();
    await user.click(within(item()).getByRole("button", { name: UAT_COPY.openCard }));
    const pane = await screen.findByRole("complementary", { name: "FEAT-2 card" });
    expect(pane.querySelector(".card-uat")!.textContent).toContain(UAT_COPY.status.writing);
  });
});

describe("AC2: a Tester that couldn't start says why, and the user writes the scenarios again", () => {
  it("says the project's agents get no Featra tools, on the list, the run and the card, each with the way to retry", async () => {
    const { user } = await openUat(noTools);
    expect(item().dataset.status).toBe("no-tools");
    expect(within(item()).getByText(UAT_COPY.status["no-tools"])).toBeTruthy();
    expect(within(item()).getByText(UAT_COPY.stuck["no-tools"])).toBeTruthy();
    expect(within(item()).getByRole("button", { name: UAT_COPY.retry })).toBeTruthy();
    await user.click(within(item()).getByRole("button", { name: UAT_COPY.openRun }));
    expect(within(runPage()).getByText(UAT_COPY.stuck["no-tools"])).toBeTruthy();
    expect(within(runPage()).queryByText(UAT_COPY.noScenarios)).toBeNull();
    expect(within(runPage()).getByRole("button", { name: UAT_COPY.retry })).toBeTruthy();
    await user.click(within(runPage()).getByRole("button", { name: UAT_COPY.openCard }));
    const pane = await screen.findByRole("complementary", { name: "FEAT-2 card" });
    expect(pane.querySelector<HTMLElement>(".card-uat")!.dataset.uat).toBe("no-tools");
    expect(within(pane).getByText(UAT_COPY.stuck["no-tools"])).toBeTruthy();
    expect(within(pane).getByRole("button", { name: UAT_COPY.retry })).toBeTruthy();
  });

  it("writes the scenarios again after a failed start: the feature is writing, with no retry left", async () => {
    const app = await openUat(failed);
    expect(item().dataset.status).toBe("failed");
    expect(within(item()).getByText(UAT_COPY.stuck.failed)).toBeTruthy();
    await app.user.click(within(item()).getByRole("button", { name: UAT_COPY.retry }));
    expect(app.calls).toContain(`writeScenarios:${PROJECT.dir}:FEAT-2`);
    await within(item()).findByText(UAT_COPY.status.writing);
    expect(item().dataset.status).toBe("writing");
    expect(within(item()).queryByRole("button", { name: UAT_COPY.retry })).toBeNull();
  });

  it("says why, when writing them again is refused", async () => {
    const why = "Not saved. Featra MCP is off for this project.";
    const app = await openUat(noTools, { review: { writeScenarios: async () => ({ ok: false, error: why }) } });
    await app.user.click(within(item()).getByRole("button", { name: UAT_COPY.retry }));
    expect((await within(item()).findByRole("alert")).textContent).toBe(why);
    expect(item().dataset.status).toBe("no-tools");
  });
});

describe("AC3: the UAT view belongs to the projects with UAT on", () => {
  it("goes back to Work when the user switches to a project without UAT on, from the UAT view", async () => {
    const app = renderApp({
      projects: [PROJECT, WEBSITE],
      cards: { ...cards(writing), [WEBSITE.dir]: [FEATURE, STORY] },
      uat: [PROJECT.dir],
    });
    await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
    expect(item().dataset.status).toBe("writing");
    await app.user.click(screen.getByRole("button", { name: /^Switch project: / }));
    await app.user.click(screen.getByRole("menuitemradio", { name: "website" }));
    await screen.findByRole("region", { name: "Work list" });
    expect(screen.queryByRole("region", { name: UAT_COPY.view })).toBeNull();
    expect(uatButton()).toBeNull();
  });

  it("stays on UAT when the project switched to can't be reached yet: no list says UAT is off (BUG-76)", async () => {
    const app = renderApp({
      projects: [PROJECT, WEBSITE],
      cards: { ...cards(writing), [WEBSITE.dir]: [FEATURE, STORY] },
      uat: [PROJECT.dir, WEBSITE.dir],
      workUnreachable: { [WEBSITE.dir]: SERVER_UNAVAILABLE },
    });
    await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
    await app.user.click(screen.getByRole("button", { name: /^Switch project: / }));
    await app.user.click(screen.getByRole("menuitemradio", { name: "website" }));
    await expect.poll(() => app.watching(WEBSITE.dir)).toBeGreaterThan(0);
    await act(async () => {});
    expect(screen.getByRole("region", { name: UAT_COPY.view })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Work list" })).toBeNull();
  });
});

describe("AC4: the Inbox says when a feature is ready to test", () => {
  it("lists it, counts it, and opens its run", async () => {
    const app = renderApp({ cards: cards(ready), uat: true });
    tell(app);
    await app.user.click(within(sidebar()).getByRole("button", { name: /^Inbox/ }));
    const inbox = screen.getByRole("region", { name: INBOX_COPY.title });
    const row = await within(inbox).findByText(UAT_COPY.inboxReady("FEAT-2"));
    const li = row.closest<HTMLElement>("li.inbox-item")!;
    expect(li.dataset.ready).toBeDefined();
    expect(within(li).getByText("Sign-in")).toBeTruthy();
    expect(inbox.querySelector(".page-description")!.textContent).toBe(INBOX_COPY.count(1));
    await app.user.click(within(li).getByRole("button", { name: UAT_COPY.openRun }));
    expect(runOf()).toBe("FEAT-2");
  });
});

/** A stalled item's git reason: its own block, apart from the sentence before it. */
const reason = (li: HTMLElement) => within(li).getByLabelText(UAT_COPY.gitSaid);

describe("BUG-66: the Inbox says when a Tester couldn't start", () => {
  /** Git's reason as the server keeps it: what the hook printed, two lines here. */
  const WHY = "✖ subject may not be empty\n✖ type may not be empty";
  const STALLED = {
    project: PROJECT.dir,
    feature: "FEAT-2",
    title: "Sign-in",
    why: WHY,
    since: "2026-12-01T10:05:00Z",
  };
  const kind = UAT_COPY.inboxStalled("FEAT-2");

  /** The server tells the Inbox FEAT-2's Tester couldn't start; the Inbox, opened, and the item. */
  async function stalledItem(app: App) {
    app.chats.inbox.stalled([STALLED]);
    await app.user.click(within(sidebar()).getByRole("button", { name: /^Inbox/ }));
    const inbox = screen.getByRole("region", { name: INBOX_COPY.title });
    const li = (await within(inbox).findByText(kind)).closest<HTMLElement>("li.inbox-item")!;
    return { inbox, li };
  }

  it("lists it with git's reason, counts it, and Try again starts the Tester", async () => {
    const app = renderApp({ cards: cards(writing), uat: true });
    const { inbox, li } = await stalledItem(app);
    expect(li.dataset.stalled).toBe("FEAT-2");
    expect(within(li).getByText("Sign-in")).toBeTruthy();
    expect(reason(li).textContent).toBe(WHY);
    // True of both refusals, the start's and the "didn't start" one's, whose card still says `writing` (PR #146).
    expect(within(li).getByText("Git didn't save it, so the Tester didn't start.")).toBeTruthy();
    expect(inbox.querySelector(".page-description")!.textContent).toBe(INBOX_COPY.count(1));
    await app.user.click(within(li).getByRole("button", { name: UAT_COPY.tryAgainLabel("FEAT-2") }));
    expect(app.calls).toContain(`writeScenarios:${PROJECT.dir}:FEAT-2`);
    app.chats.inbox.stalled([]);
    await waitFor(() => expect(within(inbox).queryByText(kind)).toBeNull());
  });

  it("says why when Try again is refused, and keeps the item", async () => {
    const why = "Couldn't commit FEAT-2's card, so nothing was saved. Still not now";
    const app = renderApp({
      cards: cards(writing),
      uat: true,
      review: { writeScenarios: async () => ({ ok: false, error: why }) },
    });
    const { li } = await stalledItem(app);
    await app.user.click(within(li).getByRole("button", { name: UAT_COPY.tryAgainLabel("FEAT-2") }));
    expect((await within(li).findByRole("alert")).textContent).toBe(why);
    expect(reason(li).textContent).toBe(WHY);
  });

  it("shows git's reason apart from what it means, line for line", async () => {
    const { li } = await stalledItem(renderApp({ cards: cards(writing), uat: true }));
    const said = reason(li);
    expect(said.tagName).toBe("PRE");
    expect(said.textContent.split("\n")).toEqual(["✖ subject may not be empty", "✖ type may not be empty"]);
    const meaning = within(li).getByText(UAT_COPY.stalledWhy);
    expect(meaning.contains(said)).toBe(false);
    expect(meaning.nextElementSibling).toBe(said);
  });
});
