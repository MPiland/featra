import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { readCommentsBlock } from "@featra/work-format";
import { LINE_COMMENT_COPY as COPY } from "@featra/work-format/line-comments";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { draftInNewChat } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { agentWrites, changesButton, changesPane, fileRow, FOLLOWED, openStorySession } from "./story-changes.ts";
import { tempDir } from "./temp-dirs.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const added = (n: number) => ({ kind: "added", text: `line ${n}`, old: null, new: n });

/**
 * STORY-101: the user comments on the lines a story's agent changed, one with the mouse and a range with the keyboard.
 * They collect in the session's draft, and one message gives the agent both, with the file, the lines and the code. The
 * real app, its real local server and real git; only the platform and the agent are faked. The rules of choosing lines,
 * of following them and of what can't be sent are proved in the unit and component tests (line-comment*.test.ts*).
 */
test("Comment on changed lines: two comments collect in the draft and reach the agent in one message", async () => {
  const userData = await tempUserData();
  const repo = await project();
  const bin = await standInClaude();
  const lead = await tempDir("featra-lead-");
  const orders = join(lead.dir, "orders.txt");
  const promptLog = join(bin.dir, "prompts.log");
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      FEATRA_E2E_LEAD_ORDERS: orders,
      FEATRA_E2E_PROMPT_LOG: promptLog,
      [PATH_KEY]: bin.path,
    });
    running = app;
    await atReviewSize(app, page);
    const plan = await draftInNewChat(page, "FEAT-2");
    await plan.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => git(repo.dir, "status", "--porcelain"), { timeout: 30_000 }).toBe("");
    await plan.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => git(repo.dir, "branch", "--format=%(refname:short)")).toContain("feature/2-shaping");
    const { folder } = await openStorySession(page, repo.dir);

    await changesButton(page).click();
    const pane = changesPane(page);
    await agentWrites(page, { orders, folder }, "write_file guide.txt 12", "guide.txt");
    // The Dev Lead has nothing more to say: not to this turn's end, nor to the one after the user's comments.
    await appendFile(orders, "done\ndone\n");
    await expect(fileRow(page, "guide.txt")).toContainText("12 lines added", FOLLOWED);
    await fileRow(page, "guide.txt").click();

    // With the mouse, on one line: it opens the session's draft, and nothing is sent.
    const session = page.getByRole("region", { name: "Developer" });
    const draft = session.getByRole("form", { name: "Draft" });
    const log = session.getByRole("log", { name: "Chat" });
    const number = (n: number) => pane.getByRole("button", { name: `Comment on line ${n}`, exact: true });
    await number(2).click();
    const one = pane.getByRole("textbox", { name: COPY.on("line 2") });
    await expect(one).toBeFocused();
    await one.fill("Say what the guide is for first.");
    await pane.getByRole("button", { name: COPY.add, exact: true }).click();
    await expect(draft.getByRole("button", { name: COPY.chip(1) })).toBeVisible();
    await expect(number(2)).toBeFocused();

    // With the keyboard, on three lines.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(number(4)).toBeFocused();
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Enter");
    const range = pane.getByRole("textbox", { name: COPY.on("lines 4–6") });
    await expect(range).toBeFocused();
    await page.keyboard.type("These three belong together.");
    await uxShot(page, "feat14-comments-writing");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(number(6)).toBeFocused();

    // Both are at their lines and in the draft, with the file and the line numbers.
    await expect(pane).toContainText("Say what the guide is for first.");
    await expect(pane).toContainText("These three belong together.");
    const chip = draft.getByRole("button", { name: COPY.chip(2) });
    await chip.hover();
    const rows = draft.getByRole("group", { name: COPY.comments }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("guide.txt 2");
    await expect(rows.nth(1)).toContainText("guide.txt 4–6");
    await expect(log).not.toContainText("These three belong together.");
    await uxShot(page, "feat14-comments-draft");

    // One message gives the agent the user's text and both comments with their code.
    await draft.getByRole("textbox", { name: "Message" }).fill("Two things.");
    await draft.getByRole("button", { name: "Send", exact: true }).click();
    await expect(log).toContainText("Got 2 comments.");
    await expect(draft).toHaveCount(0);
    const given = (await readFile(promptLog, "utf8"))
      .trim()
      .split("\n")
      .map((line) => (JSON.parse(line) as { text: string }).text)
      .filter((text) => text.startsWith("Two things."));
    expect(given).toHaveLength(1);
    expect(readCommentsBlock((given[0] ?? "").slice("Two things.".length).trimStart())?.comments).toEqual([
      { path: "guide.txt", lines: [added(2)], comment: "Say what the guide is for first." },
      { path: "guide.txt", lines: [4, 5, 6].map(added), comment: "These three belong together." },
    ]);

    // The thread shows the message with its comments; none are left at the lines.
    await expect(log.locator(".chat-msg.user").last()).toHaveText("Two things.");
    await expect(pane).not.toContainText("These three belong together.");
    await log.getByRole("button", { name: COPY.chip(2) }).hover();
    await expect(log.getByRole("group", { name: COPY.comments }).getByRole("listitem")).toHaveCount(2);
    await uxShot(page, "feat14-comments-sent");
    await app.close();
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
    await lead.dispose();
  }
});
