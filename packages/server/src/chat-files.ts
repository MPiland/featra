/**
 * The files the user attached to a message (STORY-84, ADR 0058), provider neutral. The window sends their paths; only
 * a file in the app's attachments folder is read, as the window is not trusted. Each is sniffed and checked against
 * what the chat's provider takes again here, whatever the composer checked. An image within the agent's image limits
 * goes as an image; every file is named in the attachments block, so the agent reads the rest at their paths.
 */
import { realpath } from "node:fs/promises";
import { basename } from "node:path";
import {
  ATTACHMENT_COPY,
  attachmentRefusal,
  imageSize,
  sniffKind,
  SNIFF_BYTES,
  type AttachmentKind,
  type AttachmentRules,
} from "@featra/work-format/attachment-files";
import { attachmentsBlock } from "@featra/work-format/attachment-block";
import { ChatError } from "./chat-error.ts";
import { attachmentsDir, headOf, IMAGE_READ_BYTES, openInside, pickImages, type OpenedFile } from "./chat-images.ts";
import type { ImageAttachment, ImageLimits } from "./provider.ts";

/** A file sent with a message: what it is, and its image when it is one whose size could be read. */
export interface SentFile {
  name: string;
  path: string;
  kind: AttachmentKind;
  bytes: number;
  /** Its image; `data` is set only when it goes to the agent as one. */
  image: ImageAttachment | null;
}

/** One opened file, sniffed and checked against `rules`; an image's bytes are read to size it. */
async function readOne(opened: OpenedFile, rules: AttachmentRules): Promise<{ file: SentFile; data: Buffer | null }> {
  const { real, bytes, file } = opened;
  const name = basename(real);
  const { kind, mime } = sniffKind(await headOf(file, SNIFF_BYTES));
  const refused = attachmentRefusal({ name, kind, bytes }, rules);
  if (refused) throw new ChatError(refused);
  const sent: SentFile = { name, path: real, kind, bytes, image: null };
  if (!mime || bytes > IMAGE_READ_BYTES) return { file: sent, data: null };
  const data = await file.readFile();
  const size = imageSize(data, mime);
  if (!size) return { file: sent, data: null };
  return { file: { ...sent, image: { name, path: real, mime, bytes, ...size, data: null } }, data };
}

/**
 * Reads the files the window sent with a message, in order. Refuses the message if any isn't one Featra saved, or
 * if the chat's provider doesn't take it (`rules`; none at all without them). The images an agent that `takes` them
 * will be given carry their bytes; the rest are read at their paths.
 */
export async function readFiles(
  dataDir: string | undefined,
  paths: readonly string[],
  rules: AttachmentRules | undefined,
  takes: ImageLimits | undefined,
): Promise<SentFile[]> {
  if (!paths.length) return [];
  if (!rules) throw new ChatError(ATTACHMENT_COPY.unsupported);
  let base: string;
  try {
    base = await realpath(attachmentsDir(dataDir));
  } catch {
    throw new ChatError(ATTACHMENT_COPY.outside);
  }
  const opened: OpenedFile[] = [];
  try {
    const read: { file: SentFile; data: Buffer | null }[] = [];
    for (const path of paths) {
      const one = await openInside(base, path, ATTACHMENT_COPY.outside);
      opened.push(one);
      read.push(await readOne(one, rules));
    }
    const images = read.flatMap(({ file, data }) => (file.image && data ? [{ file, image: file.image, data }] : []));
    const picked = pickImages(
      images.map((i) => i.image),
      takes,
    );
    images.forEach(({ file, image, data }, i) => {
      if (picked[i]) file.image = { ...image, data: data.toString("base64") };
    });
    return read.map((r) => r.file);
  } finally {
    await Promise.all(opened.map((o) => o.file.close()));
  }
}

/** The images of `files` that go to the agent as images, in order. */
export const attachedImages = (files: readonly SentFile[]): ImageAttachment[] =>
  files.flatMap((f) => (f.image?.data ? [f.image] : []));

/** The attachments block for `files`, naming which went as images; null without files. */
export function filesBlock(files: readonly SentFile[]): string | null {
  if (!files.length) return null;
  return attachmentsBlock(
    files.map(({ name, path, kind, image }) => ({ name, path, kind, attached: Boolean(image?.data) })),
  );
}
