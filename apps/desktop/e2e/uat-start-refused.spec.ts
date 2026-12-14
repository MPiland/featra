import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "./fixtures.ts";
import { uatStatusOf } from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { FAKE_SDK, PATH_KEY, standInClaude, tempDir } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { git } from "./draft-project.ts";
import { lastStoryAtAcceptance } from "./uat-journey.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const nav = (page: Page) => page.getByRole("navigation", { name: "Featra" });

/**
 * BUG-66: with UAT on, a Tester's start that git refuses to record, here by the checkout's commit hook, shows in the
 * Inbox with git's reason, and Try again starts the Tester once git takes it. The real app, its real local server, the
 * real MCP process and real git with a real hook; only the platform and the agent are faked (agent.ts).
 */
test("A Tester's start that git refuses shows in the Inbox, and Try again starts it", async () => {
  const userData = await tempUserData();
  const { repo, onBranch, dispose } = await lastStoryAtAcceptance();
  // The project's commit hook refuses the Tester's start, as a pre-commit gate or a held index.lock would.
  const hooks = await tempDir("featra-hooks-");
  const hook = '#!/bin/sh\nif grep -q "being written" "$1"; then echo "Not now" >&2; exit 1; fi\nexit 0\n';
  await writeFile(join(hooks.dir, "commit-msg"), hook, { mode: 0o755 });
  git(repo.dir, "config", "core.hooksPath", hooks.dir.replace(/\\/g, "/"));

  const bin = await standInClaude();
  const env = { FEATRA_PROJECT_DIR: repo.dir, FEATRA_E2E_AGENT_SDK: FAKE_SDK, [PATH_KEY]: bin.path };
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, env);
    running = app;
    await atReviewSize(app, page);

    // The user accepts the feature's last story; the Tester's start can't be committed.
    await nav(page).getByRole("button", { name: "Work" }).click();
    await page.getByRole("button", { name: "Ship", exact: true }).click();
    await page
      .getByRole("row", { name: /Ship it/ })
      .getByRole("button", { name: "Accept STORY-2" })
      .click();

    // The Inbox says so, with git's reason.
    await nav(page)
      .getByRole("button", { name: /^Inbox/ })
      .click();
    const item = page.locator('li.inbox-item[data-stalled="FEAT-2"]');
    await expect(item).toContainText(UAT_COPY.inboxStalled("FEAT-2"), { timeout: 30_000 });
    await expect(item).toContainText("Not now");
    expect(uatStatusOf(await onBranch())).toBeNull();
    await uxShot(page, "feat11-inbox-tester-stalled", item);

    // Once git takes it, Try again starts the Tester, which saves the scenarios; the item goes.
    git(repo.dir, "config", "--unset", "core.hooksPath");
    await item.getByRole("button", { name: UAT_COPY.tryAgainLabel("FEAT-2") }).click();
    await expect.poll(async () => uatStatusOf(await onBranch()), { timeout: 60_000 }).toBe("ready");
    await expect(item).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator("li.inbox-item[data-ready]")).toContainText(UAT_COPY.inboxReady("FEAT-2"), {
      timeout: 30_000,
    });
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await dispose();
    await hooks.dispose();
    await bin.dispose();
  }
});
