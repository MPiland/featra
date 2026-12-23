import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ATTACHMENT_COPY } from "@featra/work-format/attachment-files";
import { expect, test, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { tempDir } from "./temp-dirs.ts";
import { fileDialogs, launch, queueFilePicks, tempProject, tempUserData } from "./app.ts";
import { oneSet } from "./controls.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

/**
 * STORY-84: attaching files in the composer, in the real app with its real local server. + opens the system file
 * picker (stubbed at Electron's dialog: Playwright can't drive the OS's), an image is pasted and files are dropped on
 * the composer, and each shows as a chip above the text; one is removed, and a file the agent can't read is refused
 * with its reason before Send. On Send the agent gets the image as an image, scaled down on this machine as it is wider
 * than Claude takes (ADR 0058), and reads each other file at its path, as
 * Claude's own tools would (fake-agent-files.mjs: it reads only inside the folders it was given). The thread shows the
 * message's files, and its image opens larger; Escape closes it. Only the platform and the agent are faked.
 */

/** What the agent was given with the message (the prompt log's line): its images' types and the files it read. */
interface Given {
  text: string;
  images: number;
  media?: string[];
  read?: { name: string; kind: string; text?: string; refused?: boolean }[];
}

const NOTES = "# Notes\n\nThe heading is too small.\n";
const SCRIPT = "export const size = 32;\n";

/**
 * Pastes an image on the message box, as the OS's paste of a screenshot does: a PNG drawn in the page, unnamed, and
 * wider than Claude takes as an image (2000 pixels), as a screenshot of a wide display is.
 */
const paste = (page: Page) =>
  page.getByRole("textbox", { name: "Message" }).evaluate(async (box) => {
    const canvas = document.createElement("canvas");
    canvas.width = 2400;
    canvas.height = 300;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#e8eef8";
    g.fillRect(0, 0, 2400, 300);
    g.fillStyle = "#2b5fd9";
    g.fillRect(24, 24, 2352, 56);
    g.fillStyle = "#1d2433";
    g.font = "bold 28px sans-serif";
    g.fillText("Plans", 40, 64);
    g.fillStyle = "#9aa6bb";
    for (let y = 110; y < 280; y += 34) g.fillRect(40, y, 300 + (y % 3) * 40, 14);
    const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/png"));
    const data = new DataTransfer();
    data.items.add(new File([blob], "", { type: "image/png" }));
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });

/** Drags `files` (name and bytes) over the composer and drops them, as dropping from the OS's file manager does. */
const drop = (page: Page, files: { name: string; bytes: number[] }[]) =>
  page.locator("form.chat-composer").evaluate((form, dropped) => {
    const data = new DataTransfer();
    for (const f of dropped) data.items.add(new File([new Uint8Array(f.bytes)], f.name));
    const at = form.querySelector("textarea")!;
    at.dispatchEvent(new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true }));
    at.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
  }, files);

const bytes = (text: string) => [...Buffer.from(text)];

test("attach with +, paste and drop: chips above the text, a refusal before Send, the agent reads them, and the thread shows them", async () => {
  const userData = await tempUserData();
  const project = await tempProject("version: 1\n");
  const bin = await standInClaude();
  const picked = await tempDir("featra-picked-");
  const promptLog = join(bin.dir, "prompts.log");
  await writeFile(join(picked.dir, "notes.md"), NOTES);
  await writeFile(join(picked.dir, "spec.pdf"), "%PDF-1.7\n%âã\n1 0 obj\n");
  await writeFile(join(picked.dir, "old.md"), "Not this one.\n");
  const { app, page } = await launch(userData.dir, {
    FEATRA_PROJECT_DIR: project.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    FEATRA_E2E_PROMPT_LOG: promptLog,
    [PATH_KEY]: bin.path,
  });
  try {
    await atReviewSize(app, page);
    await page.getByRole("button", { name: "New chat" }).click();
    await page
      .getByRole("dialog", { name: "New chat" })
      .getByRole("button", { name: /^Developer/ })
      .click();
    const form = page.locator("form.chat-composer");
    const box = form.locator(".composer-box");
    const chips = box.getByRole("list", { name: ATTACHMENT_COPY.attachments });
    const message = page.getByRole("textbox", { name: "Message" });

    // AC1: + is at the left inside the box and opens the system picker; the files picked are attached.
    const plus = box.locator('[data-slot="start"]').getByRole("button", { name: ATTACHMENT_COPY.attach });
    await queueFilePicks(app, ...["notes.md", "spec.pdf", "old.md"].map((f) => join(picked.dir, f)));
    await plus.click();
    expect(await fileDialogs(app)).toBe(1);
    await expect(chips.getByRole("listitem")).toHaveText(["notes.md", "spec.pdf", "old.md"]);

    // AC1: a pasted image, and files dropped on the composer, are attached too; a file Claude can't read is refused
    // with its reason, before Send, and isn't attached.
    await paste(page);
    await expect(chips.getByRole("listitem")).toHaveCount(4);
    await drop(page, [
      { name: "size.ts", bytes: bytes(SCRIPT) },
      { name: "tool.exe", bytes: [0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00] },
    ]);
    await expect(form.getByRole("alert")).toHaveText(ATTACHMENT_COPY.kind("tool.exe", "Claude Code"));
    await expect(chips.getByRole("listitem")).toHaveText(["notes.md", "spec.pdf", "old.md", "Pasted image", "size.ts"]);

    // AC2: each is a chip above the text, an image with its thumbnail; Remove takes one off.
    const image = chips.locator('[data-kind="image"]');
    await expect(image.locator("img")).toBeVisible();
    await expect(chips.locator('[data-kind="text"] [data-icon="file"]')).toHaveCount(3);
    const order = await box.evaluate((el) => [...el.children].map((c) => c.className || c.tagName.toLowerCase()));
    expect(order.indexOf("composer-files")).toBeLessThan(order.indexOf("textarea"));
    await chips.getByRole("button", { name: ATTACHMENT_COPY.remove("old.md") }).click();
    await expect(chips.getByRole("listitem")).toHaveText(["notes.md", "spec.pdf", "Pasted image", "size.ts"]);
    await message.fill("Here's the page and my notes.");
    await oneSet(page);
    await uxShot(page, "feat22-attach-composer", form);

    // AC3: on Send the agent gets the image as an image, and reads each other file at its path.
    await form.getByRole("button", { name: "Send", exact: true }).click();
    const log = page.getByRole("log", { name: "Chat" });
    await expect(log).toContainText("Got 1 images. Read notes.md, spec.pdf, size.ts.");
    await expect(chips).toHaveCount(0);
    await expect(form.getByRole("alert")).toHaveCount(0);
    const given = (await readFile(promptLog, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Given)
      .find((g) => g.read);
    expect(given?.text.startsWith("Here's the page and my notes.\n")).toBe(true);
    expect(given?.media).toEqual(["image/png"]);
    expect(given?.read).toEqual([
      { name: "notes.md", kind: "text", text: NOTES },
      { name: "spec.pdf", kind: "pdf", text: "%PDF-1.7" },
      { name: "size.ts", kind: "text", text: SCRIPT },
    ]);
    // The files are the app's own copies, never written into the project. The wide image went as a copy scaled down to
    // fit, saved beside it; the original is kept as pasted.
    const saved = await readdir(join(userData.dir, "attachments"), { recursive: true });
    expect(
      saved
        .filter((p) => p.endsWith("Pasted image"))
        .map((p) => p.split(/[\\/]/).length)
        .toSorted((a, b) => a - b),
    ).toEqual([2, 3]);
    expect((await readdir(join(userData.dir, "attachments"))).length).toBeGreaterThanOrEqual(4);
    const inProject = await readdir(project.dir, { recursive: true });
    for (const name of ["notes.md", "spec.pdf", "size.ts", "Pasted image"])
      expect(inProject.some((p) => p.endsWith(name))).toBe(false);

    // AC4: the sent message shows its files, its images on a row of their own above the others; its image opens
    // larger, and Escape closes it, back on the thumbnail.
    const sent = log.getByRole("list", { name: ATTACHMENT_COPY.attachments });
    const sentImages = log.getByRole("list", { name: ATTACHMENT_COPY.images });
    await expect(sent.getByRole("listitem")).toHaveText(["notes.md", "spec.pdf", "size.ts"]);
    const thumb = sentImages.getByRole("button", { name: ATTACHMENT_COPY.open("Pasted image") });
    await expect(thumb.locator("img")).toBeVisible();
    const [imagesRow, filesRow] = await Promise.all([sentImages.boundingBox(), sent.boundingBox()]);
    expect(imagesRow!.y + imagesRow!.height).toBeLessThanOrEqual(filesRow!.y);
    expect(Math.abs(imagesRow!.x + imagesRow!.width - (filesRow!.x + filesRow!.width))).toBeLessThan(1);
    // The files never size the bubble: its short text keeps to one line, as a message without files does.
    // (A locator in `has` is queried inside the outer one, so it names the list by its class, not from `log`.)
    const sentMessage = log.locator(".chat-user").filter({ has: page.locator(".chat-user-files") });
    const bubble = sentMessage.locator(".chat-msg.user");
    await expect(bubble).toContainText("Here's the page and my notes.");
    const lines = await bubble.evaluate((el) => {
      const tops = new Set<number>();
      const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top));
      }
      return tops.size;
    });
    expect(lines).toBe(1);
    await oneSet(page);
    await uxShot(page, "feat22-attach-thread", sentMessage);
    await thumb.click();
    const viewer = page.getByRole("dialog", { name: "Pasted image" });
    await expect(viewer.getByRole("img", { name: "Pasted image" })).toBeVisible();
    await uxShot(page, "feat22-attach-image");
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(thumb).toBeFocused();
    await app.close();
  } finally {
    await app.close().catch(() => {});
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
    await picked.dispose();
  }
});
