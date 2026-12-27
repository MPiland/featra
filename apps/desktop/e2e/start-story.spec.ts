import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { boxOf, LONG_FOLDER, nameCell, refusalFits } from "./refusals.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { openView } from "./nav.ts";

/**
 * STORY-9: the user starts a story of a started feature from its row in Work. The real app, its real local server, the
 * real MCP process and real git; only the platform and the agent are faked (agent.ts), as in start-feature.spec.ts.
 * A Start that git refuses says why in the row, all of it readable (BUG-96), in plain words, not git's own: what is in
 * the way and what to do (BUG-103). Then it works once the cause is gone.
 * The session appears nested in the sidebar, in its own worktree, and the row shows its agent and model.
 */
test("Start on a story row makes its worktree, nests the session in the sidebar, and the row shows its agent and model", async () => {
  const userData = await tempUserData();
  const repo = await project(undefined, { folder: LONG_FOLDER });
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

    // The story's row offers Start, with no confirmation.
    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    const row = page.getByRole("row", { name: /Draft a feature/ });
    const start = row.getByRole("button", { name: /^Start STORY-\d+$/ });
    await expect(start).toBeVisible();

    // BUG-96: a folder where the worktree goes is in the way. The reason names it, and wraps inside the row.
    const story = (await start.getAttribute("aria-label"))!.replace("Start ", "");
    const name = `${story}-draft-a-feature`;
    const inTheWay = join(repo.dir, ".claude", "worktrees", name);
    await mkdir(inTheWay, { recursive: true });
    await writeFile(join(inTheWay, "notes.txt"), "not Featra's\n");
    const before = await boxOf(start);
    await start.click();
    const refusal = row.getByRole("alert");
    await expect(refusal).toContainText(`Couldn't start ${story}.`, { timeout: 30_000 });
    await expect(refusal).toContainText(`${name} already exists. Move or rename it, then try again.`);
    await expect(refusal).not.toContainText(/fatal|git worktree failed|Preparing/);
    await refusalFits({ app, page }, nameCell(row), start, before);
    await uxShot(page, "bug-96-start-refused", refusal);
    await rm(inTheWay, { recursive: true });

    await start.click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);

    // The worktree is where Claude keeps them, on the story's own branch, cut from the feature's.
    const { branch, id, folder } = await awaitStoryWorktree(repo.dir, "draft-a-feature");
    await expect(refusal).toHaveCount(0);
    expect(branch).toMatch(/^featra\/story-\d+-draft-a-feature$/);
    expect(existsSync(folder)).toBe(true);
    expect(git(repo.dir, "status", "--porcelain")).toBe("");

    // AC4: the row shows the agent and model with a link to the session, and the session is in the sidebar.
    await expect(row).toContainText("claude");
    await expect(row.getByRole("button", { name: `Open the session of ${id}` })).toBeVisible();
    await expect(row.getByRole("button", { name: /^Start STORY-/ })).toHaveCount(0);
    const chats = page.getByRole("region", { name: "Chats" });
    await expect(chats.getByRole("list", { name: /^Story sessions of / })).toContainText("Draft a feature");

    // The card in the worktree is the owner's copy, In Progress and uncommitted.
    const file = git(folder, "ls-files", "--modified", "--others", "--exclude-standard");
    expect(file).toContain(id);

    // The link opens the session, whose first message is the card.
    await row.getByRole("button", { name: `Open the session of ${id}` }).click();
    const log = page.getByRole("log", { name: "Chat" });
    await expect(log).toContainText(`You are working on ${id}`);

    // STORY-77 AC5: that brief is collapsed to the story's title, and the full text is one click away.
    const brief = log.locator("details.chat-brief");
    const summary = brief.locator("summary");
    await expect(summary).toHaveText(`Brief: ${id} Draft a feature`);
    await expect(brief).not.toHaveAttribute("open");
    await expect(brief.locator(".chat-brief-text")).toBeHidden();
    await uxShot(page, "feat21-chat-brief-collapsed", brief);
    await summary.click();
    await expect(brief).toHaveAttribute("open");
    await expect(brief.locator(".chat-brief-text")).toBeVisible();
    await expect(brief.locator(".chat-brief-text")).toContainText(
      `You are working on ${id}, "Draft a feature". Its card:`,
    );
    await uxShot(page, "feat21-chat-brief-open", brief);
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
