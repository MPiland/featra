import { readFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { CHANGES_REFUSALS, scenariosOf } from "@featra/work-format";
import { DETAILS_COPY } from "@featra/work-format/annotation-details";
import { UAT_COPY } from "@featra/work-format/uat";
import { fakeGh } from "../../../packages/server/test/fake-gh.ts";
import { expect, test, type ElectronApplication, type Locator, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { browserBox, browserClick, browserShot, browserUrl, inBrowserPage } from "./browser-page.ts";
import { freePort, setProof } from "./proof-setup.ts";
import { sizeTo } from "./size.ts";
import { current, FEATURE_CARD, featureAtUat, leadFeature, openRun, run } from "./uat-journey.ts";
import { atReviewSize } from "./ux-shot.ts";

const NOTE = "The heading should say the order shipped.";
const COMMENT = "This still says draft";
/** The width the scenario being run keeps beside the preview, so its steps and forms read as lines. */
const SCENARIO_MIN = 320;

/** What the agent was given with a message: its text blocks, joined, and how many images. */
interface Given {
  text: string;
  images: number;
}

/** How the run sits beside the preview: how far its page scrolls sideways, and the scenario's width. */
const runFit = (page: Page) =>
  page.locator(".uat-run-page").evaluate((el) => ({
    sideways: el.scrollWidth - el.clientWidth,
    scenario: Math.round(el.querySelector(".uat-run-main")?.getBoundingClientRect().width ?? 0),
  }));

/** The run is readable beside the docked preview: nothing scrolls sideways, and the scenario has `room`. */
async function readableBeside(page: Page, room = SCENARIO_MIN) {
  await expect.poll(async () => (await runFit(page)).sideways).toBeLessThanOrEqual(0);
  await expect.poll(async () => (await runFit(page)).scenario).toBeGreaterThanOrEqual(room);
}

/** The run's preview, its page loaded from the feature's dev server at `url`. */
async function previewLoaded(app: ElectronApplication, page: Page, url: string): Promise<Locator> {
  await openRun(page);
  const browser = page.getByRole("complementary", { name: "FEAT-2 browser" });
  await expect(browser).toBeVisible();
  await expect(current(page, "Ship")).toBeVisible();
  await expect.poll(() => browserUrl(app), { timeout: 90_000 }).toBe(`${url}/`);
  await expect.poll(() => inBrowserPage(app, "document.querySelector('h1')?.textContent")).toBe("Draft a feature");
  return browser;
}

/** Annotates the page's heading with COMMENT, as the user does in the preview. */
async function annotateHeading(app: ElectronApplication, browser: Locator) {
  const toggle = browser.getByRole("button", { name: "Annotate", exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const h1 = await browserBox(app, "h1");
  await expect
    .poll(() => inBrowserPage(app, `document.elementFromPoint(${h1.x + 5}, ${h1.y + 5})?.tagName`))
    .toBe("FEATRA-ANNOTATE");
  await browserClick(app, h1.x + 20, h1.y + h1.height / 2);
  const comment = browser.getByRole("textbox", { name: "Comment" });
  await expect(comment).toBeFocused();
  await comment.fill(COMMENT);
  await browser.getByRole("button", { name: "Done", exact: true }).click();
  await expect(browser.getByRole("region", { name: "Annotations" }).getByRole("listitem")).toHaveCount(1);
}

/**
 * The app on FEAT-2 at UAT with scenarios `titles`, its project's dev server set as Preview (fixture-dev-server.mjs, in
 * Settings as a user would), at the review size. Only the platform, the agents (agent.ts, which logs what each is
 * given to `promptLog`) and GitHub (fake-gh.cjs, a bare remote on disk) are faked. `journey` runs with it; all of it is
 * disposed of after.
 */
async function withPreview(
  titles: string[],
  journey: (at: {
    app: ElectronApplication;
    page: Page;
    url: string;
    promptLog: string;
    uat: Awaited<ReturnType<typeof featureAtUat>>;
  }) => Promise<void>,
) {
  const userData = await tempUserData();
  const uat = await featureAtUat(titles);
  const gh = await fakeGh({ remote: uat.remote });
  const bin = await standInClaude();
  const url = `http://127.0.0.1:${await freePort()}`;
  const promptLog = join(bin.dir, "prompts.log");
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: uat.repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      FEATRA_E2E_PROMPT_LOG: promptLog,
      // The stand-in gh comes first, so the real one and its login are never used.
      [PATH_KEY]: [gh.bin, bin.path].join(delimiter),
    });
    running = app;
    await atReviewSize(app, page);
    await setProof(page, "Preview", url);
    await journey({ app, page, url, promptLog, uat });
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await uat.dispose();
    await gh.dispose();
    await bin.dispose();
  }
}

/**
 * STORY-96: the user tests the feature in the preview beside the run. FEAT-2's run shows the Browser pane beside its
 * scenarios, with the feature's running app in it, and the run stays readable beside it. The user annotates the page
 * while "Ship" is open, fails "Ship" with a note and sends it now: the feature's Dev Lead is given the failure, the
 * marked screenshot and the annotation's details, and the card numbers the annotation on the scenario. The real app,
 * its real local server, the real MCP process, real git and a real dev server.
 */
test("UAT in the preview: an annotation goes with the scenario's failure to the Dev Lead", async () => {
  await withPreview(["Ship", "Track"], async ({ app, page, url, promptLog, uat }) => {
    await leadFeature(page, uat.repo.dir, uat.feature);

    // AC1, AC2: the run shows the feature's running app beside the scenarios, its dev server started for it.
    const browser = await previewLoaded(app, page, url);
    await readableBeside(page);
    await browserShot(app, page, "feat11-uat-preview");

    // AC3: an annotation made while "Ship" is open.
    await annotateHeading(app, browser);

    // Fail "Ship" with a note, and send it now: the annotation goes with it.
    await current(page, "Ship").getByRole("button", { name: UAT_COPY.fail }).click();
    const form = current(page, "Ship").getByRole("form", { name: UAT_COPY.fail });
    await form.getByLabel(UAT_COPY.note).fill(NOTE);
    await readableBeside(page);
    await browserShot(app, page, "feat11-uat-preview-fail");
    await form.getByRole("button", { name: UAT_COPY.sendNow }).click();
    await expect.poll(() => scenariosOf(uat.onBranch(FEATURE_CARD))[0]?.annotations, { timeout: 30_000 }).toEqual([1]);
    await expect(browser.getByRole("region", { name: "Annotations" })).toHaveCount(0);

    // The Dev Lead is given the failure, quoting the annotation, with its marked screenshot and its details.
    const given = async () =>
      (await readFile(promptLog, "utf8").catch(() => ""))
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Given)
        .find((p) => p.text.startsWith("UAT failures for FEAT-2"));
    await expect.poll(async () => (await given())?.images, { timeout: 30_000 }).toBe(1);
    const text = (await given())?.text ?? "";
    expect(text).toContain(`${NOTE} (annotation 1)`);
    expect(text).toContain(`\n${DETAILS_COPY.header}\n`);
    expect(text).toContain(COMMENT);
    await expect(run(page).getByRole("region", { name: UAT_COPY.status.sent })).toBeVisible({ timeout: 30_000 });
    await readableBeside(page);
    await browserShot(app, page, "feat11-uat-preview-sent");

    // At the app's smallest window the run still never scrolls sideways beside the preview.
    await sizeTo(app, page, 720, 480);
    await readableBeside(page, 0);
  });
});

/**
 * STORY-96: what a call took from the preview and couldn't send is held, and the run counts it beside the call. FEAT-2
 * has no Dev Lead chat yet, so feedback sent with an annotation is refused: the annotation stays held for the next
 * feedback, and "1 annotation to send" shows beside Send feedback.
 */
test("UAT in the preview: an annotation feedback couldn't send is held and counted", async () => {
  await withPreview(["Ship"], async ({ app, page, url }) => {
    const browser = await previewLoaded(app, page, url);
    await annotateHeading(app, browser);

    const form = run(page).getByRole("form", { name: UAT_COPY.feedback });
    await form.getByRole("textbox").fill(NOTE);
    await form.getByRole("button", { name: UAT_COPY.sendFeedback }).click();
    await expect(form.getByRole("alert")).toHaveText(CHANGES_REFUSALS.noLead);
    await expect(form.getByText(UAT_COPY.held(1), { exact: true })).toBeVisible();
    await expect(browser.getByRole("region", { name: "Annotations" })).toHaveCount(0);
    await readableBeside(page);
    await browserShot(app, page, "feat11-uat-preview-held");
  });
});
