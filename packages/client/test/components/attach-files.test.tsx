/**
 * STORY-84 in the chat view, through the real App: + at the left inside the composer's box, paste and drop attach files
 * (AC1); each is a chip above the text (AC2); Send sends their saved paths (AC3, the client's part); the sent message
 * shows them, an image opening larger (AC4); and a file the provider can't take is refused with its reason before Send
 * (AC5). The host is faked at its edge (attach-fake.ts: the picker and the saving); what the desktop saves and what the
 * agent is given are proved in apps/desktop and packages/server.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ATTACHMENT_COPY, type AttachedFile, type AttachmentRules } from "@featra/work-format/attachment-files";
import { ATTACHMENT_LIMITS } from "@featra/work-format/attachments";
import { CHAT_COPY } from "../../src/chats.ts";
import { ATTACH_DIR, type AttachHost } from "../attach-fake.ts";
import { renderApp } from "../harness.tsx";

afterEach(cleanup);

/** What the fake chat's agent takes: images, PDFs and text, text only up to 1 KB, to prove a size refusal. */
const RULES: AttachmentRules = { agent: "Claude Code", kinds: { image: 5_000_000, pdf: 5_000_000, text: 1024 } };
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const png = (name = "shot.png") => new File([new Uint8Array(PNG)], name, { type: "image/png" });
const text = (name: string, size = 5) => new File(["a".repeat(size)], name, { type: "text/plain" });
const binary = (name: string) => new File([new Uint8Array([0x4d, 0x5a, 0x00, 0x01])], name);
const picked = (name: string, kind: AttachedFile["kind"] = "text"): AttachedFile => ({
  name,
  kind,
  bytes: 10,
  path: `${ATTACH_DIR}/picked/${name}`,
});

/** A chat in the app; `null` for a host that can't save files (a browser tab). */
async function chatting(attach: AttachHost | null = { rules: RULES }) {
  const app = renderApp(attach ? { attach } : {});
  await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
  const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
  await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
  const chat = await screen.findByRole("region", { name: "Developer" });
  await within(chat).findByRole("button", { name: /^Model:/ });
  const field = within(chat).getByRole<HTMLTextAreaElement>("textbox", { name: CHAT_COPY.composer });
  const box = field.closest<HTMLElement>(".composer-box")!;
  const form = field.closest("form")!;
  return { ...app, chat, field, box, form };
}

const chips = (box: HTMLElement) => within(box).queryByRole("list", { name: ATTACHMENT_COPY.attachments });
const chipNames = (box: HTMLElement) =>
  [...(chips(box)?.querySelectorAll(".file-chip-name") ?? [])].map((n) => n.textContent);
const paste = (field: HTMLElement, files: File[]) => fireEvent.paste(field, { clipboardData: { files } });
const drop = (form: HTMLElement, files: File[]) => fireEvent.drop(form, { dataTransfer: { files, types: ["Files"] } });

describe("AC1: + at the left inside the box opens the system picker; paste and drop attach too", () => {
  it("shows + in the box's left slot, an icon button with its name as its tooltip", async () => {
    const { box } = await chatting();
    const start = box.querySelector<HTMLElement>('[data-slot="start"]')!;
    const plus = within(start).getByRole("button", { name: ATTACHMENT_COPY.attach });
    expect(plus.getAttribute("data-tip")).toBe(ATTACHMENT_COPY.attach);
    expect(plus.getAttribute("data-variant")).toBe("ghost");
    expect(plus.textContent).toBe("");
  });

  it("opens the picker and attaches the files chosen; a cancelled picker attaches none", async () => {
    const { user, box, calls } = await chatting({
      rules: RULES,
      picks: [[picked("notes.md"), picked("spec.pdf", "pdf")], []],
    });
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.attach }));
    expect(calls).toContain("attach.pick");
    await waitFor(() => expect(chipNames(box)).toEqual(["notes.md", "spec.pdf"]));
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.attach }));
    expect(calls.filter((c) => c === "attach.pick")).toHaveLength(2);
    expect(chipNames(box)).toEqual(["notes.md", "spec.pdf"]);
  });

  it("attaches an image pasted into the text, and leaves a paste with no files to the text", async () => {
    const { field, box, calls } = await chatting();
    expect(paste(field, [png()])).toBe(false);
    await waitFor(() => expect(chipNames(box)).toEqual(["shot.png"]));
    expect(calls).toContain("attach.add:shot.png");
    expect(paste(field, [])).toBe(true);
    expect(calls.filter((c) => c.startsWith("attach.add"))).toHaveLength(1);
  });

  it("attaches files dropped on the composer, in order", async () => {
    const { form, box } = await chatting();
    expect(fireEvent.dragOver(form, { dataTransfer: { types: ["Files"], dropEffect: "none" } })).toBe(false);
    drop(form, [text("a.txt"), png("b.png")]);
    await waitFor(() => expect(chipNames(box)).toEqual(["a.txt", "b.png"]));
  });

  it("offers no + where the host can't save files, and leaves paste and drop alone", async () => {
    const { box, field, form, calls } = await chatting(null);
    expect(within(box).queryByRole("button", { name: ATTACHMENT_COPY.attach })).toBeNull();
    expect(paste(field, [png()])).toBe(true);
    expect(drop(form, [png()])).toBe(true);
    expect(calls.filter((c) => c.startsWith("attach."))).toEqual([]);
  });
});

describe("AC2: each attachment is a chip above the text: a thumbnail for an image, its name, and Remove", () => {
  it("lists the chips first in the box, then the text", async () => {
    const { field, box } = await chatting();
    paste(field, [png()]);
    await waitFor(() => expect(chips(box)).toBeTruthy());
    expect(box.firstElementChild).toBe(chips(box));
    expect(chips(box)?.nextElementSibling).toBe(field);
  });

  it("shows an image's thumbnail as saved, and a file icon for any other file", async () => {
    const { field, box } = await chatting();
    paste(field, [png(), text("log.txt")]);
    await waitFor(() => expect(chips(box)?.querySelector("img")).toBeTruthy());
    const [image, file] = within(chips(box)!).getAllByRole("listitem");
    expect(image?.querySelector("img")?.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(image?.getAttribute("data-kind")).toBe("image");
    expect(file?.querySelector('svg[data-icon="file"]')).toBeTruthy();
    expect(file?.querySelector("img")).toBeNull();
  });

  it("removes a file with its chip's Remove, and the list goes once it is empty", async () => {
    const { user, field, box } = await chatting();
    paste(field, [png(), text("log.txt")]);
    await waitFor(() => expect(chipNames(box)).toEqual(["shot.png", "log.txt"]));
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.remove("shot.png") }));
    expect(chipNames(box)).toEqual(["log.txt"]);
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.remove("log.txt") }));
    expect(chips(box)).toBeNull();
  });
});

describe("AC3: Send sends the attached files with the message", () => {
  it("turns Send on with files alone, sends their saved paths, and empties the box", async () => {
    const { user, field, box, calls } = await chatting();
    const send = () => within(box).getByRole<HTMLButtonElement>("button", { name: CHAT_COPY.send });
    expect(send().disabled).toBe(true);
    paste(field, [png(), text("log.txt")]);
    await waitFor(() => expect(send().disabled).toBe(false));
    await user.click(send());
    expect(calls).toContain("chat.send:chat-1:");
    expect(calls).toContain(
      `chat.send.attachments:chat-1:${JSON.stringify([`${ATTACH_DIR}/1/shot.png`, `${ATTACH_DIR}/2/log.txt`])}`,
    );
    expect(chips(box)).toBeNull();
  });

  it("puts the files back when the message is refused", async () => {
    const app = renderApp({ attach: { rules: RULES }, sendError: "The agent is busy." });
    await app.user.click(screen.getByRole("button", { name: CHAT_COPY.newChat }));
    const dialog = await screen.findByRole("dialog", { name: CHAT_COPY.newChat });
    await app.user.click(await within(dialog).findByRole("button", { name: /^Developer/ }));
    const chat = await screen.findByRole("region", { name: "Developer" });
    await within(chat).findByRole("button", { name: ATTACHMENT_COPY.attach });
    const field = within(chat).getByRole("textbox", { name: CHAT_COPY.composer });
    const box = field.closest<HTMLElement>(".composer-box")!;
    paste(field, [text("log.txt")]);
    await waitFor(() => expect(chipNames(box)).toEqual(["log.txt"]));
    await app.user.type(field, "see this{Enter}");
    expect(await within(chat).findByText("The agent is busy.")).toBeTruthy();
    expect(chipNames(box)).toEqual(["log.txt"]);
  });
});

describe("AC4: the sent message shows its attachments, and an image opens larger", () => {
  it("lists the files under the text, and opens an image in a dialog that Escape closes", async () => {
    const { user, field, chat } = await chatting();
    paste(field, [png(), text("log.txt")]);
    await waitFor(() => expect(within(chat).getAllByRole("listitem").length).toBeGreaterThan(1));
    await user.type(field, "look{Enter}");
    const sent = await within(chat).findByRole("list", { name: ATTACHMENT_COPY.attachments });
    expect(sent.closest(".chat-user")).toBeTruthy();
    expect(within(sent).getByText("log.txt")).toBeTruthy();
    const open = await within(sent).findByRole("button", { name: ATTACHMENT_COPY.open("shot.png") });
    await user.click(open);
    const viewer = screen.getByRole("dialog", { name: "shot.png" });
    expect(within(viewer).getByRole("img", { name: "shot.png" }).getAttribute("src")).toMatch(/^data:image\/png/);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "shot.png" })).toBeNull();
    expect(document.activeElement).toBe(open);
  });
});

describe("AC5: a file the provider can't take is refused with a short reason, before Send", () => {
  it("refuses a kind it can't read, and a file over its size, and attaches the rest", async () => {
    const { field, box, chat, calls } = await chatting();
    paste(field, [binary("tool.exe"), text("big.txt", 2048), text("ok.txt")]);
    await waitFor(() => expect(chipNames(box)).toEqual(["ok.txt"]));
    const alerts = within(chat)
      .getAllByRole("alert")
      .map((a) => a.textContent);
    expect(alerts).toEqual([
      ATTACHMENT_COPY.kind("tool.exe", RULES.agent),
      ATTACHMENT_COPY.size("big.txt", 1024, RULES.agent),
    ]);
    expect(calls.some((c) => c.startsWith("chat.send"))).toBe(false);
  });

  it("says when the host couldn't save a file", async () => {
    const { user, box, chat } = await chatting({
      rules: RULES,
      picks: [[{ name: "gone.txt", kind: "other", bytes: 0, path: null, failed: true }]],
    });
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.attach }));
    expect(await within(chat).findByRole("alert")).toHaveProperty("textContent", ATTACHMENT_COPY.failed("gone.txt"));
    expect(chips(box)).toBeNull();
  });

  it("takes no more files than a message carries", async () => {
    const many = Array.from({ length: ATTACHMENT_LIMITS.count + 1 }, (_, i) => picked(`f${String(i)}.txt`));
    const { user, box, chat } = await chatting({ rules: RULES, picks: [many] });
    await user.click(within(box).getByRole("button", { name: ATTACHMENT_COPY.attach }));
    await waitFor(() => expect(chipNames(box)).toHaveLength(ATTACHMENT_LIMITS.count));
    expect(within(chat).getByRole("alert").textContent).toBe(ATTACHMENT_COPY.count(ATTACHMENT_LIMITS.count));
  });
});
