import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { openView } from "./nav.ts";

/**
 * BUG-103: a Start that git refuses says in plain words what is in the way and what to do, and does what it says: once
 * the folder is gone, Start works. The real app, its real local server and real git; only the platform and the agent
 * are faked (agent.ts).
 */
test("A story that can't start says which folder is in the way and what to do, not git's own text", async () => {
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
    const start = row.getByRole("button", { name: /^Start STORY-\d+$/ });
    await expect(start).toBeVisible();

    const story = ((await start.getAttribute("aria-label")) ?? "").replace("Start ", "");
    const name = `${story}-draft-a-feature`;
    const inTheWay = join(repo.dir, ".claude", "worktrees", name);
    await mkdir(inTheWay, { recursive: true });
    await writeFile(join(inTheWay, "notes.txt"), "not Featra's\n");
    await start.click();
    const refusal = row.getByRole("alert");
    await expect(refusal).toContainText(`Couldn't start ${story}.`, { timeout: 30_000 });
    await expect(refusal).toContainText(
      `${name} already exists. Move it away, or delete it if you don't need it, then try again.`,
    );
    await expect(refusal).not.toContainText(/fatal|git worktree failed|Preparing/);
    await uxShot(page, "bug-103-start-refused", refusal);

    await rm(inTheWay, { recursive: true });
    await start.click();
    await awaitStoryWorktree(repo.dir, "draft-a-feature");
    await expect(refusal).toHaveCount(0);
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
