import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { openStoryBrowser } from "./browser-journey.ts";
import { browserBox, browserClick, browserShot, inBrowserPage } from "./browser-page.ts";
import { project } from "./draft-project.ts";
import { freePort, setProof } from "./proof-setup.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-76: Send in the Browser pane. On a story's running app the user makes two annotations and Sends them: the
 * story's session opens with one draft in its composer, each annotation numbered with its screenshot attached, and the
 * pane's list is empty. Sending the draft gives the agent the text and both screenshots as images. Then Send goes to
 * another chat, the Dev Lead's, picked instead. The real app, its real local server, real git, a real dev server
 * (fixture-dev-server.mjs) and real input to the page's view; only the platform and the agent are faked (the fake SDK
 * answers a message with images "Got N images.").
 */
test("Send: annotations drafted into the story's session, sent with their screenshots, or to another chat", async () => {
  const userData = await tempUserData();
  const repo = await project();
  const bin = await standInClaude();
  const url = `http://127.0.0.1:${await freePort()}`;
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      [PATH_KEY]: bin.path,
    });
    running = app;
    await atReviewSize(app, page);
    await setProof(page, "Preview", url);
    const { id, card, browser } = await openStoryBrowser(app, page, repo.dir, url);
    await card.getByRole("button", { name: "Close card" }).click();

    // Two annotations: the heading, then the button.
    const toggle = browser.getByRole("button", { name: "Annotate", exact: true });
    const comment = browser.getByRole("textbox", { name: "Comment" });
    const list = browser.getByRole("region", { name: "Annotations" });
    const done = browser.getByRole("button", { name: "Done", exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const h1 = await browserBox(app, "h1");
    await expect
      .poll(() => inBrowserPage(app, `document.elementFromPoint(${h1.x + 5}, ${h1.y + 5})?.tagName`))
      .toBe("FEATRA-ANNOTATE");
    await browserClick(app, h1.x + 20, h1.y + h1.height / 2);
    await expect(comment).toBeFocused();
    await comment.fill("Make the heading bigger");
    await done.click();
    const button = await browserBox(app, "main > button");
    await browserClick(app, button.x + 10, button.y + 10);
    await expect(list.getByRole("button", { name: "Annotation 2: No comment yet" })).toBeVisible();
    await comment.fill("Wrong colour");
    await done.click();
    await expect(list.getByRole("listitem")).toHaveCount(2);

    // Send is tied to the story's session.
    const target = browser.getByRole("combobox", { name: "Send to" });
    const send = browser.getByRole("button", { name: "Send", exact: true });
    await expect(target.locator("option:checked")).toHaveText(new RegExp(`^${id}`));
    await expect(send).toBeEnabled();
    await browserShot(app, page, "feat10-send-control");

    // Send: the session opens with one draft, both screenshots attached, and nothing is sent yet.
    await send.click();
    const session = page.getByRole("region", { name: "Developer" });
    const draft = session.getByRole("form", { name: "Draft" });
    const box = draft.getByRole("textbox", { name: "Message" });
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(/## Annotation 1\n\n> Make the heading bigger/);
    await expect(box).toHaveValue(/## Annotation 2\n\n> Wrong colour/);
    await expect(box).toHaveValue(/<h1>Draft a feature<\/h1>/);
    const shots = draft.getByRole("list", { name: "Screenshots" });
    await expect(shots.getByRole("img")).toHaveCount(2);
    const log = session.getByRole("log", { name: "Chat" });
    await expect(log).not.toContainText("## Annotation 1");
    await uxShot(page, "feat10-send-draft", draft);

    // Sending it gives the agent the text and both screenshots as images.
    await draft.getByRole("button", { name: "Send", exact: true }).click();
    await expect(log).toContainText("Got 2 images.");
    await expect(draft).toHaveCount(0);

    // The pane, opened again beside the session, has no annotations left.
    await session.getByRole("button", { name: "Browser", exact: true }).click();
    const again = page.getByRole("complementary", { name: `${id} browser` });
    await expect.poll(() => inBrowserPage(app, "document.querySelector('h1')?.textContent")).toBe("Draft a feature");
    await expect(again.getByRole("region", { name: "Annotations" })).toHaveCount(0);

    // One more, sent to the Dev Lead's chat, picked instead: it opens with the draft in its composer.
    const annotate = again.getByRole("button", { name: "Annotate", exact: true });
    await annotate.click();
    await expect(annotate).toHaveAttribute("aria-pressed", "true");
    const heading = await browserBox(app, "h1");
    await browserClick(app, heading.x + 20, heading.y + heading.height / 2);
    const note = again.getByRole("textbox", { name: "Comment" });
    await expect(note).toBeFocused();
    await note.fill("Ask the Dev Lead about this");
    await again.getByRole("button", { name: "Done", exact: true }).click();
    const picker = again.getByRole("combobox", { name: "Send to" });
    const lead = await picker.locator("option").filter({ hasNotText: id }).first().getAttribute("value");
    await picker.selectOption(lead ?? "");
    await again.getByRole("button", { name: "Send", exact: true }).click();
    const leadChat = page.getByRole("region", { name: "Dev Lead" });
    const leadBox = leadChat.getByRole("textbox", { name: "Message" });
    await expect(leadBox).toHaveValue(/## Annotation 1\n\n> Ask the Dev Lead about this/);
    await expect(leadChat.getByRole("list", { name: "Screenshots" }).getByRole("img")).toHaveCount(1);
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
