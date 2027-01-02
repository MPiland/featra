import { appendFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FOLLOWING } from "@featra/work-format/folder-changes";
import { expect, test, type ElectronApplication, type Locator, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { contrast, resolve, sampleRenderedText } from "./contrast.ts";
import { draftInNewChat } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { pressShortcut } from "./keys.ts";
import { openView } from "./nav.ts";
import { awaitStoryWorktree } from "./story-worktree.ts";
import { tempDir } from "./temp-dirs.ts";
import { atReviewSize, inDark, uxShot } from "./ux-shot.ts";

/**
 * STORY-26: an agent changes a file and the user reads the change, beside its chat. The real app, its real local server
 * and real git; only the platform and the agent are faked (fake-agent-changes.mjs writes the files). What git makes of
 * each kind of change is proved in packages/server/test/changes-read.test.ts.
 */
/**
 * For what the pane shows by itself after the folder changed. After a quiet while it waits `FOLLOWING`'s longest time
 * before it reads again, which is all of Playwright's own 5 s; the rest is for that read, on a busy CI machine.
 */
const FOLLOWED = { timeout: FOLLOWING.ms * FOLLOWING.most + 10_000 };
const changesPane = (page: Page) => page.getByRole("complementary", { name: "Changes" });
const changesButton = (page: Page) => page.locator(".chat-head").getByRole("button", { name: "Changes", exact: true });
const fileRow = (page: Page, name: string) =>
  changesPane(page).getByRole("list", { name: "Changed files" }).getByRole("button", { name });

/** Stop, as a chat has it in its message box and a story's session in its header: shown while the agent works. */
const stop = (page: Page) => page.getByRole("button", { name: /^Stop( STORY-\d+)?$/ });

/**
 * The story's agent writes a file, and its turn ends, while its session is open. The session has no message box (ADR
 * 0026): the Dev Lead sends the agent `order`, as soon as it is in the file `orders` (fake-agent-changes.mjs).
 */
async function agentWrites(page: Page, orders: string, order: string, path: string) {
  const replies = page.getByRole("log", { name: "Chat" }).getByText(`Wrote ${path}.`);
  const before = await replies.count();
  await appendFile(orders, `${order}\n`);
  await expect.poll(() => replies.count()).toBeGreaterThan(before);
  await expect(stop(page)).toHaveCount(0);
}

/** The words of the line at the top of the file's lines, as they are scrolled now. */
const topLine = (lines: Locator) =>
  lines.evaluate((el) => {
    const rows = [...el.querySelectorAll<HTMLElement>(".diff-line")];
    return rows.find((r) => r.offsetTop + r.offsetHeight > el.scrollTop)?.querySelector(".diff-code")?.textContent;
  });

/** The pane's texts that don't meet WCAG AA where they are drawn. */
async function faint(page: Page) {
  const samples = (await sampleRenderedText(page)).filter((s) => /\.(changes|diff)-/.test(s.what));
  expect(samples.length).toBeGreaterThan(10);
  return samples
    .map((s) => ({ what: s.what, ratio: contrast(resolve(s).fg, resolve(s).bg) }))
    .filter((s) => s.ratio < 4.5);
}

test("The Changes pane lists what a story's agent changed, shows its lines and follows it; another chat shows the project's folder", async () => {
  const userData = await tempUserData();
  const repo = await project();
  const bin = await standInClaude();
  const lead = await tempDir("featra-lead-");
  const orders = join(lead.dir, "orders.txt");
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      FEATRA_E2E_LEAD_ORDERS: orders,
      [PATH_KEY]: bin.path,
    });
    running = app;
    await atReviewSize(app, page);
    const draft = await draftInNewChat(page, "FEAT-2");

    // A chat that isn't a story's: the project folder's own uncommitted changes, in the draft's place.
    await changesButton(page).click();
    const pane = changesPane(page);
    await expect(draft).toHaveCount(0);
    await expect(pane).toContainText("Not committed");
    await expect(pane).toContainText("Other chats may use this folder too");
    await expect(fileRow(page, "FEAT-2")).toBeVisible();
    await writeFile(join(repo.dir, "logo.png"), Buffer.from([137, 80, 78, 71, 0, 1]));
    await expect(fileRow(page, "logo.png")).toBeVisible(FOLLOWED);
    await fileRow(page, "logo.png").click();
    await expect(pane).toContainText("This is a binary file, so there are no lines to show.");
    await uxShot(page, "feat14-changes-project");
    await rm(join(repo.dir, "logo.png"));
    await changesButton(page).click();
    await expect(pane).toHaveCount(0);

    // A story of the feature starts, and its session opens.
    await page.getByRole("button", { name: "Review draft" }).click();
    await draft.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => git(repo.dir, "status", "--porcelain"), { timeout: 30_000 }).toBe("");
    await draft.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain("feature/2-shaping");

    // The plan is committed, so the project folder has nothing left to show.
    await changesButton(page).click();
    await expect(pane).toContainText("Nothing to commit in the project folder.");
    await uxShot(page, "feat14-changes-empty");
    await changesButton(page).click();
    await expect(pane).toHaveCount(0);

    await openView(page, "Work");
    await page.getByRole("button", { name: "Shaping", exact: true }).click();
    const row = page.getByRole("row", { name: /Draft a feature/ });
    await row.getByRole("button", { name: /^Start STORY-\d+$/ }).click();
    const { id, folder } = await awaitStoryWorktree(repo.dir, "draft-a-feature");
    await row.getByRole("button", { name: `Open the session of ${id}` }).click();
    await expect(page.getByRole("log", { name: "Chat" })).toContainText(`You are working on ${id}`);
    await expect(stop(page)).toHaveCount(0);

    // The shortcut opens the pane, and the agent's new file comes in by itself.
    await pressShortcut(page, "toggleChanges");
    await expect(pane).toContainText("feature/2-shaping");
    await agentWrites(page, orders, "write_file guide.txt 200", "guide.txt");
    await expect(fileRow(page, "guide.txt")).toContainText("200 lines added", FOLLOWED);
    await uxShot(page, "feat14-changes-list");
    await fileRow(page, "guide.txt").click();
    const lines = pane.getByRole("region", { name: "guide.txt" });
    await expect(lines.locator('[data-side="new"][data-line="1"]')).toContainText("line 1");

    // The user reads on; the agent adds lines above, and the same line stays at the top.
    await lines.evaluate((el) => {
      el.scrollTop = el.querySelector<HTMLElement>('[data-line="100"]')!.offsetTop;
    });
    await expect.poll(() => topLine(lines)).toBe("line 100");
    await agentWrites(page, orders, "write_file guide.txt 200 7", "guide.txt");
    await expect(fileRow(page, "guide.txt")).toContainText("207 lines added", FOLLOWED);
    await expect(lines.locator('[data-line="107"]')).toContainText("line 100");
    expect(await topLine(lines)).toBe("line 100");
    await expect(fileRow(page, "guide.txt")).toHaveAttribute("aria-current", "true");

    // Committed, it is still the story's change; a later edit shows as one, removed and added lines alike.
    git(folder, "add", "-A");
    git(folder, "commit", "-q", "-m", "Write the guide");
    await agentWrites(page, orders, "write_file notes.txt 3", "notes.txt");
    await appendFile(orders, "done\n");
    await expect(fileRow(page, "notes.txt")).toBeVisible(FOLLOWED);
    await expect(fileRow(page, "guide.txt")).toContainText("207 lines added");
    await fileRow(page, `${id}-`).click();
    await expect(pane.locator('.diff-line[data-kind="removed"]').first()).toBeVisible();
    await expect(pane.locator('.diff-line[data-kind="added"]').first()).toBeVisible();
    await uxShot(page, "feat14-changes-lines");
    expect(await faint(page)).toEqual([]);
    await inDark(page, async () => expect(await faint(page)).toEqual([]));

    // On another branch the folder isn't the story's: the pane says so, and has the list again once it is back.
    const branch = git(folder, "branch", "--show-current");
    git(folder, "checkout", "-q", "-b", "elsewhere");
    await expect(pane).toContainText("No folder is on the story's branch now.", FOLLOWED);
    await uxShot(page, "feat14-changes-unreadable");
    git(folder, "checkout", "-q", branch);
    await expect(fileRow(page, "notes.txt")).toBeVisible(FOLLOWED);

    // View > Changes closes it.
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "View", exact: true }).hover();
    const item = page.getByRole("menuitemcheckbox", { name: /^Changes/ });
    await expect(item).toHaveAttribute("aria-checked", "true");
    await item.click();
    await expect(pane).toHaveCount(0);
    await expect(changesButton(page)).toHaveAttribute("aria-expanded", "false");
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
    await lead.dispose();
  }
});
