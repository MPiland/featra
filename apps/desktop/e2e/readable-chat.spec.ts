import { expect, test, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, openedExternal, tempProject, tempUserData } from "./app.ts";
import { contrast, parseCssColor, tokenColours } from "./contrast.ts";
import { sizeTo } from "./size.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-77: a readable chat, in the real app with its real local server. Only the platform and the agent are faked
 * (fake-agent-sdk.mjs echoes "You said: <text>", so a message written in markdown comes back as a markdown reply).
 * The UI font is the bundled one, the reply renders its markdown, the transcript and composer share one reading column,
 * at the review size and at the window's smallest, a wide table scrolls on its own, the composer's frame is 3:1, and every
 * focusable control shows the accent focus ring.
 */
const PR = "https://github.com/acme/app/pull/7";
const MARKDOWN = [
  "Formatting:",
  "",
  "## Plan",
  "",
  "- first",
  "- second",
  "",
  "Run `pnpm test` now.",
  "",
  "```",
  "const a = 1;",
  "```",
  "",
  "| Name | Value |",
  "| --- | --- |",
  "| a | 1 |",
  "",
  `See [the PR](${PR}).`,
].join("\n");
const READ_W = 760;
/** The window's smallest content size (window.ts). */
const MIN_SIZE = { width: 720, height: 480 } as const;
/** A table wider than the column. It ends on a line of its own: the fake agent adds its earlier prompts to the reply. */
const WIDE_TABLE = [
  "Wide:",
  "",
  "| Path | Path | Path |",
  "| --- | --- | --- |",
  `| ${[1, 2, 3].map((n) => `packages/client/src/components/chat/AgentReplyNumber${n}.tsx`).join(" | ")} |`,
  "",
  "End of table.",
].join("\n");

const log = (page: Page) => page.getByRole("log", { name: "Chat" });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });

/** The left and right edges of the first element matching `selector`, and of its content box. */
const edges = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const el = document.querySelector(s)!;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      left: r.left,
      right: r.right,
      width: r.width,
      contentLeft: r.left + parseFloat(cs.paddingLeft),
      contentRight: r.right - parseFloat(cs.paddingRight),
    };
  }, selector);

/**
 * The reading column and the log, once it is checked that the column is centred in the log, the user's last message ends
 * at its right edge, and the composer's content lines up with it.
 */
async function expectOneColumn(page: Page) {
  const column = await edges(page, ".chat-log > .chat-column");
  const chatLog = await edges(page, ".chat-log");
  expect(Math.abs(column.left - chatLog.left - (chatLog.right - column.right))).toBeLessThanOrEqual(1);
  const mine = await page.evaluate(
    () => [...document.querySelectorAll(".chat-msg.user")].at(-1)!.getBoundingClientRect().right,
  );
  expect(Math.abs(mine - column.right)).toBeLessThanOrEqual(1);
  const form = await edges(page, "form.chat-composer");
  expect(Math.abs(form.contentLeft - column.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(form.contentRight - column.right)).toBeLessThanOrEqual(1);
  return { column, chatLog };
}

/**
 * The outline of the focused element, and what it is. A control whose ring is drawn round a wrapper names that wrapper
 * in `data-focus-frame` (a selector, as the composer's text names `.composer-box`), and the wrapper's outline is read
 * instead; every other control's own outline is read.
 */
const focusedOutline = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const frame = el.dataset.focusFrame;
    const cs = getComputedStyle((frame ? el.closest(frame) : null) ?? el);
    const what = `${el.tagName.toLowerCase()} ${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 30)}`;
    return { what, style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor };
  });

test("a chat reads well: the bundled font, a formatted reply, one reading column, a framed composer and the accent focus ring", async () => {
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

    // AC2: the text is set in the bundled Inter on every OS: its face is loaded, from the app, and the body uses it.
    await page.evaluate(() => document.fonts.ready);
    const font = await page.evaluate(() => ({
      family: getComputedStyle(document.body).fontFamily,
      loaded: [...document.fonts].some(
        (f) => f.family.replaceAll('"', "") === "Inter Variable" && f.status === "loaded",
      ),
    }));
    expect(font.family).toMatch(/^"?Inter Variable"?,/);
    expect(font.loaded).toBe(true);

    await page.getByRole("button", { name: "New chat" }).click();
    await page
      .getByRole("dialog", { name: "New chat" })
      .getByRole("button", { name: /^Developer/ })
      .click();
    await expect(page.getByRole("region", { name: "Developer" })).toBeVisible();

    // AC4: the agent's reply shows its markdown as formatted text, and no markdown symbols.
    await composer(page).fill(MARKDOWN);
    await composer(page).press("Enter");
    const reply = log(page).locator(".chat-msg.agent").last();
    await expect(reply.getByRole("heading", { level: 4, name: "Plan" })).toBeVisible();
    await expect(reply.getByRole("listitem")).toHaveText(["first", "second"]);
    await expect(reply.locator("code", { hasText: "pnpm test" })).toBeVisible();
    await expect(reply.locator("pre code")).toHaveText("const a = 1;");
    await expect(reply.getByRole("table").getByRole("columnheader")).toHaveText(["Name", "Value"]);
    await expect(reply).toContainText("You said: Formatting:");
    for (const symbol of ["##", "`", "| ---", "]("]) await expect(reply).not.toContainText(symbol);
    await uxShot(page, "feat21-chat-markdown", reply);

    // AC4: a link in a reply opens in the OS browser.
    await reply.getByRole("link", { name: "the PR" }).click();
    await expect.poll(() => openedExternal(app)).toContain(PR);

    // AC3: one centred column, at most 760 px; the user's message ends at its right edge, the composer lines up with it.
    const { column, chatLog } = await expectOneColumn(page);
    expect(column.width).toBeLessThanOrEqual(READ_W);
    expect((await edges(page, ".chat-msg.user")).right).toBeLessThan(chatLog.right - 32);

    // AC3, AC4: at the window's smallest the column narrows and still lines up, and a wide table scrolls on its own.
    await sizeTo(app, page, MIN_SIZE.width, MIN_SIZE.height);
    await composer(page).fill(WIDE_TABLE);
    await composer(page).press("Enter");
    const wide = log(page).locator(".chat-msg.agent .md-table", { hasText: "AgentReplyNumber1" });
    await expect(wide.getByRole("cell")).toHaveCount(3);
    const narrow = await expectOneColumn(page);
    expect(narrow.column.width).toBeLessThan(READ_W);
    expect(await wide.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
    expect(await log(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await atReviewSize(app, page);

    // AC6: the composer's frame is 3:1 or more on the window, in both themes. STORY-82: the frame is the box round the
    // text (spec change), so the box's border is measured.
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const { "--bg": bg } = await tokenColours(page, ["--bg"]);
      const frame = await page.locator(".composer-box").evaluate((el) => getComputedStyle(el).borderTopColor);
      expect(contrast(parseCssColor(frame), parseCssColor(bg!)), scheme).toBeGreaterThanOrEqual(3);
    }
    await page.emulateMedia({ colorScheme: "light" });

    // AC6: every control Tab reaches shows the accent ring, never the browser's own.
    const { "--acc": acc } = await tokenColours(page, ["--acc"]);
    await composer(page).focus();
    await uxShot(page, "feat21-composer-focus", composer(page));
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const o = await focusedOutline(page);
      seen.add(o.what);
      expect({ what: o.what, style: o.style, width: o.width, color: o.color }).toEqual({
        what: o.what,
        style: "solid",
        width: "2px",
        color: acc,
      });
      await page.keyboard.press("Tab");
    }
    expect(seen.size).toBeGreaterThan(5);
    await app.close();
  } finally {
    await app.close().catch(() => {});
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
  }
});
