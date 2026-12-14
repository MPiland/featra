import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MARKER_LOOK } from "@featra/client/annotate";
import { DETAILS_COPY } from "@featra/work-format/annotation-details";
import { expect, test, type ElectronApplication } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { openStoryBrowser } from "./browser-journey.ts";
import { browserBox, browserClick, browserShot, inBrowserPage } from "./browser-page.ts";
import { oneSet } from "./controls.ts";
import { project } from "./draft-project.ts";
import { choose, dropdown, optionsOf } from "./dropdown.ts";
import { freePort, setProof } from "./proof-setup.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-76: Send in the Browser pane. On a story's running app the user makes two annotations and Sends them: the
 * story's session opens with one chip in its composer, "Annotations · 2", whose card lists each with its marked
 * screenshot, the box left empty, and the pane's list is empty. Sending gives the agent the typed text, both marked
 * screenshots as images, then the details: the measured fields and, the page being the user's own dev server on
 * 127.0.0.1, the page's text under its own label. The thread shows the text, the screenshots and a read-only chip. Then
 * Send goes to another chat, the Dev Lead's, picked instead. The real app, its real local server, real git, a real dev
 * server (fixture-dev-server.mjs) and real input to the page's view; only the platform and the agent are faked (the
 * fake SDK answers a message with images "Got N images." and logs what it was given).
 */

/** What the agent was given with a message: its text blocks, joined, and how many images. */
interface Given {
  text: string;
  images: number;
}
/** The measured fields of one annotation in the details, as far as this journey reads them. */
interface Measured {
  screenshot: { path: string } | null;
  page: { url: string; viewport: { dpr: number }; elements: Record<string, unknown>[] };
}

/** The JSON of each fenced block in `text`, in order. */
const fences = (text: string) =>
  [...text.matchAll(/^(`{3,})json\n([\s\S]*?)\n\1$/gm)].map((m) => JSON.parse(m[2] ?? "") as Record<string, unknown>);
/** A colour as `toBitmap` gives a pixel of it: blue, green, red, alpha. */
const bgra = (hex: string) => [5, 3, 1].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).concat(255);

test("Send: annotations go to the story's session as one chip, then as screenshots and details, or to another chat", async () => {
  const userData = await tempUserData();
  const repo = await project();
  const bin = await standInClaude();
  const url = `http://127.0.0.1:${await freePort()}`;
  const promptLog = join(bin.dir, "prompts.log");
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      FEATRA_E2E_PROMPT_LOG: promptLog,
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
    const target = dropdown(browser, "Send to");
    const send = browser.getByRole("button", { name: "Send", exact: true });
    await expect(target.locator(".dropdown-value")).toHaveText(new RegExp(`^${id}`));
    await expect(send).toBeEnabled();
    // STORY-78: Send to is a Dropdown, Send the pane's primary, and the pane's controls are the app's one set.
    await expect(target).toHaveAttribute("aria-haspopup", "listbox");
    await expect(send).toHaveAttribute("data-variant", "primary");
    await oneSet(page);
    await browserShot(app, page, "feat10-send-control");

    // Send: the session opens with one chip of both annotations, the box empty, and nothing is sent yet.
    await send.click();
    const session = page.getByRole("region", { name: "Developer" });
    const draft = session.getByRole("form", { name: "Draft" });
    const box = draft.getByRole("textbox", { name: "Message" });
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("");
    const chip = draft.getByRole("button", { name: "Annotations · 2" });
    await chip.hover();
    const rows = draft.getByRole("group", { name: "Annotations" }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Draft a feature");
    await expect(rows.first()).toContainText("Make the heading bigger");
    await expect(rows.nth(1)).toContainText("Wrong colour");
    await expect(draft.getByRole("group", { name: "Annotations" }).getByRole("img")).toHaveCount(2);
    // The heading's screenshot is wider than its thumbnail: it fills it from its top left, so its start reads at size.
    const thumb = draft.getByRole("group", { name: "Annotations" }).getByRole("img").first();
    await expect(thumb).toHaveAttribute("data-fit", "cover");
    await expect(thumb).toHaveCSS("object-fit", "cover");
    await expect(thumb).toHaveCSS("object-position", "0% 0%");
    const log = session.getByRole("log", { name: "Chat" });
    await expect(log).not.toContainText("Make the heading bigger");
    await uxShot(page, "feat10-send-chip", draft);

    // Sending gives the agent the typed text, both marked screenshots, then the details.
    await box.fill("Please fix both.");
    await draft.getByRole("button", { name: "Send", exact: true }).click();
    await expect(log).toContainText("Got 2 images.");
    await expect(draft).toHaveCount(0);
    const prompts = (await readFile(promptLog, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Given);
    const given = prompts.find((p) => p.images > 0);
    expect(given?.images).toBe(2);
    const text = given?.text ?? "";
    expect(text.startsWith(`Please fix both.\n${DETAILS_COPY.header}\n\n`)).toBe(true);
    // The fixture is the user's own dev server, on 127.0.0.1: the measured fields, then the page's text under its label.
    expect(text).toContain(`\n\n${DETAILS_COPY.pageText}\n\n`);
    expect(text).not.toContain(DETAILS_COPY.external([1]).split(" for ")[0]);
    const [measured, written] = fences(text);
    const first = (measured?.annotations as Measured[] | undefined)?.[0];
    expect(first?.page.url).toBe(`${url}/`);
    expect(first?.page.elements[0]?.tag).toBe("h1");
    expect(first?.page.elements[0]).not.toHaveProperty("snippet");
    expect(JSON.stringify(written)).toContain("<h1>Draft a feature</h1>");

    // The screenshot saved has its marker drawn in: the outline in the marker's blue, under a clear band for the badge.
    const scale = Math.max(1, Math.round(first?.page.viewport.dpr ?? 1));
    // The badge, with a gap above and below it.
    const band = MARKER_LOOK.badge * scale + 4 * scale;
    const pixels = await app.evaluate(
      ({ nativeImage }, { path, y }) => {
        const image = nativeImage.createFromPath(path);
        const { width } = image.getSize();
        const data = image.toBitmap();
        const at = (x: number, row: number) => [...data.subarray((row * width + x) * 4, (row * width + x) * 4 + 4)];
        return { outline: at(0, y), band: at(width - 1, 0) };
      },
      { path: first?.screenshot?.path ?? "", y: band + 5 * scale },
    );
    expect(pixels.outline).toEqual(bgra(MARKER_LOOK.blue));
    expect(pixels.band[3]).toBe(0);

    // The thread shows the text, the screenshots and a read-only chip, never the details.
    await expect(log.locator(".chat-msg.user").last()).toHaveText("Please fix both.");
    await expect(log.getByRole("list", { name: "Screenshots" }).getByRole("img")).toHaveCount(2);
    const sentChip = log.getByRole("button", { name: "Annotations · 2" });
    const sentCard = log.getByRole("group", { name: "Annotations" });
    const sentShots = log.getByRole("list", { name: "Screenshots" });
    await expect(sentShots.getByRole("img").first()).toHaveAttribute("data-fit", "cover");
    await expect(sentShots.getByRole("img").first()).toHaveCSS("object-fit", "cover");
    // The pointer is still where Send was; the thread scrolls under it as the message lands, so it can come to rest on
    // the chip or its card. Take it off the thread: closed until hovered is what this checks.
    await page.mouse.move(1, 1);
    await expect(sentCard).toBeHidden();
    await uxShot(page, "feat10-send-thread", log.locator(".chat-user").last());
    await sentChip.hover();
    await expect(sentCard.getByRole("listitem")).toHaveCount(2);
    await expect(sentCard.getByRole("button")).toHaveCount(0);
    await expect(sentCard.getByRole("img")).toHaveCount(0);
    // The card opens below the chip, never over the message and screenshots it describes, and the thread scrolls so
    // all of it can be seen.
    await expect
      .poll(async () => {
        const [shown, seen, shots] = await Promise.all([sentCard, log, sentShots].map((l) => l.boundingBox()));
        const clear = shown && seen && shots && shown.y >= shots.y + shots.height;
        const whole = shown && seen && shown.y + shown.height <= seen.y + seen.height;
        // Where each box was, when it isn't so: the card, the transcript and the screenshots.
        return clear && whole ? "below the screenshots, whole" : JSON.stringify({ shown, seen, shots });
      })
      .toBe("below the screenshots, whole");
    await expect(log).not.toContainText(DETAILS_COPY.header);
    await uxShot(page, "feat10-send-thread-card");

    // The pane, opened again beside the session, has no annotations left.
    await session.getByRole("button", { name: "Browser", exact: true }).click();
    const again = page.getByRole("complementary", { name: `${id} browser` });
    await expect.poll(() => inBrowserPage(app, "document.querySelector('h1')?.textContent")).toBe("Draft a feature");
    await expect(again.getByRole("region", { name: "Annotations" })).toHaveCount(0);

    // One more, sent to the Dev Lead's chat, picked instead: it opens with the chip in its composer.
    const annotate = again.getByRole("button", { name: "Annotate", exact: true });
    await annotate.click();
    await expect(annotate).toHaveAttribute("aria-pressed", "true");
    const heading = await browserBox(app, "h1");
    await browserClick(app, heading.x + 20, heading.y + heading.height / 2);
    const note = again.getByRole("textbox", { name: "Comment" });
    await expect(note).toBeFocused();
    await note.fill("Ask the Dev Lead about this");
    await again.getByRole("button", { name: "Done", exact: true }).click();
    const picker = dropdown(again, "Send to");
    const lead = (await optionsOf(picker)).find((o) => o.value && !o.label.includes(id))?.value;
    await choose(picker, { value: lead ?? "" });
    await again.getByRole("button", { name: "Send", exact: true }).click();
    const leadChat = page.getByRole("region", { name: "Dev Lead" });
    await expect(leadChat.getByRole("button", { name: "Annotations · 1" })).toBeVisible();
    await expect(leadChat.getByRole("textbox", { name: "Message" })).toHaveValue("");
  } finally {
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
