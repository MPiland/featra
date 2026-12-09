/**
 * STORY-96 (the user's side): a UAT run beside the feature's running app. For a project with a dev server Featra can
 * start, the run shows the Browser pane beside its scenarios, starts the dev server, and says when it can't; other
 * projects keep the checklist. What the user annotates while a scenario is open goes with that scenario's Fail or
 * with feedback. The real App over a fake host: the main process's take is the desktop's to prove (annotations.ts),
 * and keeping and sending them on to the Dev Lead the server's (uat-annotations.test.ts).
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { UAT_MESSAGES, withScenarios, withUatStarted, type Scenario } from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import type { AnnotationsState } from "../../src/annotations.ts";
import { BROWSER_COPY } from "../../src/browser.ts";
import type { UatLead } from "../card-server-uat.ts";
import { PROJECT, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";
import { annotation, SAVED } from "./send-steps.tsx";

afterEach(cleanup);

const AT = "2026-12-01T10:05:00Z";
const scenario = (title: string): Scenario => ({ title, steps: [title], expected: `${title} works`, story: "STORY-5" });
const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Sign-in" });
const STORY = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Done", title: "Password" });
const ready = withScenarios(withUatStarted(FEATURE, AT), [scenario("Sign in"), scenario("Sign out")], "session:t", AT);

type Host = Parameters<typeof renderApp>[0];
type App = ReturnType<typeof renderApp>;

const run = () => screen.getByRole("region", { name: "FEAT-2: Sign-in" });
const current = (title: string) => within(run()).getByRole("region", { name: title });
const list = () => within(run()).getByRole("navigation", { name: UAT_COPY.scenarios });
const feedbackPart = () => within(run()).getByRole("region", { name: UAT_COPY.feedback });
const pane = () => screen.queryByRole("complementary", { name: BROWSER_COPY.pane("FEAT-2") });
const results = (app: App) => app.calls.filter((c) => c.startsWith("uatResult:"));
const takes = (app: App) => app.browser.log.filter((c) => c.startsWith("take:")).map((c) => c.split(":").at(-1));
/** The pane's list holding the annotations `ids`, each with its comment `Fix <id>`. */
const listed = (...ids: string[]): AnnotationsState => ({
  annotating: false,
  list: ids.map((id) => annotation(id, `Fix ${id}`)),
  editing: null,
  capturing: false,
});

async function openRun(host: Host = {}) {
  const app = renderApp({ cards: { [PROJECT.dir]: [ready, STORY] }, uat: true, preview: true, ...host });
  await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
  const item = screen.getByRole("region", { name: "UAT" }).querySelector<HTMLElement>('[data-feature="FEAT-2"]')!;
  await app.user.click(within(item).getByRole("button", { name: UAT_COPY.openRun }));
  return app;
}
const click = (app: App, title: string, name: string) =>
  app.user.click(within(current(title)).getByRole("button", { name }));
async function fail(app: App, title: string, note: string) {
  await click(app, title, UAT_COPY.fail);
  await app.user.type(within(current(title)).getByLabelText(UAT_COPY.note), note);
  await click(app, title, UAT_COPY.fail);
}
const pick = (app: App, title: string) =>
  app.user.click(within(list()).getByRole("button", { name: new RegExp(title) }));
async function sendFeedback(app: App, text: string) {
  const field = within(feedbackPart()).getByRole("textbox");
  await app.user.clear(field);
  await app.user.type(field, text);
  await app.user.click(within(feedbackPart()).getByRole("button", { name: UAT_COPY.sendFeedback }));
}
const BUSY = { ok: false as const, error: "The card is busy." };
/** A server that answers the first Pass or Fail with `first`, and saves none of them. */
const firstRefused = (first: { ok: false; error: string } = BUSY) => {
  let tries = 0;
  return async () => (++tries === 1 ? first : { ok: true as const });
};

describe("AC1: the run shows the preview beside the scenarios", () => {
  it("shows the feature's Browser pane beside the run, for a project with a dev server", async () => {
    await openRun();
    expect(pane()).toBeTruthy();
    expect(run().closest("[data-preview]")?.contains(pane())).toBe(true);
    expect(within(run()).getByRole("navigation", { name: UAT_COPY.scenarios })).toBeTruthy();
  });

  it("keeps the plain checklist for a project without one", async () => {
    const app = await openRun({ preview: false });
    expect(current("Sign in")).toBeTruthy();
    expect(pane()).toBeNull();
    expect(app.calls.filter((c) => c.startsWith("browserStart:"))).toEqual([]);
  });

  it("gives way to the checklist when closed, and Browser opens it again", async () => {
    const app = await openRun();
    await app.user.click(within(pane()!).getByRole("button", { name: BROWSER_COPY.close }));
    expect(pane()).toBeNull();
    await app.user.click(within(run()).getByRole("button", { name: BROWSER_COPY.open }));
    expect(pane()).toBeTruthy();
  });
});

describe("AC2: the run starts the preview, and says when it can't", () => {
  it("starts the feature's dev server", async () => {
    const app = await openRun();
    await within(pane()!).findByRole("textbox", { name: BROWSER_COPY.address });
    expect(app.calls).toContain(`browserStart:${PROJECT.dir}:FEAT-2`);
  });

  it("says why when it can't start", async () => {
    const why = "No dev server command is confirmed for this project.";
    await openRun({ browserStart: async () => ({ ok: false, error: why }) });
    expect((await within(pane()!).findByRole("alert")).textContent).toBe(why);
  });
});

describe("AC3: annotations go with the open scenario's failure or feedback", () => {
  it("sends those made while the scenario was open with its Fail", async () => {
    const app = await openRun();
    await app.browser.annotations(listed("a1"));
    await fail(app, "Sign in", "Broken");
    expect(results(app)).toEqual([`uatResult:${PROJECT.dir}:FEAT-2:0:failed:Broken:#1:Fix a1:${SAVED[0]}`]);
    expect(takes(app)).toEqual(["a1"]);
  });

  it("keeps each with the scenario it was made in when the user moves on", async () => {
    const app = await openRun();
    await app.browser.annotations(listed("a1"));
    await click(app, "Sign in", UAT_COPY.pass);
    await app.browser.annotations(listed("a1", "a2"));
    await fail(app, "Sign out", "Gone");
    expect(results(app).at(-1)).toBe(`uatResult:${PROJECT.dir}:FEAT-2:1:failed:Gone:#1:Fix a2:${SAVED[0]}`);
    expect(takes(app)).toEqual(["a2"]);
  });

  it("numbers a later Fail's past the run's earlier ones", async () => {
    const app = await openRun();
    await app.browser.annotations(listed("a1"));
    await fail(app, "Sign in", "Broken");
    await app.browser.annotations(listed("a2"));
    await fail(app, "Sign out", "Gone");
    expect(results(app).at(-1)).toBe(`uatResult:${PROJECT.dir}:FEAT-2:1:failed:Gone:#2:Fix a2:${SAVED[1]}`);
  });

  it("sends none the user removed", async () => {
    const app = await openRun();
    await app.browser.annotations(listed("a1", "a2"));
    await app.browser.annotations(listed("a2"));
    await fail(app, "Sign in", "Broken");
    expect(results(app)).toEqual([`uatResult:${PROJECT.dir}:FEAT-2:0:failed:Broken:#1:Fix a2:${SAVED[0]}`]);
  });

  it("sends them with feedback, numbered from 1", async () => {
    const app = await openRun();
    await app.browser.annotations(listed("a1"));
    const feedback = within(run()).getByRole("region", { name: UAT_COPY.feedback });
    await app.user.type(within(feedback).getByRole("textbox"), "Could be bigger");
    await app.user.click(within(feedback).getByRole("button", { name: UAT_COPY.sendFeedback }));
    expect(app.calls).toContain(`uatFeedback:${PROJECT.dir}:FEAT-2:Could be bigger:#1:Fix a1:${SAVED[0]}`);
  });

  it("sends a Fail without any when none were made", async () => {
    const app = await openRun();
    await fail(app, "Sign in", "Broken");
    expect(results(app)).toEqual([`uatResult:${PROJECT.dir}:FEAT-2:0:failed:Broken`]);
    expect(takes(app)).toEqual([]);
  });

  it("holds what a Fail took when it couldn't be saved, and sends it with the next try", async () => {
    let tries = 0;
    const app = await openRun({
      uatResult: async () => (++tries === 1 ? { ok: false, error: "The card is busy." } : { ok: true }),
    });
    await app.browser.annotations(listed("a1"));
    await fail(app, "Sign in", "Broken");
    expect(within(run()).getByRole("alert").textContent).toBe("The card is busy.");
    await click(app, "Sign in", UAT_COPY.fail);
    const sent = `uatResult:${PROJECT.dir}:FEAT-2:0:failed:Broken:#1:Fix a1:${SAVED[0]}`;
    expect(results(app)).toEqual([sent, sent]);
    expect(takes(app)).toEqual(["a1"]);
  });
});

describe("AC3: annotations a call took and couldn't send", () => {
  it("say how many wait for the next Fail, and another scenario's Fail numbers past them", async () => {
    const app = await openRun({ uatResult: firstRefused() });
    await app.browser.annotations(listed("a1"));
    await fail(app, "Sign in", "Broken");
    expect(within(current("Sign in")).getByText(UAT_COPY.held(1))).toBeTruthy();
    await pick(app, "Sign out");
    await app.browser.annotations(listed("a2"));
    await fail(app, "Sign out", "Gone");
    expect(results(app).at(-1)).toBe(`uatResult:${PROJECT.dir}:FEAT-2:1:failed:Gone:#2:Fix a2:${SAVED[1]}`);
  });

  it("are dropped when the user passes the scenario after all", async () => {
    const app = await openRun({ uatResult: firstRefused() });
    await app.browser.annotations(listed("a1"));
    await fail(app, "Sign in", "Broken");
    await click(app, "Sign in", UAT_COPY.cancel);
    await click(app, "Sign in", UAT_COPY.pass);
    await pick(app, "Sign in");
    expect(within(current("Sign in")).queryByText(UAT_COPY.held(1))).toBeNull();
    await fail(app, "Sign in", "Broken after all");
    expect(results(app).at(-1)).toBe(`uatResult:${PROJECT.dir}:FEAT-2:0:failed:Broken after all`);
  });

  it("are dropped, and the run says to annotate again, when another failure of the run has their numbers", async () => {
    const app = await openRun({ uatResult: firstRefused({ ok: false, error: UAT_MESSAGES.annotationsTaken }) });
    await app.browser.annotations(listed("a1"));
    await fail(app, "Sign in", "Broken");
    expect(within(run()).getByRole("alert").textContent).toBe(UAT_MESSAGES.annotationsTaken);
    expect(within(current("Sign in")).queryByText(UAT_COPY.held(1))).toBeNull();
    await click(app, "Sign in", UAT_COPY.fail);
    expect(results(app).at(-1)).toBe(`uatResult:${PROJECT.dir}:FEAT-2:0:failed:Broken`);
  });

  it("go with the next feedback, whichever scenario is open then", async () => {
    const lead: UatLead = { refuses: "The Dev Lead is busy." };
    const app = await openRun({ uatLead: lead });
    await app.browser.annotations(listed("a1"));
    await sendFeedback(app, "Could be bigger");
    expect(within(feedbackPart()).getByText(UAT_COPY.held(1))).toBeTruthy();
    delete lead.refuses;
    await pick(app, "Sign out");
    await sendFeedback(app, "Could be bigger");
    const sent = app.calls.findLast((c) => c.startsWith("uatFeedback:"));
    expect(sent).toBe(`uatFeedback:${PROJECT.dir}:FEAT-2:Could be bigger:#1:Fix a1:${SAVED[0]}`);
  });
});

describe("AC3: an annotation started before the user moves on", () => {
  it("belongs to the scenario open when its capture started, though it appears after", async () => {
    const app = await openRun();
    await app.browser.annotations({ ...listed(), capturing: true });
    await click(app, "Sign in", UAT_COPY.pass);
    await app.browser.annotations(listed("a1"));
    await pick(app, "Sign in");
    await fail(app, "Sign in", "Broken");
    expect(results(app).at(-1)).toBe(`uatResult:${PROJECT.dir}:FEAT-2:0:failed:Broken:#1:Fix a1:${SAVED[0]}`);
  });
});
