import { expect, test, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempProject, tempUserData } from "./app.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-86: answering an agent's question from the chat list, in the real app with its real local server. Only the
 * platform and the agent are faked (agent.ts): fake-agent-sdk.mjs asks an AskUserQuestion through canUseTool ("one
 * question": the choice of one alone; "question me": two questions), waits for the answers, and says back what it was
 * given, so the reply shows the agent got the same answer the chat's own card sends (chat-questions.spec.ts).
 */
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const log = (page: Page) => page.getByRole("log", { name: "Chat" });
const chats = (page: Page) => page.getByRole("region", { name: "Chats" });
const row = (page: Page, name: string) => chats(page).getByRole("button", { name: new RegExp(`^${name}`) });
const dot = (page: Page, name: string) => row(page, name).locator(".chat-dot");
const card = (page: Page, name: string) => page.getByRole("dialog", { name: `Question from ${name}` });
const work = (page: Page) => page.locator("#sidebar").getByRole("button", { name: "Work", exact: true });

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

async function newChat(page: Page, text: string) {
  await page.getByRole("button", { name: "New chat" }).click();
  await page
    .getByRole("dialog", { name: "New chat" })
    .getByRole("button", { name: /^Developer/ })
    .click();
  await expect(page.getByRole("region", { name: "Developer" })).toBeVisible();
  await send(page, text);
}

/** Back in the chat: the agent waits on its question again, and Work is put in front. */
async function askAgain(page: Page, chat: string, text: string) {
  await row(page, chat).click();
  await send(page, text);
  await expect(dot(page, chat)).toHaveAttribute("data-waiting", "question");
  await work(page).click();
}

test("a chat's question is answered from the chat list: by hover, by keyboard, with a reply, or opened when it can't be", async () => {
  const userData = await tempUserData();
  const project = await tempProject("version: 1\n");
  const bin = await standInClaude();
  const { app, page } = await launch(userData.dir, {
    FEATRA_PROJECT_DIR: project.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    [PATH_KEY]: bin.path,
  });
  try {
    await atReviewSize(app, page);
    await newChat(page, "one question");
    await expect(dot(page, "one question")).toHaveAttribute("data-waiting", "question");
    await work(page).click();

    // AC1: resting the pointer on the row shows the chat's title, the question and its options as buttons.
    await row(page, "one question").hover();
    const hovered = card(page, "one question");
    await expect(hovered).toBeVisible();
    await expect(hovered).toContainText("Which colour do you prefer?");
    await expect(hovered.getByRole("button")).toHaveText(["Blue", "Red"]);
    await expect(hovered.getByRole("textbox", { name: "Reply" })).toBeVisible();
    await uxShot(page, "feat21-hover-answer", hovered);

    // AC2: choosing an option answers as the chat does; the card closes and the dot waits on the reply instead.
    await hovered.getByRole("button", { name: "Red" }).click();
    await expect(hovered).toHaveCount(0);
    await expect(dot(page, "one question")).toHaveAttribute("data-waiting", "reply");
    await row(page, "one question").click();
    await expect(log(page)).toContainText('Got: "Which colour do you prefer?"="Red"');

    // AC6: a chat waiting on a reply, not a question, shows no card.
    await work(page).click();
    await expect(row(page, "one question")).not.toHaveAttribute("aria-haspopup", "dialog");
    await page.mouse.move(700, 400);
    await row(page, "one question").hover();
    await row(page, "one question").focus();
    await expect(row(page, "one question")).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // AC5: keyboard focus shows the card; ArrowRight enters it (Tab goes row to row, the Dev Lead's decision), and
    // Escape closes it with focus back on the row.
    await page.mouse.move(700, 400);
    await askAgain(page, "one question", "one question again");
    await row(page, "one question").focus();
    const focused = card(page, "one question");
    await expect(focused).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(focused.getByRole("button", { name: "Blue" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(focused).toHaveCount(0);
    await expect(row(page, "one question")).toBeFocused();

    // AC3: the reply box sends the user's own words with Enter.
    await row(page, "one question").blur();
    await row(page, "one question").focus();
    await focused.getByRole("textbox", { name: "Reply" }).fill("Green");
    await focused.getByRole("textbox", { name: "Reply" }).press("Enter");
    await expect(focused).toHaveCount(0);
    await expect(dot(page, "one question")).toHaveAttribute("data-waiting", "reply");
    await row(page, "one question").click();
    await expect(log(page)).toContainText('Got: "Which colour do you prefer?"="Green"');

    // AC4: two questions can't be answered in one step: the card shows them and Open chat, which opens the chat.
    await page.mouse.move(700, 400);
    await askAgain(page, "one question", "question me");
    await row(page, "one question").hover();
    const several = card(page, "one question");
    await expect(several).toContainText("Which features?");
    await expect(several.getByRole("button")).toHaveText(["Open chat"]);
    await several.getByRole("button", { name: "Open chat" }).click();
    await expect(log(page).getByRole("form", { name: "Question" })).toBeVisible();
    await expect(several).toHaveCount(0);
  } finally {
    await app.close();
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
  }
});
