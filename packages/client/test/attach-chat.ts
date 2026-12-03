/**
 * The chat view as STORY-84's tests drive it: a chat in the real App, with the host's attaching faked at its edge
 * (attach-fake.ts), and the files a test pastes, drops or picks.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { ATTACHMENT_COPY, type AttachedFile, type AttachmentRules } from "@featra/work-format/attachment-files";
import { CHAT_COPY } from "../src/chats.ts";
import { ATTACH_DIR, type AttachHost } from "./attach-fake.ts";
import { renderApp } from "./harness.tsx";
/** What the fake chat's agent takes: images, PDFs and text, text only up to 1 KB, to prove a size refusal. */
export const RULES: AttachmentRules = { agent: "Claude Code", kinds: { image: 5_000_000, pdf: 5_000_000, text: 1024 } };
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
export const png = (name = "shot.png") => new File([new Uint8Array(PNG)], name, { type: "image/png" });
export const text = (name: string, size = 5) => new File(["a".repeat(size)], name, { type: "text/plain" });
export const binary = (name: string) => new File([new Uint8Array([0x4d, 0x5a, 0x00, 0x01])], name);
export const picked = (name: string, kind: AttachedFile["kind"] = "text"): AttachedFile => ({
  name,
  kind,
  bytes: 10,
  path: `${ATTACH_DIR}/picked/${name}`,
});

/** A chat in the app; `null` for a host that can't save files (a browser tab). */
export async function chatting(attach: AttachHost | null = { rules: RULES }) {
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

export const chips = (box: HTMLElement) => within(box).queryByRole("list", { name: ATTACHMENT_COPY.attachments });
export const chipNames = (box: HTMLElement) =>
  [...(chips(box)?.querySelectorAll(".file-chip-name") ?? [])].map((n) => n.textContent);
export const paste = (field: HTMLElement, files: File[]) => fireEvent.paste(field, { clipboardData: { files } });
export const drop = (form: HTMLElement, files: File[]) =>
  fireEvent.drop(form, { dataTransfer: { files, types: ["Files"] } });
