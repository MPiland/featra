import { delimiter } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "./fixtures.ts";
import { scenariosOf, setStatus, uatStatusOf } from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { fakeGh } from "../../../packages/server/test/fake-gh.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { commitOnBranch, current, FEATURE_CARD, featureAtUat, leadFeature, openRun, run } from "./uat-journey.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const STORY_CARD = ".featra/cards/STORY-2-ship-it.md";
const NOTE = "The order still shows pending.";
const IDEA = "Show the delivery date too.";

/** Where the run's failures went. */
const failures = (page: Page) => run(page).getByRole("region", { name: UAT_COPY.status.sent });

/**
 * STORY-95: the user fails a scenario with a note on what went wrong and passes the others; the run's end sends the
 * failure to the feature's Dev Lead, who reopens the story it came from with the note, and the run says where it went.
 * Feedback left during the run goes to the Dev Lead too, who adds it to the roadmap. Once the story is done again, a
 * Tester marks the passed scenarios the fix affects, and the follow-up run holds only those and the failed one; the
 * passed scenario the fix didn't touch keeps its result. The real app, its real local server, the real MCP process and
 * real git; only the platform, the agents (agent.ts: their routing calls are scripted, Featra's handling of them is
 * real) and GitHub (fake-gh.cjs, a bare remote on disk) are faked.
 */
test("A UAT failure goes back: its story reopened, then a follow-up run of the failed and affected scenarios", async () => {
  const userData = await tempUserData();
  // FEAT-2 in progress with its story Done, at UAT with three scenarios the Tester wrote.
  const { repo, remote, feature, onBranch, dispose } = await featureAtUat(["Ship", "Ship again", "Track"]);

  const gh = await fakeGh({ remote });
  const bin = await standInClaude();
  const env = {
    FEATRA_PROJECT_DIR: repo.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    // The stand-in gh comes first, so the real one and its login are never used.
    [PATH_KEY]: [gh.bin, bin.path].join(delimiter),
  };
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, env);
    running = app;
    await atReviewSize(app, page);

    // The feature's Dev Lead: a Dev Lead chat that leads FEAT-2, as the chat that drafted it does.
    await leadFeature(page, repo.dir, feature);

    // AC1: Fail asks what went wrong, offering to send now and stop; the failed scenario keeps its note.
    await openRun(page);
    await current(page, "Ship").getByRole("button", { name: UAT_COPY.fail }).click();
    const form = current(page, "Ship").getByRole("form", { name: UAT_COPY.fail });
    await expect(form.getByRole("button", { name: UAT_COPY.sendNow })).toBeVisible();
    await form.getByLabel(UAT_COPY.note).fill(NOTE);
    await uxShot(page, "feat11-uat-fail-note");
    await form.getByRole("button", { name: UAT_COPY.fail }).click();
    await expect(current(page, "Ship again")).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => scenariosOf(onBranch(FEATURE_CARD))[0]?.note, { timeout: 30_000 }).toBe(NOTE);

    // AC5: feedback that isn't a failure goes to the Dev Lead, who adds it to the roadmap and says so.
    const feedback = run(page).getByRole("form", { name: UAT_COPY.feedback });
    await feedback.getByRole("textbox").fill(IDEA);
    await feedback.getByRole("button", { name: UAT_COPY.sendFeedback }).click();
    await expect(run(page)).toContainText(UAT_COPY.feedbackTo("roadmap"), { timeout: 30_000 });
    await uxShot(page, "feat11-uat-feedback", run(page).getByRole("region", { name: UAT_COPY.feedback }));
    // The Dev Lead's turn is over before the run's end sends it the failures: a working chat refuses a message.
    const chats = page.locator("section.chats");
    await expect(chats).toBeAttached();
    await expect(chats.locator("[data-working]")).toHaveCount(0, { timeout: 30_000 });

    // AC2: the run's end sends its failure to the Dev Lead at once; the feedback didn't hold the run back.
    await current(page, "Ship again").getByRole("button", { name: UAT_COPY.pass }).click();
    await expect(current(page, "Track")).toBeVisible({ timeout: 30_000 });
    await current(page, "Track").getByRole("button", { name: UAT_COPY.pass }).click();
    await expect.poll(() => uatStatusOf(onBranch(FEATURE_CARD)), { timeout: 30_000 }).toBe("sent");
    await expect(failures(page)).toContainText(UAT_COPY.sent, { timeout: 30_000 });

    // AC3: the Dev Lead reopens the story the failure came from, with the note; the run says where it went.
    await expect(failures(page)).toContainText(UAT_COPY.sentTo("STORY-2"), { timeout: 30_000 });
    await expect(failures(page)).toContainText(NOTE);
    await expect.poll(() => onBranch(STORY_CARD).status, { timeout: 30_000 }).not.toBe("Done");
    const reopened = onBranch(STORY_CARD);
    expect(reopened.history.some((e) => e.field === "reopened" && String(e.to).includes(NOTE))).toBe(true);
    expect(reopened.tasks.some((t) => !t.done && t.text.includes(NOTE))).toBe(true);
    await uxShot(page, "feat11-uat-failure-sent", failures(page));

    // AC4: the story is fixed and done again; a Tester marks "Ship again" affected, and the follow-up run holds only it
    // and the failed scenario, while "Track" keeps its Pass.
    const fixed = setStatus(
      { ...reopened, tasks: reopened.tasks.map((t) => ({ text: t.text, done: true })) },
      "Done",
      "user",
      "2026-12-02T09:00:00Z",
    );
    await commitOnBranch(repo.dir, STORY_CARD, fixed, "STORY-2: the UAT failure fixed");
    await expect
      .poll(() => scenariosOf(onBranch(FEATURE_CARD)).map((s) => [s.title, s.result ?? null, s.run ?? 1]), {
        timeout: 60_000,
      })
      .toEqual([
        ["Ship", null, 2],
        ["Ship again", null, 2],
        ["Track", "passed", 1],
      ]);
    // The run left open becomes the follow-up run once the Tester has marked it; a started chat takes no attention.
    await expect(run(page)).toContainText(`${UAT_COPY.run(2)} · ${UAT_COPY.progress(0, 2)}`, { timeout: 30_000 });
    const list = run(page).getByRole("navigation", { name: UAT_COPY.scenarios });
    await expect(list.locator(".uat-scenario-name")).toHaveText(["Ship", "Ship again"]);
    await expect(current(page, "Ship")).toBeVisible();
    await uxShot(page, "feat11-uat-follow-up");
    await app.close();
  } finally {
    // Close the app first: a failing step must fail on its own, not hang the cleanup on files the app still holds.
    await running?.close().catch(() => {});
    await userData.dispose();
    await dispose();
    await gh.dispose();
    await bin.dispose();
  }
});
