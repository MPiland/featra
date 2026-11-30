import { BROWSER_AGENT_COPY, hostQuestion } from "@featra/work-format";
import { BROWSER_COPY } from "@featra/client/bridge";
import { expect, test, type ElectronApplication, type Locator } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { openStoryBrowser } from "./browser-journey.ts";
import { browserInput, browserShot, browserShown, browserUrl, inBrowserPage } from "./browser-page.ts";
import { project } from "./draft-project.ts";
import { freePort, setProof } from "./proof-setup.ts";
import { atReviewSize } from "./ux-shot.ts";

/**
 * How `header` is laid out: whether its items sit on one row, and the most lines any of its text or inline boxes (the
 * mode's chip) takes. A header on one row, nothing in it wrapped, is `{ oneRow: true, lines: 1 }`.
 */
const headerLayout = (header: Locator) =>
  header.evaluate((head) => {
    const items = [...head.children].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0);
    const oneRow = Math.max(...items.map((r) => r.top)) < Math.min(...items.map((r) => r.bottom));
    const boxes = [...head.querySelectorAll("*")].map((el) => Array.from(el.getClientRects()));
    const walker = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      boxes.push(Array.from(range.getClientRects()));
    }
    const lines = Math.max(
      ...boxes.map((rects) => new Set(rects.filter((r) => r.width > 0).map((r) => Math.round(r.top))).size),
    );
    return { oneRow, lines };
  });

/**
 * STORY-40: an agent drives the Browser pane the user sees. Browser tools are switched on for the Dev Lead's chat from its
 * header; the agent opens the feature's dev server, reads the page's tree, types a name and clicks Add by their refs, and
 * reads the page, while the pane says the agent is using it: from its turn's first call until the turn ends, its waits
 * between calls too (STORY-83). A click of the user's in the page pauses it: its next call is told so and does nothing,
 * and the pane stays the user's past the turn's end, until Hand back. A host the user hasn't allowed is asked on the
 * question card first. The real app, its real local server and MCP, real git, a real dev server (fixture-dev-server.mjs)
 * and real input to the page's view; only the platform and the agent are faked (fake-agent-browser.mjs calls the tools
 * as an agent would).
 */
test("Agents drive the Browser pane: switched on for a chat, paused by the user, asked before another host", async () => {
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
    await openStoryBrowser(app, page, repo.dir, url);

    // The Dev Lead's chat, which leads FEAT-2, with the feature's Browser pane beside it. (A story's session is the
    // story's agent's, watched: it takes no messages, so the journey talks to the Dev Lead.)
    await page.getByRole("region", { name: "Chats" }).locator(".chat-row").filter({ hasText: "Shaping" }).click();
    const session = page.getByRole("region", { name: "Dev Lead" });
    await session.getByRole("button", { name: "Browser", exact: true }).click();
    const browser = page.getByRole("complementary", { name: "FEAT-2 browser" });
    await expect.poll(() => browserUrl(app), { timeout: 60_000 }).toBe(`${url}/`);
    const log = session.getByRole("log", { name: "Chat" });
    const box = session.getByRole("textbox", { name: "Message" });
    const say = async (text: string) => {
      await box.fill(text);
      await box.press("Enter");
    };
    const said = (text: string) => log.getByText(`Browser said: ${text}`);
    // What the agent read of the page: fenced as untrusted, the page's address inside the fence.
    const readAgent = log.getByText("Browser said:", { exact: false }).filter({ hasText: `URL: ${url}/agent` });

    // Off by default: the agent has no browser tools. Switched on for this chat from its header.
    const tools = session.getByRole("button", { name: "Browser tools", exact: true });
    await expect(tools).toHaveAttribute("aria-pressed", "false");
    await expect(tools).toContainText("Off");
    await say("drive_browser read");
    await expect(said("No such tool: browser_read.")).toBeVisible();
    await tools.click();
    await expect(tools).toHaveAttribute("aria-pressed", "true");
    await expect(tools).toContainText("On");
    // The longer label keeps the header on one row at the review size: the role's name and the mode's chip don't wrap.
    expect(await headerLayout(session.locator(".chat-head"))).toEqual({ oneRow: true, lines: 1 });
    await browserShot(app, page, "feat10-agent-switch");

    // The agent opens the page, types a name and clicks Add by their refs, and reads the page. Its turn over, the pane
    // is the user's again: the bar clears (STORY-83).
    const bar = browser.getByRole("status").filter({ hasText: BROWSER_COPY.agentDriving });
    const paused = browser.getByRole("status").filter({ hasText: BROWSER_COPY.agentPaused });
    await say(`drive_browser open ${url}/agent`);
    await expect(readAgent).toHaveCount(1, { timeout: 30_000 });
    await expect(log).toContainText(BROWSER_AGENT_COPY.untrusted);
    await expect.poll(() => inBrowserPage(app, "document.querySelector('#list')?.textContent")).toBe("Ada");
    await expect(bar).toBeHidden();

    // STORY-83: a turn that reads the page, asks the user something, and reads it again. The bar shows from its first
    // call and stays while the turn waits between calls, then clears when the turn ends.
    // The question fake-agent-browser.mjs asks between the calls.
    const goOn = log.getByRole("form", { name: "Question" }).filter({ hasText: "Go on?" });
    const answerGoOn = async () => {
      await goOn.getByRole("radio", { name: /Yes/ }).check();
      await goOn.getByRole("button", { name: "Submit" }).click();
    };
    await say("drive_browser hold");
    await expect(goOn).toBeVisible();
    await expect(bar).toBeVisible();
    // The bar is one height driving or paused, so the page doesn't move when the user takes the pane.
    const barHeight = async () => Math.round((await browser.locator(".browser-agent").boundingBox())?.height ?? 0);
    const drivingHeight = await barHeight();
    expect(drivingHeight).toBeGreaterThan(0);
    await browserShot(app, page, "feat10-agent-driving");
    await answerGoOn();
    await expect(readAgent).toHaveCount(2);
    await expect(bar).toBeHidden();

    // A click of the user's in the page between the turn's calls pauses the agent: its next call is told so, and nothing
    // is done. The pane stays the user's after the turn ends, until Hand back.
    await say("drive_browser hold");
    await expect(goOn).toBeVisible();
    await expect(bar).toBeVisible();
    await browserInput(app, [
      { type: "mouseDown", x: 300, y: 300, button: "left", clickCount: 1 },
      { type: "mouseUp", x: 300, y: 300, button: "left", clickCount: 1 },
    ]);
    await expect(paused).toBeVisible();
    expect(await barHeight()).toBe(drivingHeight);
    await browserShot(app, page, "feat10-agent-paused");
    await answerGoOn();
    await expect(said(BROWSER_AGENT_COPY.paused)).toBeVisible();
    await expect(paused).toBeVisible();

    // Hand back: the turn is over, so the bar clears; the agent's next turn has the pane.
    // Hand back sits beside the status, not inside its live region.
    await browser.getByRole("button", { name: BROWSER_COPY.handBack }).click();
    await expect(paused).toBeHidden();
    await expect(bar).toBeHidden();
    await say("drive_browser read");
    await expect(readAgent).toHaveCount(3);
    // Another host is asked about first, on the question card; Don't allow tells the agent no, and the pane stays.
    await say("drive_browser away https://example.com/");
    const card = log.getByRole("form", { name: "Question" });
    await expect(card).toContainText(hostQuestion("example.com").question);
    // While the user is asked, the pane keeps showing the page; the question takes only its three answers.
    expect(await browserUrl(app)).toBe(`${url}/agent`);
    expect(await browserShown(app)).toBe(true);
    expect(await inBrowserPage(app, "document.querySelector('#list')?.textContent")).toBe("Ada");
    await expect(card.getByRole("textbox")).toHaveCount(0);
    await expect(card.getByRole("radio")).toHaveCount(3);
    await card.scrollIntoViewIfNeeded();
    await browserShot(app, page, "feat10-agent-allow-host");
    await card.getByRole("radio", { name: /Don't allow/ }).check();
    await card.getByRole("button", { name: "Submit" }).click();
    await expect(said(BROWSER_AGENT_COPY.notAllowed("example.com"))).toBeVisible();
    expect(await browserUrl(app)).toBe(`${url}/agent`);
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
