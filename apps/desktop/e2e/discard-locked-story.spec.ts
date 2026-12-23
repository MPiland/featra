import { existsSync } from "node:fs";
import { basename } from "node:path";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat, pane } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { openView } from "./nav.ts";

/**
 * BUG-90: discarding a story whose folder can't be removed. The real app, its real local server and real git; only the
 * platform and the agent (agent.ts) are faked. The user has locked the story's worktree (`git worktree lock`), which
 * git refuses to remove on every platform. The card goes, its pane stays open to say what is still there, and the
 * folder, its uncommitted file and the branch are untouched.
 */
test("Discard a story whose worktree is locked: its pane stays open and says what is still there", async () => {
  const userData = await tempUserData();
  const repo = await project();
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
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain("feature/2-shaping");

    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    const row = page.getByRole("row", { name: /Draft a feature/ });
    await row.getByRole("button", { name: /^Start STORY-\d+$/ }).click();
    const { branch, id, folder } = await awaitStoryWorktree(repo.dir, "draft-a-feature");
    git(repo.dir, "worktree", "lock", folder);

    await row.getByRole("button", { name: "Draft a feature" }).click();
    const card = pane(page, id);
    await card.getByRole("button", { name: `More actions for ${id}` }).click();
    await card.getByRole("menuitem", { name: "Abandon…" }).click();
    const ask = page.getByRole("alertdialog", { name: "Abandon" });
    await ask.getByRole("button", { name: "Discard card" }).click();

    const note = card.getByRole("status");
    await expect(note).toContainText(`${basename(folder)} is still there.`, { timeout: 30_000 });
    await expect(note).toContainText(`${branch} is still there.`);
    await expect(ask).toHaveCount(0);
    await expect(card).toBeFocused();
    await uxShot(page, "bug-90-discarded-folder-still-there", note);
    expect(existsSync(folder)).toBe(true);
    expect(git(repo.dir, "branch", "--list", branch)).not.toBe("");

    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
