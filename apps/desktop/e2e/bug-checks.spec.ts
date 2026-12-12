import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCard, serializeCard, setStatus } from "@featra/work-format";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat, pane } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { choose, dropdown } from "./dropdown.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-100: a bug earns its evidence like a story and reaches Done on its own. The real app, its real local server,
 * real git and a real child process; only the platform and the agent are faked (agent.ts). A bug filed under the
 * feature in progress is committed on its branch, which nobody has checked out. Its fix moves it to Acceptance: the
 * project's checks run at the bug's own commit and fail, with their output on its card. Once the fix is in they pass and
 * it is Verified; the user's Accept then moves it to Done.
 */
const CHECK =
  "node -e \"if(require('fs').existsSync('fixed.txt'))process.exit(0);console.log('missing fixed.txt');process.exit(1)\"";
const BRANCH = "feature/2-shaping";
const CARD = ".featra/cards/BUG-1-loses-focus.md";

/** Commits on the feature's branch, as a session's work would, without checking it out here. */
function commitOnBranch(dir: string, message: string, files: Record<string, string>) {
  const tree = mkdtempSync(join(tmpdir(), "featra-bug-fix-"));
  try {
    git(dir, "worktree", "add", "-q", "--detach", tree, BRANCH);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(tree, name), text);
    git(tree, "add", "-A");
    git(tree, "commit", "-q", "-m", message);
    git(dir, "update-ref", `refs/heads/${BRANCH}`, git(tree, "rev-parse", "HEAD"));
  } finally {
    git(dir, "worktree", "remove", "--force", tree);
    rmSync(tree, { recursive: true, force: true });
  }
}
const bugOnBranch = (dir: string) => parseCard(git(dir, "show", `${BRANCH}:${CARD}`));

test("A bug's fix is checked on its branch: it fails, then passes once fixed, and Accept moves it to Done", async () => {
  const userData = await tempUserData();
  const repo = await project("version: 1\nchecksWhere: local\n");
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
    const draft = await draftInNewChat(page, "FEAT-2");
    await draft.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => git(repo.dir, "status", "--porcelain"), { timeout: 30_000 }).toBe("");
    await draft.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain(BRANCH);

    // The user confirms the project's check command.
    const nav = page.getByRole("navigation", { name: "Featra" });
    await nav.getByRole("button", { name: "Settings" }).click();
    await page
      .getByRole("navigation", { name: "Settings pages" })
      .getByRole("list", { name: "Project" })
      .getByRole("button", { name: "Workflow" })
      .click();
    const checks = page.getByRole("region", { name: "Checks" });
    await checks.getByRole("textbox", { name: "Check command" }).fill(CHECK);
    await checks.getByRole("textbox", { name: "Check command" }).press("Enter");
    await expect(checks.getByText("Saved")).toBeVisible();

    // A bug filed under the feature is committed on its branch.
    await nav.getByRole("button", { name: "Work" }).click();
    const work = page.getByRole("region", { name: "Work list" });
    const form = work.getByRole("form", { name: "New bug" });
    await work.getByRole("button", { name: "New bug" }).click();
    await form.getByRole("textbox", { name: "Title" }).fill("Loses focus");
    await choose(dropdown(form, "Suspected cause"), { label: "FEAT-2 Shaping" });
    await expect(dropdown(form, "Place it")).toHaveAttribute("data-value", "feature:FEAT-2");
    await form.getByRole("button", { name: "Create" }).click();
    await expect(work.getByRole("status")).toHaveText("Filed BUG-1.");

    // A first try at the fix moves it to Acceptance; the checks run at that commit and fail, with their output.
    const acceptance = setStatus(bugOnBranch(repo.dir), "Acceptance", "dev-lead", new Date().toISOString());
    commitOnBranch(repo.dir, "Try a fix", { "try.txt": "tried\n", [CARD]: serializeCard(acceptance) });
    await work.getByRole("button", { name: "Shaping", exact: true }).click();
    await work
      .getByRole("row", { name: /Loses focus/ })
      .getByRole("button", { name: "Loses focus" })
      .click();
    const card = pane(page, "BUG-1");
    const section = card.getByRole("region", { name: "Checks" });
    await expect(section.getByRole("status")).toContainText("Checks failed", { timeout: 30_000 });
    await expect(section.getByLabel("Failing output")).toContainText("missing fixed.txt");
    const gaps = card.getByRole("group", { name: "Missing evidence" });
    await expect(gaps.getByRole("button", { name: "Run checks" })).toBeVisible();
    await uxShot(page, "feat12-bug-checks-failed", card);

    // The fix lands on the branch: the checks run again at it and pass, and the bug is Verified.
    commitOnBranch(repo.dir, "Fix focus", { "fixed.txt": "fixed\n" });
    await expect(section.getByRole("status")).toContainText("Checks passed", { timeout: 30_000 });
    await expect(card.getByRole("list", { name: "Evidence" })).toContainText("Verified: yes");
    await expect
      .poll(() => git(repo.dir, "log", "-1", "--format=%s", BRANCH), { timeout: 30_000 })
      .toBe("BUG-1: checks recorded");
    await uxShot(page, "feat12-bug-checks-passed", card);

    // The user accepts it, and it is Done on its own; its branch was never checked out here.
    await card.getByRole("button", { name: "Accept BUG-1", exact: true }).click();
    await expect.poll(() => bugOnBranch(repo.dir).status, { timeout: 30_000 }).toBe("Done");
    await expect(card.getByRole("button", { name: "Accept BUG-1", exact: true })).toHaveCount(0);
    await uxShot(page, "feat12-bug-done", card);
    expect(git(repo.dir, "branch", "--show-current")).toBe("main");
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
