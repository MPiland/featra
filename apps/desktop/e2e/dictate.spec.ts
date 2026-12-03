import { DICTATION_COPY } from "@featra/client/bridge";
import { expect, test, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { dictationSent, launch, tempProject, tempUserData } from "./app.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-85: dictating a message, in the real app with its real local server, on the OS the run is on (ADR 0059). On
 * macOS the mic asks the OS to start Dictation (the call is recorded at Electron's edge instead of sent, as Playwright
 * can't hear or answer the OS's dictation) and says where to turn it on if it is off. On Windows it says how to start
 * voice typing. On Linux there is no mic. The
 * dictated words are typed in as the OS types them, at the cursor, and nothing reaches the agent until Send. Only the
 * platform and the agent are faked.
 */
/** What each OS's mic does, as ADR 0059 decided: none where the OS has no built-in dictation. */
const EXPECTED: Record<string, { sends: string[]; hint: string } | undefined> = {
  darwin: { sends: ["startDictation:"], hint: "Dictation off? Turn it on in Keyboard settings" },
  win32: { sends: [], hint: "Press Win+H to dictate" },
  linux: undefined,
};
const way = EXPECTED[process.platform];

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const box = (page: Page) => page.locator(".composer-box");
const endButtons = (page: Page) => box(page).locator('[data-slot="end"]').getByRole("button");
const mic = (page: Page) => box(page).getByRole("button", { name: DICTATION_COPY.dictate });
const hint = (page: Page) => box(page).locator(".composer-hint");
const chatLog = (page: Page) => page.getByRole("log", { name: "Chat" });
const putCaret = (page: Page, at: number) =>
  composer(page).evaluate((el: HTMLTextAreaElement, i) => el.setSelectionRange(i, i), at);
const caret = (page: Page) => composer(page).evaluate((el: HTMLTextAreaElement) => el.selectionStart);

test("dictate: the mic in the composer starts the OS's dictation or says how, and the words wait at the cursor for Send", async () => {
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
    await page.getByRole("button", { name: "New chat" }).click();
    await page
      .getByRole("dialog", { name: "New chat" })
      .getByRole("button", { name: /^Developer/ })
      .click();
    await expect(page.getByRole("button", { name: /^Model:/ })).toBeVisible();
    await composer(page).fill("Fix the bug");

    if (way === undefined) {
      // AC1: Linux has no built-in dictation, so there is no mic.
      await expect(mic(page)).toHaveCount(0);
      await expect(hint(page)).toHaveCount(0);
    } else {
      // AC1: the mic sits in the box, right before Send, with its name as its tooltip.
      await expect(endButtons(page)).toHaveCount(2);
      await expect(endButtons(page).first()).toHaveAccessibleName(DICTATION_COPY.dictate);
      await expect(endButtons(page).last()).toHaveAccessibleName("Send");
      await expect(mic(page)).toHaveAttribute("data-tip", DICTATION_COPY.dictate);
      await uxShot(page, "feat22-dictate-composer", box(page));

      // AC2, AC3: a click puts the cursor back in the box where it was, then starts dictation there or says how.
      await putCaret(page, 8);
      await mic(page).click();
      await expect(composer(page)).toBeFocused();
      expect(await caret(page)).toBe(8);
      await expect(hint(page)).toHaveText(way.hint);
      await expect(hint(page)).toHaveAttribute("aria-live", "polite");
      await expect(hint(page)).toHaveAttribute("title", way.hint);
      await expect.poll(() => dictationSent(app)).toEqual(way.sends);
      await uxShot(page, "feat22-dictate-hint", box(page));
    }

    // AC4: the dictated words land at the cursor, as the OS types them in, and nothing is sent until Send.
    await putCaret(page, 8);
    await page.keyboard.insertText("nasty ");
    await expect(composer(page)).toHaveValue("Fix the nasty bug");
    if (way) await expect(hint(page)).toHaveText("");
    await expect(page.getByText("You said")).toHaveCount(0);
    await box(page).getByRole("button", { name: "Send" }).click();
    await expect(chatLog(page)).toContainText("You said: Fix the nasty bug");
    await expect(composer(page)).toHaveValue("");
  } finally {
    await app.close();
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
  }
});
