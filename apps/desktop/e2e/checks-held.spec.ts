import { mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "./fixtures.ts";
import { bareRemote } from "../../../packages/server/test/bare-remote.ts";
import { fakeGh } from "../../../packages/server/test/fake-gh.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat, pane } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { openView } from "./nav.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { tempDir } from "./temp-dirs.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/** Opens Project settings at its Checks section. */
async function checksSettings(page: Page) {
  await openView(page, "Settings");
  await page
    .getByRole("navigation", { name: "Settings pages" })
    .getByRole("list", { name: "Project" })
    .getByRole("button", { name: "Workflow" })
    .click();
  return page.getByRole("region", { name: "Checks" });
}

/**
 * BUG-97: a project with GitHub workflows that hasn't chosen where its checks run, while GitHub doesn't say whether the
 * repo is public. The real app, its real local server, real git and a real child process; only the platform, the agent
 * (agent.ts) and GitHub (fake-gh.cjs) are faked. A story in review waits, its card says for what, and its checks run by
 * themselves once the user chooses this computer.
 */
test("Checks wait while Featra can't tell where they run, and start when the user chooses this computer", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\n");
  await mkdir(join(repo.dir, ".github", "workflows"), { recursive: true });
  await writeFile(join(repo.dir, ".github", "workflows", "ci.yml"), "on: push\n");
  git(repo.dir, "add", ".github");
  git(repo.dir, "commit", "-q", "-m", "Add CI");
  const github = await tempDir("featra-github-");
  git(repo.dir, "remote", "add", "origin", bareRemote(join(github.dir, "github.com", "acme", "app.git")));
  const gh = await fakeGh({ signedIn: false });
  const bin = await standInClaude();
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      // The stand-in gh comes first, so the real one and its login are never used.
      [PATH_KEY]: [gh.bin, bin.path].join(delimiter),
    });
    running = app;
    await atReviewSize(app, page);
    const draft = await draftInNewChat(page, "FEAT-2");
    await draft.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => git(repo.dir, "status", "--porcelain"), { timeout: 30_000 }).toBe("");
    await draft.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain("feature/2-shaping");
    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    const row = page.getByRole("row", { name: /Draft a feature/ });
    await row.getByRole("button", { name: /^Start STORY-\d+$/ }).click();
    const { id } = await awaitStoryWorktree(repo.dir, "draft-a-feature");

    const settings = await checksSettings(page);
    const here = settings.getByRole("radio", { name: "This computer" });
    await expect(here).not.toBeChecked();
    const command = settings.getByRole("textbox", { name: "Check command" });
    await command.fill('node -e "process.exit(0)"');
    await command.press("Enter");
    await expect(settings.getByText("Saved")).toBeVisible();

    // In review: nothing runs, and the card says what it waits for.
    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    await row.getByRole("button", { name: "Draft a feature" }).click();
    const card = pane(page, id);
    await card.getByRole("button", { name: "Status: In Progress" }).click();
    await page.getByRole("listbox", { name: "Status" }).getByRole("option", { name: "In Review" }).click();
    const section = card.getByRole("region", { name: "Checks" });
    await expect(section.getByRole("status")).toContainText("Couldn't tell if the checks run on CI. Trying again.", {
      timeout: 30_000,
    });
    await expect(card.getByRole("list", { name: "Evidence" })).not.toContainText("Verified: yes");
    await uxShot(page, "bug-97-checks-wait", section);

    // The user chooses this computer: the checks run with no more clicks.
    await checksSettings(page);
    await here.click();
    await expect(here).toBeChecked();
    await openView(page, "Work");
    if ((await card.count()) === 0) {
      if ((await row.count()) === 0) await page.getByRole("button", { name: "Shaping", exact: true }).click();
      await row.getByRole("button", { name: "Draft a feature" }).click();
    }
    await expect(section.getByRole("status")).toContainText("Checks passed", { timeout: 30_000 });
    await expect(card.getByRole("list", { name: "Evidence" })).toContainText("Verified: yes");
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await github.dispose();
    await gh.dispose();
    await bin.dispose();
  }
});
