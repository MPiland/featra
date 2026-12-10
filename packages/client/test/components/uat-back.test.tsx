/**
 * STORY-95 (the user's side): a Fail says what went wrong; the run's failures go to the Dev Lead when it is over, or
 * at once with Send now and stop; the run says where each one went; a follow-up run holds only the scenarios to run
 * again; and feedback that isn't a failure goes to the Dev Lead without holding the feature back. The real App over a
 * fake host: the card server applies work-format's rules (the server's own tests prove its side, uat-back.test.ts).
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  doneFeature,
  evidenceState,
  scenariosOf,
  withFailureRouted,
  withFeedback,
  withFeedbackRouted,
  withFollowUp,
  withScenarios,
  withSent,
  withUatResult,
  withUatStarted,
  type Card,
  type Scenario,
} from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import type { UatLead } from "../card-server-uat.ts";
import { PROJECT, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const AT = "2026-12-01T10:05:00Z";
const scenario = (title: string): Scenario => ({
  title,
  steps: ["Open the app", title],
  expected: `${title} works`,
  story: "STORY-5",
});
const [ONE, TWO, THREE] = [scenario("Sign in"), scenario("Sign out"), scenario("Wrong password")];
const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Sign-in" });
const STORY = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Done", title: "Password" });
const ready = withScenarios(withUatStarted(FEATURE, AT), [ONE, TWO, THREE], "session:t", AT);

/** `card` with each result in `results` saved in turn, as the run saves them. */
function ran(card: Card, results: ("passed" | "failed")[], note = "The home page never shows"): Card {
  return results.reduce((c, r, i) => {
    const next = withUatResult(c, i, scenariosOf(c)[i]!.title, r, AT, r === "failed" ? note : undefined);
    if (!next) throw new Error(`Scenario ${i} wasn't saved.`);
    return next;
  }, card);
}
const must = (card: Card | string): Card => {
  if (typeof card === "string") throw new Error(card);
  return card;
};

type Host = Parameters<typeof renderApp>[0];
type App = ReturnType<typeof renderApp>;

const run = () => screen.getByRole("region", { name: "FEAT-2: Sign-in" });
const list = () => within(run()).getByRole("navigation", { name: UAT_COPY.scenarios });
const current = (title: string) => within(run()).getByRole("region", { name: title });
const progress = () => run().querySelector(".page-description")!.textContent;
const back = () => within(run()).getByRole("region", { name: UAT_COPY.status.sent });
const feature = (app: App) => app.cardsIn(PROJECT.dir).find((c) => c.id === "FEAT-2")!;

async function openRun(card: Card = ready, host: Host = {}) {
  const app = renderApp({ cards: { [PROJECT.dir]: [card, STORY] }, uat: true, ...host });
  await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
  const item = screen.getByRole("region", { name: "UAT" }).querySelector<HTMLElement>('[data-feature="FEAT-2"]')!;
  await app.user.click(within(item).getByRole("button", { name: UAT_COPY.openRun }));
  return app;
}

const click = (app: App, title: string, name: string) =>
  app.user.click(within(current(title)).getByRole("button", { name }));
/** Fails `title` with `note`, by Fail's form button `name`. */
async function fail(app: App, title: string, note: string, name: string = UAT_COPY.fail) {
  await click(app, title, UAT_COPY.fail);
  await app.user.type(within(current(title)).getByLabelText(UAT_COPY.note), note);
  await click(app, title, name);
}

describe("AC1: Fail asks what went wrong, and the failure keeps its note", () => {
  it("won't save a Fail without a note, and says so", async () => {
    const app = await openRun();
    await click(app, "Sign in", UAT_COPY.fail);
    await click(app, "Sign in", UAT_COPY.fail);
    expect(within(current("Sign in")).getByRole("alert").textContent).toBe(UAT_COPY.noteNeeded);
    expect(app.calls.filter((c) => c.startsWith("uatResult:"))).toEqual([]);
  });

  it("saves the note with the Fail, and shows it when the user goes back to the scenario", async () => {
    const app = await openRun();
    await fail(app, "Sign in", "The home page never shows");
    expect(app.calls).toContain(`uatResult:${PROJECT.dir}:FEAT-2:0:failed:The home page never shows`);
    expect(scenariosOf(feature(app))[0]).toMatchObject({ result: "failed", note: "The home page never shows" });
    await app.user.click(within(list()).getByRole("button", { name: /Sign in/ }));
    expect(within(current("Sign in")).getByText("The home page never shows")).toBeTruthy();
  });

  it("closes the form on Cancel, saving nothing", async () => {
    const app = await openRun();
    await click(app, "Sign in", UAT_COPY.fail);
    await click(app, "Sign in", UAT_COPY.cancel);
    expect(within(current("Sign in")).queryByLabelText(UAT_COPY.note)).toBeNull();
    expect(scenariosOf(feature(app))[0]?.result).toBeUndefined();
  });
});

describe("AC2: the failures go to the Dev Lead at once", () => {
  it("sends them when the run is over, and the run takes no more results", async () => {
    const app = await openRun();
    await fail(app, "Sign in", "The home page never shows");
    await click(app, "Sign out", UAT_COPY.pass);
    await click(app, "Wrong password", UAT_COPY.pass);
    expect(progress()).toBe(UAT_COPY.status.sent);
    expect(within(back()).getByRole("status").textContent).toBe(UAT_COPY.sent);
    expect(within(back()).getByText("Sign in")).toBeTruthy();
    expect(within(back()).getByText("The home page never shows")).toBeTruthy();
    expect(within(back()).getByText(UAT_COPY.waiting)).toBeTruthy();
    for (const name of [UAT_COPY.pass, UAT_COPY.fail])
      expect(within(current("Wrong password")).getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
  });

  it("sends the failures so far and ends the run there on Send now and stop", async () => {
    const app = await openRun();
    await fail(app, "Sign in", "The home page never shows", UAT_COPY.sendNow);
    expect(app.calls).toContain(`uatResult:${PROJECT.dir}:FEAT-2:0:failed:The home page never shows:stop`);
    expect(within(back()).getByRole("status").textContent).toBe(UAT_COPY.sent);
    expect(scenariosOf(feature(app)).map((s) => s.result)).toEqual(["failed", undefined, undefined]);
  });

  it("offers to send them again when the send at the run's end didn't go", async () => {
    const app = await openRun(ran(ready, ["failed", "passed", "passed"]));
    const unsent = within(run()).getByRole("region", { name: UAT_COPY.unsentLabel });
    expect(within(unsent).getByRole("status").textContent).toBe(UAT_COPY.unsent);
    await app.user.click(within(unsent).getByRole("button", { name: UAT_COPY.send }));
    expect(app.calls).toContain(`uatSend:${PROJECT.dir}:FEAT-2`);
    expect(within(back()).getByRole("status").textContent).toBe(UAT_COPY.sent);
  });
});

describe("AC3: the user sees where each failure went", () => {
  it("says which card each failure went to, once the Dev Lead put it there", async () => {
    const sent = withSent(ran(ready, ["failed", "failed", "passed"]), AT);
    const app = await openRun(must(withFailureRouted(sent, "Sign in", "STORY-5")));
    const items = within(back()).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector(".uat-went")?.textContent)).toEqual([
      UAT_COPY.sentTo("STORY-5"),
      UAT_COPY.waiting,
    ]);
    app.pushCard(PROJECT.dir, must(withFailureRouted(feature(app), "Sign out", "BUG-3")));
    expect(within(back()).getByText(UAT_COPY.sentTo("BUG-3"))).toBeTruthy();
  });
});

describe("AC4: the follow-up run holds only the failed and affected scenarios", () => {
  it("lists them as run 2, and the other passed scenarios keep their results", async () => {
    const sent = withSent(ran(ready, ["failed", "passed", "passed"]), AT);
    const writing = withUatStarted(must(withFailureRouted(sent, "Sign in", "STORY-5")), AT);
    const app = await openRun(must(withFollowUp(writing, ["Sign out"], "session:t", AT)));
    const names = within(list())
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual([`${UAT_COPY.notRun}Sign in`, `${UAT_COPY.notRun}Sign out`]);
    expect(progress()).toBe(`${UAT_COPY.run(2)} · ${UAT_COPY.progress(0, 2)}`);
    expect(within(run()).queryByRole("region", { name: UAT_COPY.status.sent })).toBeNull();
    await click(app, "Sign in", UAT_COPY.pass);
    await click(app, "Sign out", UAT_COPY.pass);
    // The run's place names the scenario: Sign out is the second of all, and Wrong password kept its Pass.
    expect(app.calls).toContain(`uatResult:${PROJECT.dir}:FEAT-2:1:passed`);
    expect(scenariosOf(feature(app)).map((s) => s.result)).toEqual(["passed", "passed", "passed"]);
    expect(evidenceState(feature(app)).accepted).toBe(true);
  });
});

const feedback = () => within(run()).getByRole("region", { name: UAT_COPY.feedback });

describe("AC5: feedback goes to the Dev Lead and doesn't hold the feature back", () => {
  it("sends the user's feedback, keeps it on the run, and says where it went", async () => {
    const app = await openRun();
    await app.user.type(within(feedback()).getByRole("textbox"), "The button could be bigger");
    await app.user.click(within(feedback()).getByRole("button", { name: UAT_COPY.sendFeedback }));
    expect(app.calls).toContain(`uatFeedback:${PROJECT.dir}:FEAT-2:The button could be bigger`);
    expect(within(feedback()).getByText("The button could be bigger")).toBeTruthy();
    expect(within(feedback()).getByText(UAT_COPY.feedbackSent)).toBeTruthy();
    expect(within(feedback()).getByRole("textbox")).toHaveProperty("value", "");
    app.pushCard(PROJECT.dir, must(withFeedbackRouted(feature(app), 1, "roadmap")));
    expect(within(feedback()).getByText(UAT_COPY.feedbackTo("roadmap"))).toBeTruthy();
  });

  it("leaves the run to accept the feature when every scenario passes", async () => {
    const app = await openRun();
    await app.user.type(within(feedback()).getByRole("textbox"), "The button could be bigger");
    await app.user.click(within(feedback()).getByRole("button", { name: UAT_COPY.sendFeedback }));
    for (const title of ["Sign in", "Sign out", "Wrong password"]) await click(app, title, UAT_COPY.pass);
    expect(evidenceState(feature(app)).accepted).toBe(true);
  });

  it("still says where it went once the feature merged, taking no more (review fix)", async () => {
    const app = await openRun(withFeedback(ready, "The button could be bigger").card);
    for (const title of ["Sign in", "Sign out", "Wrong password"]) await click(app, title, UAT_COPY.pass);
    const merged = doneFeature(feature(app), "feature/FEAT-2", "main", null, "system", "2026-12-01T11:00:00Z");
    app.pushCard(PROJECT.dir, must(withFeedbackRouted(merged, 1, "roadmap")));
    expect(within(feedback()).getByText(UAT_COPY.feedbackTo("roadmap"))).toBeTruthy();
    expect(within(feedback()).queryByRole("textbox")).toBeNull();
  });

  it("says when the Dev Lead has it but the card didn't keep it (review fix)", async () => {
    const app = await openRun(ready, { uatLead: { unrecorded: true } });
    await app.user.type(within(feedback()).getByRole("textbox"), "The button could be bigger");
    await app.user.click(within(feedback()).getByRole("button", { name: UAT_COPY.sendFeedback }));
    expect(within(feedback()).getByRole("status").textContent).toBe(UAT_COPY.feedbackUnrecorded);
  });
});

describe("review fixes: the run's send, and clicks before the run is ready", () => {
  it("saves the result when the Dev Lead's chat refuses the failures, says why, and sends them later", async () => {
    const lead: UatLead = { refuses: "The chat is busy." };
    const app = await openRun(ready, { uatLead: lead });
    await fail(app, "Sign in", "The home page never shows");
    await click(app, "Sign out", UAT_COPY.pass);
    await click(app, "Wrong password", UAT_COPY.pass);
    expect(scenariosOf(feature(app)).map((s) => s.result)).toEqual(["failed", "passed", "passed"]);
    const unsent = within(run()).getByRole("region", { name: UAT_COPY.unsentLabel });
    expect(within(unsent).getByRole("status").textContent).toBe(UAT_COPY.unsent);
    expect(within(unsent).getByText(UAT_COPY.unsentWhy("The chat is busy."))).toBeTruthy();
    expect(within(run()).queryByRole("alert")).toBeNull();
    delete lead.refuses;
    await app.user.click(within(unsent).getByRole("button", { name: UAT_COPY.send }));
    expect(within(back()).getByRole("status").textContent).toBe(UAT_COPY.sent);
  });

  it("says when the Dev Lead has the failures but the card didn't record them", async () => {
    const app = await openRun(ready, { uatLead: { unrecorded: true } });
    await fail(app, "Sign in", "The home page never shows", UAT_COPY.sendNow);
    const unsent = within(run()).getByRole("region", { name: UAT_COPY.unsentLabel });
    expect(within(unsent).getByRole("status").textContent).toBe(UAT_COPY.unrecorded);
  });

  it("offers to send again the failures not put anywhere, and only while some aren't", async () => {
    const sent = withSent(ran(ready, ["failed", "failed", "passed"]), AT);
    const app = await openRun(must(withFailureRouted(sent, "Sign in", "STORY-5")));
    await app.user.click(within(back()).getByRole("button", { name: UAT_COPY.sendAgain }));
    expect(app.calls).toContain(`uatSend:${PROJECT.dir}:FEAT-2`);
    app.pushCard(PROJECT.dir, must(withFailureRouted(feature(app), "Sign out", "BUG-3")));
    expect(within(back()).queryByRole("button", { name: UAT_COPY.sendAgain })).toBeNull();
  });

  it("takes no Pass or Fail while the follow-up run's Tester is picking the scenarios", async () => {
    const sent = withSent(ran(ready, ["failed", "passed", "passed"]), AT);
    const app = await openRun(withUatStarted(must(withFailureRouted(sent, "Sign in", "STORY-5")), AT));
    const buttons = [UAT_COPY.pass, UAT_COPY.fail].flatMap((name) => within(run()).queryAllByRole("button", { name }));
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b.hasAttribute("disabled")).toBe(true);
    expect(app.calls.filter((c) => c.startsWith("uatResult:"))).toEqual([]);
  });
});
