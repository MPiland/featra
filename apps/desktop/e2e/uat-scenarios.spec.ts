import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "./fixtures.ts";
import {
  FEATURE_END_MESSAGES,
  newCard,
  parseCard,
  recordEvidence,
  serializeCard,
  setStatus,
  uatStatusOf,
} from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { git, project } from "./draft-project.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const BRANCH = "feature/2-ship";
const CARD = ".featra/cards/FEAT-2-ship.md";
const AT = "2026-12-01T09:00:00Z";

const nav = (page: Page) => page.getByRole("navigation", { name: "Featra" });
const uatPage = (page: Page) => page.getByRole("region", { name: UAT_COPY.view });
/** The feature's card where its branch is checked out: its owner copy, which the user's Accept and the Tester edit. */
const onBranch = async (side: string) => parseCard(await readFile(join(side, CARD), "utf8"));

/**
 * STORY-93: with UAT on, accepting a feature's last story starts a Tester session, which writes the feature's scenarios
 * and saves them on its card; the UAT view lists the feature ready to test, with its run, and the Inbox says so. The
 * real app, its real local server, the real MCP process and real git; only the platform and the agent are faked
 * (agent.ts): the fake Tester saves one scenario per story its prompt gives (fake-agent-turns.mjs).
 */
test("Accept a feature's last story with UAT on: a Tester writes its scenarios, and they show in the UAT view", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nuat: true\n");
  // FEAT-2 in progress on its branch; its one story waits in Acceptance, verified.
  const feature = setStatus(
    newCard(
      { id: "FEAT-2", type: "feature", title: "Ship", status: "approved", description: "People ship." },
      "user",
      AT,
    ),
    "active",
    "user",
    AT,
  );
  const story = recordEvidence(
    newCard({ id: "STORY-2", type: "story", title: "Ship it", status: "Acceptance", parent: "FEAT-2" }, "user", AT),
    "verified",
    "system",
    AT,
  );
  const cards = join(repo.dir, ".featra", "cards");
  await writeFile(join(cards, "FEAT-2-ship.md"), serializeCard(feature), "utf8");
  await writeFile(join(cards, "STORY-2-ship-it.md"), serializeCard(story), "utf8");
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 in progress");
  git(repo.dir, "checkout", "-q", "-b", BRANCH);
  await writeFile(join(repo.dir, "feature.txt"), "the feature's work\n");
  git(repo.dir, "add", "feature.txt");
  git(repo.dir, "commit", "-q", "-m", "The feature's work");
  git(repo.dir, "checkout", "-q", "main");
  // The feature's branch is checked out beside main, so its cards can be edited there: the story's Accept among them.
  const side = join(repo.dir, "..", `${repo.dir.split(/[\\/]/).at(-1)}-feature`);
  git(repo.dir, "worktree", "add", "-q", side, BRANCH);

  const bin = await standInClaude();
  const env = { FEATRA_PROJECT_DIR: repo.dir, FEATRA_E2E_AGENT_SDK: FAKE_SDK, [PATH_KEY]: bin.path };
  let running: ElectronApplication | undefined;
  try {
    const first = await launch(userData.dir, env);
    running = first.app;
    const { page } = first;
    await atReviewSize(first.app, page);

    // The user accepts the feature's last story from its Work row.
    await nav(page).getByRole("button", { name: "Work" }).click();
    await page.getByRole("button", { name: "Ship", exact: true }).click();
    await page
      .getByRole("row", { name: /Ship it/ })
      .getByRole("button", { name: "Accept STORY-2" })
      .click();

    // AC2: a Tester starts on the feature and saves its scenarios on the feature's card, on its branch.
    await expect.poll(async () => uatStatusOf(await onBranch(side)), { timeout: 60_000 }).toBe("ready");
    const saved = await onBranch(side);
    expect(saved.extraSections.find((s) => s.heading === "Scenarios")?.content).toContain("Story: STORY-2");

    // AC3: the UAT view lists the feature, ready to test, and its run lists the scenario with the story it comes from.
    await nav(page).getByRole("button", { name: UAT_COPY.view }).click();
    const item = uatPage(page).locator('.uat-item[data-feature="FEAT-2"]');
    await expect(item).toContainText(`${UAT_COPY.status.ready} · ${UAT_COPY.count(1)}`, { timeout: 30_000 });
    await uxShot(page, "feat11-uat-list", item);
    await item.getByRole("button", { name: UAT_COPY.openRun }).click();
    const run = page.getByRole("region", { name: "FEAT-2: Ship" });
    await expect(run.getByRole("heading", { level: 3, name: "Check Ship it" })).toBeVisible();
    await expect(run).toContainText(UAT_COPY.from("STORY-2"));
    await uxShot(page, "feat11-uat-run");

    // The run links to the feature's card, whose UAT line says where it stands and links back.
    await run.getByRole("button", { name: UAT_COPY.openCard }).click();
    const pane = page.getByRole("complementary", { name: "FEAT-2 card" });
    const line = pane.locator(".card-uat");
    await expect(line).toContainText(UAT_COPY.status.ready);
    await uxShot(page, "feat11-card-uat", line);

    // AC5: the feature waits at UAT instead of going to the merge to main.
    await nav(page).getByRole("button", { name: "Work" }).click();
    // From the feature's row: the card pane, still open, has its own Review.
    await page.getByRole("table", { name: "No epic" }).getByRole("button", { name: "Review FEAT-2" }).click();
    const review = page.getByRole("region", { name: "Review FEAT-2" });
    await expect(review.getByRole("group", { name: "Approve" })).toContainText(FEATURE_END_MESSAGES.uat, {
      timeout: 30_000,
    });
    await expect(review.getByRole("button", { name: "Approve FEAT-2" })).toBeDisabled();

    // AC4: the Inbox says the feature is ready to test, and opens its run.
    await nav(page)
      .getByRole("button", { name: /^Inbox/ })
      .click();
    const ready = page.locator("li.inbox-item[data-ready]");
    await expect(ready).toContainText(UAT_COPY.inboxReady("FEAT-2"), { timeout: 30_000 });
    await ready.getByRole("button", { name: UAT_COPY.openRun }).click();
    await expect(run).toBeVisible();

    // AC1: the switch in Project settings is on.
    await nav(page).getByRole("button", { name: "Settings" }).click();
    const pages = page.getByRole("navigation", { name: "Settings pages" });
    await pages.getByRole("list", { name: "Project" }).getByRole("button", { name: "Workflow" }).click();
    const setting = page.getByRole("region", { name: UAT_COPY.view });
    await expect(setting.getByRole("switch", { name: UAT_COPY.setting })).toHaveAttribute("aria-checked", "true");
    await uxShot(page, "feat11-settings-uat", setting);
    await first.app.close();

    // AC2: the scenarios survive a restart, and the card's history still has its one `writing`. That a restart while
    // the scenarios are still being written starts no second Tester is uat-service.test.ts's to prove.
    const second = await launch(userData.dir, env);
    running = second.app;
    await nav(second.page).getByRole("button", { name: UAT_COPY.view }).click();
    const again = uatPage(second.page).locator('.uat-item[data-feature="FEAT-2"]');
    await expect(again).toContainText(UAT_COPY.count(1), { timeout: 30_000 });
    expect((await onBranch(side)).history.filter((e) => e.field === "uat" && e.to === "writing")).toHaveLength(1);
    await second.app.close();
  } finally {
    await running?.close().catch(() => {});
    git(repo.dir, "worktree", "remove", "--force", side);
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
