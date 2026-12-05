import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "./fixtures.ts";
import { DICTATION_COPY } from "@featra/client/bridge";
import { BUILT_IN_ROLES } from "@featra/work-format";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempProject, tempUserData } from "./app.ts";
import { atReviewSize, REVIEW_SIZE, uxShot } from "./ux-shot.ts";

/**
 * STORY-82: the standard composer, in the real app with its real local server, at the review size (1280 wide). Only the
 * platform and the agent are faked: fake-agent-sdk.mjs echoes "You said: <text>", runs a turn with "slow" in it until
 * it is interrupted, and logs the options Featra passed each turn.
 */
const DEVELOPER = BUILT_IN_ROLES.find((r) => r.id === "developer")!;

/** Whether this OS has dictation, so STORY-85's mic sits in the box before Send (ADR 0059). */
const dictates = ({ darwin: true, win32: true, linux: false } as Record<string, boolean>)[process.platform] ?? false;
const log = (page: Page) => page.getByRole("log", { name: "Chat" });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const box = (page: Page) => page.locator(".composer-box");
const row = (page: Page) => page.locator(".composer-row");
const modelMenu = (page: Page) => page.getByRole("button", { name: /^Model:/ });

/** The left and right edges of the first element matching `selector`. */
const edges = (page: Page, selector: string) =>
  page.evaluate((s) => {
    const r = document.querySelector(s)!.getBoundingClientRect();
    return { left: r.left, right: r.right };
  }, selector);

/** How the row lies: each item's top and bottom, and whether anything overflows it or is cut short. */
const rowLayout = (page: Page) =>
  row(page).evaluate((el) => ({
    items: [...el.querySelectorAll(":scope > *, .composer-controls > .menuwrap")]
      .filter((c) => !c.classList.contains("composer-controls"))
      .map((c) => {
        const r = c.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
      }),
    overflow: el.scrollWidth - el.clientWidth,
    cut: [...el.querySelectorAll<HTMLElement>(".composer-menu-text")].filter((t) => t.scrollWidth > t.clientWidth)
      .length,
  }));

test("the composer is one box with Send inside, Stop in its place while the agent works, and one small row of controls under it", async () => {
  const userData = await tempUserData();
  const project = await tempProject("version: 1\n");
  const bin = await standInClaude();
  const agentLog = join(bin.dir, "agent.log");
  const { app, page } = await launch(userData.dir, {
    FEATRA_PROJECT_DIR: project.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    FEATRA_E2E_AGENT_LOG: agentLog,
    [PATH_KEY]: bin.path,
  });
  try {
    await atReviewSize(app, page);
    await page.getByRole("button", { name: "New chat" }).click();
    await page
      .getByRole("dialog", { name: "New chat" })
      .getByRole("button", { name: /^Developer/ })
      .click();
    await expect(modelMenu(page)).toBeVisible();

    // AC1, AC3, AC4: Send is in the box and off while it's empty. The only other buttons in it are + in the left slot
    // AC4 kept, which STORY-84 filled, and, where the OS has dictation, STORY-85's mic before Send.
    const send = box(page).getByRole("button", { name: "Send" });
    await expect(send).toBeDisabled();
    await expect(box(page).getByRole("button")).toHaveCount(dictates ? 3 : 2);
    await expect(box(page).locator('[data-slot="start"]').getByRole("button")).toHaveAccessibleName("Attach files");

    // AC3: Shift+Enter adds a line; Enter sends.
    await composer(page).click();
    await page.keyboard.type("first");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("second");
    await expect(composer(page)).toHaveValue("first\nsecond");
    await expect(send).toBeEnabled();
    await composer(page).press("Enter");
    await expect(log(page)).toContainText(/You said: first\s+second/);
    await expect(composer(page)).toHaveValue("");
    await expect(send).toBeDisabled();

    // AC6: one menu holds the models, then the effort levels in their own section; one pick changes one value.
    // The choices show under their labels (the developer's sonnet and high); the turns run with Claude's own names.
    await expect(modelMenu(page)).toHaveText("Sonnet · High");
    await modelMenu(page).click();
    const menu = page.getByRole("menu", { name: "Model and effort" });
    await expect(menu.getByRole("group")).toHaveCount(2);
    await expect(menu.getByRole("group").first()).toHaveAccessibleName("Model");
    await expect(menu.getByRole("group").last()).toHaveAccessibleName("Effort");
    await menu.getByRole("group", { name: "Model" }).getByRole("menuitemradio", { name: "Opus", exact: true }).click();
    await expect(modelMenu(page)).toHaveText("Opus · High");
    await modelMenu(page).click();
    await menu.getByRole("group", { name: "Effort" }).getByRole("menuitemradio", { name: "Low", exact: true }).click();
    await expect(modelMenu(page)).toHaveText("Opus · Low");

    // AC5, AC8: the row holds the model menu, Mode, Role and the meter, on one line at 1280 wide, nothing cut short.
    await expect(row(page).getByRole("button")).toHaveText([/^Opus · Low/, /^Ask/, /^Developer/]);
    await expect(row(page).getByText(/^Context:/)).toBeVisible();
    expect(await page.evaluate(() => window.innerWidth)).toBe(REVIEW_SIZE.width);
    const layout = await rowLayout(page);
    expect(layout.items).toHaveLength(4);
    const [first] = layout.items;
    for (const item of layout.items) {
      expect(item.top).toBeGreaterThanOrEqual(first!.top - 4);
      expect(item.bottom).toBeLessThanOrEqual(first!.bottom + 4);
    }
    expect(layout.overflow).toBe(0);
    expect(layout.cut).toBe(0);

    // AC8: the box and the row share the transcript's reading column.
    const column = await edges(page, ".chat-log > .chat-column");
    for (const part of [".composer-box", ".composer-row"]) {
      const at = await edges(page, part);
      expect(Math.abs(at.left - column.left), part).toBeLessThanOrEqual(1);
      expect(Math.abs(at.right - column.right), part).toBeLessThanOrEqual(1);
    }
    await uxShot(page, "feat21-composer", box(page));

    // The text grows with what is typed, then stops at 40% of the window's height and scrolls.
    const field = () =>
      composer(page).evaluate((el) => ({
        height: el.getBoundingClientRect().height,
        scrolls: el.scrollHeight > el.clientHeight,
        cap: window.innerHeight * 0.4,
      }));
    const idle = await field();
    await composer(page).fill(["one", "two", "three", "four", "five", "six"].join("\n"));
    const grown = await field();
    expect(grown.height).toBeGreaterThan(idle.height);
    expect(grown.scrolls).toBe(false);
    await composer(page).fill(Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join("\n"));
    const full = await field();
    expect(Math.abs(full.height - full.cap)).toBeLessThanOrEqual(1);
    expect(full.scrolls).toBe(true);

    // AC2: Send is a round icon button that shows the accent ring when Tab reaches it, after + (STORY-84) and the mic
    // where the OS has dictation (STORY-85).
    await composer(page).fill("slow");
    await page.keyboard.press("Tab");
    await expect(box(page).getByRole("button", { name: "Attach files" })).toBeFocused();
    if (dictates) {
      await page.keyboard.press("Tab");
      await expect(box(page).getByRole("button", { name: DICTATION_COPY.dictate })).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(send).toBeFocused();
    const look = await send.evaluate((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        width: r.width,
        height: r.height,
        radius: cs.borderRadius,
        outline: cs.outlineStyle,
        text: el.textContent,
      };
    });
    expect(look).toMatchObject({ width: look.height, radius: "50%", outline: "solid", text: "" });
    const sendAt = await send.boundingBox();

    // AC2: while the agent works, Stop is in Send's place; it stops the turn, and Send comes back.
    await page.keyboard.press("Enter");
    const stop = box(page).getByRole("button", { name: "Stop", exact: true });
    await expect(stop).toBeVisible();
    await expect(log(page)).toContainText("Thinking it over");
    expect(await stop.boundingBox()).toEqual(sendAt);
    await uxShot(page, "feat21-composer-working", box(page));
    await stop.click();
    await expect(log(page).getByRole("status").filter({ hasText: "Stopped." })).toBeVisible();
    await expect(box(page).getByRole("button", { name: "Send" })).toBeVisible();

    // AC6: the turns ran with what the menu picked: the model, then the effort, each changed on its own.
    const queries = (await readFile(agentLog, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(queries).toHaveLength(2);
    expect(queries[0]).toMatchObject({ model: DEVELOPER.model, effort: DEVELOPER.effort });
    expect(queries[1]).toMatchObject({ model: "opus", effort: "low", resume: "fake-session" });
  } finally {
    await app.close();
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
  }
});
