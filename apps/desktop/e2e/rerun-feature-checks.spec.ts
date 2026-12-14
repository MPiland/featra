import { rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FEATURE_END_MESSAGES, newCard, serializeCard, setStatus } from "@featra/work-format";
import { FAKE_SDK, PATH_KEY, standInClaude, tempDir } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { git, project } from "./draft-project.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const FEATURE = "feature/2-ship";
const AT = "2026-11-12T09:00:00Z";

/**
 * BUG-63: a feature's checks run again on its review screen. Approve is off, saying the checks are running, from the
 * click until the run ends; then it is on again. The real app, its real local server, real git and a real child
 * process; only the platform and the agent (agent.ts) are faked. The check command is a small Node script of the
 * project that waits while a file outside it exists, so the test holds the run as long as it needs.
 */
test("Approve is off while a feature's checks run again, then on once they pass", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nchecksWhere: local\n");
  const outside = await tempDir("featra-hold-");
  const hold = join(outside.dir, "checks.hold");
  const check = `const fs = require("fs");
while (fs.existsSync(${JSON.stringify(hold)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
`;

  // FEAT-2 in progress with its story Done, on main and on its branch, which has work of its own.
  const feature = setStatus(
    newCard({ id: "FEAT-2", type: "feature", title: "Ship", status: "approved" }, "user", AT),
    "active",
    "user",
    AT,
  );
  const story = newCard(
    { id: "STORY-2", type: "story", title: "Ship it", status: "Done", parent: "FEAT-2" },
    "user",
    AT,
  );
  const cards = join(repo.dir, ".featra", "cards");
  await writeFile(join(cards, "FEAT-2-ship.md"), serializeCard(feature), "utf8");
  await writeFile(join(cards, "STORY-2-ship-it.md"), serializeCard(story), "utf8");
  await writeFile(join(repo.dir, "check.cjs"), check, "utf8");
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 in progress");
  git(repo.dir, "checkout", "-q", "-b", FEATURE);
  await writeFile(join(repo.dir, "feature.txt"), "the feature's work\n");
  git(repo.dir, "add", "feature.txt");
  git(repo.dir, "commit", "-q", "-m", "The feature's work");
  git(repo.dir, "checkout", "-q", "main");

  const bin = await standInClaude();
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      [PATH_KEY]: bin.path,
    });
    running = app;
    await atReviewSize(app, page);

    // The user confirms the project's check command.
    const nav = page.getByRole("navigation", { name: "Featra" });
    await nav.getByRole("button", { name: "Settings" }).click();
    await page
      .getByRole("navigation", { name: "Settings pages" })
      .getByRole("list", { name: "Project" })
      .getByRole("button", { name: "Workflow" })
      .click();
    const settings = page.getByRole("region", { name: "Checks" });
    await settings.getByRole("textbox", { name: "Check command" }).fill("node check.cjs");
    await settings.getByRole("textbox", { name: "Check command" }).press("Enter");
    await expect(settings.getByText("Saved")).toBeVisible();

    // The window regaining focus reads the feature again: its checks run at its branch's commit and pass.
    await nav.getByRole("button", { name: "Work" }).click();
    await page.getByRole("button", { name: "Review FEAT-2" }).click();
    const screen = page.getByRole("region", { name: "Review FEAT-2" });
    await expect(screen.getByRole("heading", { name: "FEAT-2 Ship" })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const checks = screen.getByRole("region", { name: "Checks" });
    await expect(checks.getByRole("status")).toContainText("Checks passed", { timeout: 30_000 });
    const approve = screen.getByRole("button", { name: "Approve FEAT-2" });
    await expect(approve).toBeEnabled({ timeout: 30_000 });

    // Re-run, held: Approve is off, saying the checks are running, for as long as they run.
    writeFileSync(hold, "");
    await checks.getByRole("button", { name: "Re-run" }).click();
    await expect(checks.getByRole("status")).toContainText("Checks running…");
    await expect(approve).toBeDisabled();
    await expect(screen.getByRole("group", { name: "Approve" })).toContainText(FEATURE_END_MESSAGES.running);
    await uxShot(page, "bug63-approve-checks-running", approve);

    // The run ends and passes: Approve is on again.
    rmSync(hold, { force: true });
    await expect(checks.getByRole("status")).toContainText("Checks passed", { timeout: 30_000 });
    await expect(approve).toBeEnabled({ timeout: 30_000 });
    await app.close();
  } finally {
    // Close the app first: a failing step must fail on its own, not hang the cleanup on files the app still holds.
    rmSync(hold, { force: true });
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await outside.dispose();
    await bin.dispose();
  }
});
