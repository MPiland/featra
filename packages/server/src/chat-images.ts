/**
 * Images sent with a user message (STORY-76, ADR 0049), provider neutral. The window sends their paths; only a PNG in
 * the app's attachments folder is read, as the window is not trusted. Each image goes to the agent when its adapter
 * takes images and the image is within its limits; any other is listed in the message by its file's path instead, so
 * the agent can still open it, and the user sees in the transcript what the agent was given.
 */
import { open, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, isAbsolute, join, relative } from "node:path";
import { ATTACHMENTS_DIR } from "@featra/work-format/attachments";
import { ChatError } from "./chat-error.ts";
import type { ImageAttachment, ProviderSession } from "./provider.ts";

/** The largest image read to send: anything larger is only listed by its path. */
export const IMAGE_READ_BYTES = 20_000_000;

export const IMAGE_MESSAGES = {
  outside: "An attached image isn't one Featra saved.",
  attached: (names: readonly string[]) => `Images attached, in order: ${names.join(", ")}`,
  listed: "Images saved to files:",
} as const;

/** The attachments folder the desktop writes into: in the data folder, or the temp folder without one. */
export const attachmentsDir = (dataDir: string | undefined) => join(dataDir ?? tmpdir(), ATTACHMENTS_DIR);

/** One image path from the window, read if it is a PNG file inside `base`; refused otherwise. */
async function readOne(base: string, path: string): Promise<ImageAttachment> {
  if (!isAbsolute(path) || extname(path).toLowerCase() !== ".png") throw new ChatError(IMAGE_MESSAGES.outside);
  let real: string;
  try {
    real = await realpath(path);
  } catch {
    throw new ChatError(IMAGE_MESSAGES.outside);
  }
  const rel = relative(base, real);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new ChatError(IMAGE_MESSAGES.outside);
  const file = await open(real, "r").catch(() => {
    throw new ChatError(IMAGE_MESSAGES.outside);
  });
  try {
    const stats = await file.stat();
    if (!stats.isFile()) throw new ChatError(IMAGE_MESSAGES.outside);
    const data = stats.size <= IMAGE_READ_BYTES ? (await file.readFile()).toString("base64") : null;
    return { name: basename(real), path: real, mime: "image/png", bytes: stats.size, data };
  } finally {
    await file.close();
  }
}

/** Reads the images the window sent with a message, in order; refuses the message if any isn't one Featra saved. */
export async function readAttachments(
  dataDir: string | undefined,
  paths: readonly string[],
): Promise<ImageAttachment[]> {
  if (!paths.length) return [];
  let base: string;
  try {
    base = await realpath(attachmentsDir(dataDir));
  } catch {
    throw new ChatError(IMAGE_MESSAGES.outside);
  }
  const images: ImageAttachment[] = [];
  for (const path of paths) images.push(await readOne(base, path));
  return images;
}

/**
 * Which images go to the agent and which are listed by path, and the text that says so after the user's own. The agent
 * takes up to its `maxCount`, each read and within its `maxBytes`; without the capability it takes none.
 */
export function imageMessage(
  text: string,
  images: readonly ImageAttachment[],
  takes: ProviderSession["images"],
): { text: string; attached: ImageAttachment[] } {
  if (!images.length) return { text, attached: [] };
  const attached: ImageAttachment[] = [];
  const listed: ImageAttachment[] = [];
  for (const image of images) {
    const fits = takes && image.data !== null && image.bytes <= takes.maxBytes && attached.length < takes.maxCount;
    (fits ? attached : listed).push(image);
  }
  const notes = [
    attached.length ? IMAGE_MESSAGES.attached(attached.map((i) => i.name)) : null,
    listed.length ? [IMAGE_MESSAGES.listed, ...listed.map((i) => `- ${i.name}: ${i.path}`)].join("\n") : null,
  ].filter((n) => n !== null);
  return { text: [text.trimEnd(), ...notes].join("\n\n"), attached };
}
