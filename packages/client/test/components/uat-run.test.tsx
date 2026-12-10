/**
 * STORY-94 (the user's side): a feature's UAT run, full width, with its scenarios on one side and the one being run on
 * the other; each Pass or Fail saved, the progress said, and the run picking up where the user left off; then the
 * feature accepted and its merge as it stands. The real App over a fake host: the card server saves each result with
 * work-format's rules (the server's own tests prove its side), and the merge's facts are what a test says the server
 * last read.
 */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  doneFeature,
  evidenceState,
  FEATURE_END_MESSAGES,
  scenariosOf,
  UAT_MESSAGES,
  withScenarios,
  withUatStarted,
  type Card,
  type FeatureMergeFacts,
  type Scenario,
  type UatMergeRead,
} from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { PROJECT, renderApp, sidebar } from "../harness.tsx";
import { cardOf } from "../work-fixtures.ts";

afterEach(cleanup);

const scenario = (title: string, expected: string): Scenario => ({
  title,
  steps: ["Open the app", `${title} with a password`],
  expected,
  story: "STORY-5",
});
const ONE = scenario("Sign in", "The home page shows");
const TWO = scenario("Sign out", "The sign-in page shows");
const FEATURE = cardOf({ id: "FEAT-2", type: "feature", status: "active", title: "Sign-in" });
const STORY = cardOf({ id: "STORY-5", type: "story", parent: "FEAT-2", status: "Done", title: "Password" });
const ready = withScenarios(
  withUatStarted(FEATURE, "2026-12-01T10:00:00Z"),
  [ONE, TWO],
  "session:t",
  "2026-12-01T10:05:00Z",
);
const FACTS: FeatureMergeFacts = {
  base: "main",
  branch: "feature/FEAT-2",
  behind: false,
  conflicts: false,
  pr: "open",
  remoteAhead: false,
  baseBusy: false,
  checks: "running",
};

type Host = Parameters<typeof renderApp>[0];
type App = ReturnType<typeof renderApp>;

const page = () => screen.getByRole("region", { name: "UAT" });
const run = () => screen.getByRole("region", { name: "FEAT-2: Sign-in" });
const list = () => within(run()).getByRole("navigation", { name: UAT_COPY.scenarios });
/** The scenario being run: a region named by its title. */
const current = (title: string) => within(run()).getByRole("region", { name: title });
const progress = () => run().querySelector(".page-description")!.textContent;
const item = () => page().querySelector<HTMLElement>('.uat-item[data-feature="FEAT-2"]');
const feature = (app: App) => app.cardsIn(PROJECT.dir).find((c) => c.id === "FEAT-2")!;

async function openRun(card: Card = ready, host: Host = {}) {
  const app = renderApp({ cards: { [PROJECT.dir]: [card, STORY] }, uat: true, ...host });
  await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
  await app.user.click(within(item()!).getByRole("button", { name: UAT_COPY.openRun }));
  return app;
}

const click = (app: App, title: string, name: string) =>
  app.user.click(within(current(title)).getByRole("button", { name }));

describe("AC1: the run is a checklist, full width", () => {
  it("lists the scenarios on one side and runs the first on the other, with its steps, result and Pass and Fail", async () => {
    await openRun();
    expect(run().closest(".page")!.classList.contains("uat-run-page")).toBe(true);
    const names = within(list())
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual([`${UAT_COPY.notRun}Sign in`, `${UAT_COPY.notRun}Sign out`]);
    expect(
      within(list())
        .getByRole("button", { name: /Sign in/ })
        .getAttribute("aria-current"),
    ).toBe("step");
    const one = current("Sign in");
    expect(within(one).getByText(UAT_COPY.from("STORY-5"))).toBeTruthy();
    expect(within(one).getByText("Sign in with a password")).toBeTruthy();
    expect(within(one).getByText("The home page shows")).toBeTruthy();
    expect(within(one).getByRole("button", { name: UAT_COPY.pass }).getAttribute("aria-pressed")).toBe("false");
    expect(within(one).getByRole("button", { name: UAT_COPY.fail })).toBeTruthy();
  });

  it("runs the scenario the user picks from the list", async () => {
    const app = await openRun();
    await app.user.click(within(list()).getByRole("button", { name: /Sign out/ }));
    expect(within(current("Sign out")).getByText("The sign-in page shows")).toBeTruthy();
  });
});

describe("AC2 and AC3: each Pass or Fail is saved, and the run shows its progress", () => {
  it("saves a Pass on the card, says 1 of 2 passed, and goes on to the next scenario", async () => {
    const app = await openRun();
    expect(progress()).toBe("0 of 2 passed");
    await click(app, "Sign in", UAT_COPY.pass);
    expect(app.calls).toContain(`uatResult:${PROJECT.dir}:FEAT-2:0:passed`);
    expect(scenariosOf(feature(app)).map((s) => s.result)).toEqual(["passed", undefined]);
    expect(progress()).toBe("1 of 2 passed");
    expect(within(current("Sign out")).getByText("The sign-in page shows")).toBeTruthy();
    expect(within(list()).getByRole("button", { name: /Sign in/ }).textContent).toBe(
      `${UAT_COPY.result.passed}Sign in`,
    );
  });

  it("saves a Fail, which the progress counts, and the scenario says so when the user goes back to it", async () => {
    const app = await openRun();
    await click(app, "Sign in", UAT_COPY.fail);
    // A Fail asks what went wrong (STORY-95), and saves with it.
    await app.user.type(within(current("Sign in")).getByLabelText(UAT_COPY.note), "The home page never shows");
    await click(app, "Sign in", UAT_COPY.fail);
    expect(scenariosOf(feature(app)).map((s) => s.result)).toEqual(["failed", undefined]);
    expect(progress()).toBe("0 of 2 passed · 1 failed");
    await app.user.click(within(list()).getByRole("button", { name: /Sign in/ }));
    expect(within(current("Sign in")).getByRole("button", { name: UAT_COPY.fail }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(evidenceState(feature(app)).accepted).toBe(false);
  });

  it("picks up where the user left off after leaving the run", async () => {
    const app = await openRun();
    await click(app, "Sign in", UAT_COPY.pass);
    await app.user.click(within(run()).getByRole("button", { name: "Back" }));
    expect(item()!.querySelector(".uat-status")!.textContent).toBe(`${UAT_COPY.status.ready} · 1 of 2 passed`);
    await app.user.click(within(item()!).getByRole("button", { name: UAT_COPY.openRun }));
    expect(current("Sign out")).toBeTruthy();
    expect(progress()).toBe("1 of 2 passed");
  });

  it("picks up where the user left off after a restart: the results come from the card", async () => {
    const saved = (await openRun()).cardsIn(PROJECT.dir);
    cleanup();
    const app = renderApp({ cards: { [PROJECT.dir]: saved }, uat: true });
    await app.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
    await app.user.click(within(item()!).getByRole("button", { name: UAT_COPY.openRun }));
    expect(current("Sign in")).toBeTruthy();
    await click(app, "Sign in", UAT_COPY.pass);
    cleanup();
    const again = renderApp({ cards: { [PROJECT.dir]: app.cardsIn(PROJECT.dir) }, uat: true });
    await again.user.click(await within(sidebar()).findByRole("button", { name: UAT_COPY.view }));
    await again.user.click(within(item()!).getByRole("button", { name: UAT_COPY.openRun }));
    expect(current("Sign out")).toBeTruthy();
    expect(progress()).toBe("1 of 2 passed");
  });

  it("says why when the result isn't saved, and stays on the scenario", async () => {
    const app = await openRun(ready, { uatResult: async () => ({ ok: false, error: UAT_MESSAGES.changed }) });
    await click(app, "Sign in", UAT_COPY.pass);
    expect((await within(run()).findByRole("alert")).textContent).toBe(UAT_MESSAGES.changed);
    expect(current("Sign in")).toBeTruthy();
    expect(progress()).toBe("0 of 2 passed");
  });

  it("stops saying why once the user picks another scenario", async () => {
    const app = await openRun(ready, { uatResult: async () => ({ ok: false, error: UAT_MESSAGES.changed }) });
    await click(app, "Sign in", UAT_COPY.pass);
    expect(await within(run()).findByRole("alert")).toBeTruthy();
    await app.user.click(within(list()).getByRole("button", { name: /Sign out/ }));
    expect(current("Sign out")).toBeTruthy();
    expect(within(run()).queryByRole("alert")).toBeNull();
  });
});

/** Opens the run and passes both scenarios. */
async function passAll(host: Host = {}) {
  const app = await openRun(ready, host);
  await click(app, "Sign in", UAT_COPY.pass);
  await click(app, "Sign out", UAT_COPY.pass);
  return app;
}

describe("AC4 and AC5: every scenario passed accepts the feature, which merges once its checks pass", () => {
  it("records the user's Accept on the card and says the feature merges once its checks pass", async () => {
    const app = await passAll();
    expect(evidenceState(feature(app)).accepted).toBe(true);
    expect(progress()).toBe("2 of 2 passed");
    const note = within(run()).getByRole("status");
    expect(note.textContent).toBe(UAT_COPY.merge.merging("main"));
    // The run took its last result: nothing more can be clicked.
    for (const name of [UAT_COPY.pass, UAT_COPY.fail])
      expect(within(current("Sign out")).getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    await app.user.click(within(run()).getByRole("button", { name: "Back" }));
    expect(item()!.querySelector(".uat-status")!.textContent).toBe(UAT_COPY.mergeStatus.merging);
  });

  it("says what the merge waits on, as the server last read it", async () => {
    const app = await passAll({ uatReads: { "FEAT-2": { facts: FACTS } } });
    expect(app.calls.filter((c) => c.startsWith("uatResult:"))).toHaveLength(2);
    expect(within(run()).getByRole("status").textContent).toBe(
      `${UAT_COPY.merge.merging("main")} ${FEATURE_END_MESSAGES.running}`,
    );
  });

  it("says its checks failed, and that it isn't merged, while CI fails", async () => {
    const reads: Record<string, UatMergeRead> = {};
    const app = await passAll({ uatReads: reads });
    reads["FEAT-2"] = { facts: { ...FACTS, checks: "failed" } };
    app.pushCard(PROJECT.dir, feature(app));
    const note = within(run()).getByRole("status");
    expect(note.dataset.merge).toBe("failed");
    expect(note.textContent).toBe(UAT_COPY.merge.failed("main"));
    expect(feature(app).status).toBe("active");
    await app.user.click(within(run()).getByRole("button", { name: "Back" }));
    expect(item()!.querySelector(".uat-status")!.textContent).toBe(UAT_COPY.mergeStatus.failed);
  });

  it("says it is merged once the merge made it Done, and the list no longer holds it", async () => {
    const app = await passAll();
    app.pushCard(
      PROJECT.dir,
      doneFeature(feature(app), "feature/FEAT-2", "main", null, "system", "2026-12-01T11:00:00Z"),
    );
    expect(within(run()).getByRole("status").textContent).toBe(UAT_COPY.merge.merged("main"));
    await app.user.click(within(run()).getByRole("button", { name: "Back" }));
    expect(item()).toBeNull();
    expect(within(page()).getByText(UAT_COPY.empty)).toBeTruthy();
  });

  it("shows the merge on the feature's card too", async () => {
    const app = await passAll();
    await app.user.click(within(run()).getByRole("button", { name: UAT_COPY.openCard }));
    const pane = await screen.findByRole("complementary", { name: "FEAT-2 card" });
    const line = pane.querySelector<HTMLElement>(".card-uat")!;
    expect(line.dataset.uat).toBe("merging");
    expect(line.textContent).toContain(UAT_COPY.mergeStatus.merging);
  });
});

/** The feature's card's UAT line, opened from the run. */
async function cardLine(app: App) {
  await app.user.click(within(run()).getByRole("button", { name: UAT_COPY.openCard }));
  const pane = await screen.findByRole("complementary", { name: "FEAT-2 card" });
  return pane.querySelector<HTMLElement>(".card-uat")!;
}

describe("STORY-94 review: the run and the card say the same of the merge", () => {
  it("says on the card too that its checks failed", async () => {
    const app = await passAll({ uatReads: { "FEAT-2": { facts: { ...FACTS, checks: "failed" } } } });
    const line = await cardLine(app);
    expect(line.dataset.uat).toBe("failed");
    expect(line.textContent).toContain(UAT_COPY.mergeStatus.failed);
  });

  it("says why the last try to merge failed while it still waits", async () => {
    const why = "Couldn't merge the PR: base branch was modified.";
    await passAll({ uatReads: { "FEAT-2": { facts: { ...FACTS, checks: "passed" }, error: why } } });
    expect(within(run()).getByRole("status").textContent).toBe(`${UAT_COPY.merge.merging("main")} ${why}`);
  });

  it("says it merged, and to switch to main, while its branch is still checked out; the card says merged", async () => {
    const note = "feature/FEAT-2 is still open in the project, so its cards stay there. Switch the project to main.";
    const app = await passAll({ uatReads: { "FEAT-2": { merged: note } } });
    const status = within(run()).getByRole("status");
    expect(status.dataset.merge).toBe("merged");
    expect(status.textContent).toBe(`${UAT_COPY.merge.merged("main")} ${note}`);
    const line = await cardLine(app);
    expect(line.dataset.uat).toBe("merged");
    expect(line.textContent).toContain(UAT_COPY.mergeStatus.merged);
  });
});
