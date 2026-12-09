import { readFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { scenariosOf } from "@featra/work-format";
import { DETAILS_COPY } from "@featra/work-format/annotation-details";
import { UAT_COPY } from "@featra/work-format/uat";
import { fakeGh } from "../../../packages/server/test/fake-gh.ts";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { browserBox, browserClick, browserUrl, inBrowserPage } from "./browser-page.ts";
import { freePort, setProof } from "./proof-setup.ts";
import { current, FEATURE_CARD, featureAtUat, leadFeature, openRun, run } from "./uat-journey.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const NOTE = "The heading should say the order shipped.";
const COMMENT = "This still says draft";

/** What the agent was given with a message: its text blocks, joined, and how many images. */
interface Given {
  text: string;
  images: number;
}

/**
 * STORY-96: the user tests the feature in the preview beside the run. The project has a dev server Featra can start
 * (fixture-dev-server.mjs, set in Settings as a user would), so FEAT-2's run shows the Browser pane beside its
 * scenarios, with the feature's running app in it. The user annotates the page while "Ship" is open, fails "Ship" with
 * a note and sends it now: the feature's Dev Lead is given the failure, the marked screenshot and the annotation's
 * details, and the card numbers the annotation on the scenario. The real app, its real local server, the real MCP
 * process, real git and a real dev server; only the platform, the agents (agent.ts, which logs what each is given) and
 * GitHub (fake-gh.cjs, a bare remote on disk) are faked.
 */
test("UAT in the preview: an annotation goes with the scenario's failure to the Dev Lead", async () => {
  const userData = await tempUserData();
  const { repo, remote, feature, onBranch, dispose } = await featureAtUat(["Ship", "Track"]);
  const gh = await fakeGh({ remote });
  const bin = await standInClaude();
  const url = `http://127.0.0.1:${await freePort()}`;
  const promptLog = join(bin.dir, "prompts.log");
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      FEATRA_E2E_PROMPT_LOG: promptLog,
      // The stand-in gh comes first, so the real one and its login are never used.
      [PATH_KEY]: [gh.bin, bin.path].join(delimiter),
    });
    running = app;
    await atReviewSize(app, page);
    await setProof(page, "Preview", url);
    await leadFeature(page, repo.dir, feature);

    // AC1, AC2: the run shows the feature's running app beside the scenarios, its dev server started for it.
    await openRun(page);
    const browser = page.getByRole("complementary", { name: "FEAT-2 browser" });
    await expect(browser).toBeVisible();
    await expect(current(page, "Ship")).toBeVisible();
    await expect.poll(() => browserUrl(app), { timeout: 90_000 }).toBe(`${url}/`);
    await expect.poll(() => inBrowserPage(app, "document.querySelector('h1')?.textContent")).toBe("Draft a feature");
    await uxShot(page, "feat11-uat-preview");

    // AC3: an annotation made while "Ship" is open.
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

    // Fail "Ship" with a note, and send it now: the annotation goes with it.
    await current(page, "Ship").getByRole("button", { name: UAT_COPY.fail }).click();
    const form = current(page, "Ship").getByRole("form", { name: UAT_COPY.fail });
    await form.getByLabel(UAT_COPY.note).fill(NOTE);
    await uxShot(page, "feat11-uat-preview-fail");
    await form.getByRole("button", { name: UAT_COPY.sendNow }).click();
    await expect.poll(() => scenariosOf(onBranch(FEATURE_CARD))[0]?.annotations, { timeout: 30_000 }).toEqual([1]);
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
    await uxShot(page, "feat11-uat-preview-sent");
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await dispose();
    await gh.dispose();
    await bin.dispose();
  }
});
