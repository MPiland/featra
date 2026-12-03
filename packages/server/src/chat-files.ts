/**
 * The files the user attached to a message (STORY-84, ADR 0058), provider neutral. The window sends their paths; only
 * a file in the app's attachments folder is read, as the window is not trusted. Each is sniffed and checked against
 * what the chat's provider takes again here, whatever the composer checked. An image within the agent's image limits
 * goes as an image, or the copy the desktop scaled down to fit them when it is larger; every file is named in the
 * attachments block, so the agent reads the rest at their paths. Only the start of an image is read to size it, and
 * only the images that go are read whole, so a message's memory stays within what its agent takes.
 */
import { lstat, realpath, utimes } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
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
import { SCALED_DIR } from "@featra/work-format/image-fit";
import { ChatError } from "./chat-error.ts";
import { attachmentsDir, headOf, IMAGE_READ_BYTES, openInside, pickImages, type OpenedFile } from "./chat-images.ts";
import type { ImageAttachment, ImageLimits } from "./provider.ts";

/** How much of an image's start is read for its size: enough to pass a photo's metadata to its frame header. */
export const IMAGE_HEAD_BYTES = 256 * 1024;

/** A file sent with a message: what it is, and the image that goes for it, when one does. */
export interface SentFile {
  name: string;
  path: string;
  kind: AttachmentKind;
  bytes: number;
  /** The image the agent is given for it, with its bytes: itself or its scaled copy; null when none goes. */
  image: ImageAttachment | null;
}

/** An image that may go to the agent, and the file its bytes are read from: the attached file or its scaled copy. */
interface Candidate {
  file: SentFile;
  image: ImageAttachment;
  from: OpenedFile;
}

/** An opened image's type and size, from its start alone; null when it isn't an image whose size that holds. */
async function sizeOf(opened: OpenedFile) {
  const head = await headOf(opened.file, Math.min(opened.bytes, IMAGE_HEAD_BYTES));
  const { mime } = sniffKind(head.subarray(0, SNIFF_BYTES));
  const size = mime ? imageSize(head, mime) : null;
  return mime && size ? { mime, ...size } : null;
}

/** Whether an image goes as it is: within the agent's sides and bytes, and Featra's own read bound. */
const fits = (image: { bytes: number; width: number; height: number }, takes: ImageLimits) =>
  Math.max(image.width, image.height) <= takes.maxSide && image.bytes <= Math.min(takes.maxBytes, IMAGE_READ_BYTES);

/** Reads the files the window sent, in order, with the folders they were saved in; refuses a file gone or not Featra's. */
class SentFiles {
  readonly opened: OpenedFile[] = [];
  private readonly base: string;
  private readonly dataDir: string | undefined;
  constructor(base: string, dataDir: string | undefined) {
    this.base = base;
    this.dataDir = dataDir;
  }

  /** One path from the window, opened; refused as gone when it was in the attachments folder but is no more. */
  async open(path: string): Promise<OpenedFile> {
    try {
      const one = await openInside(this.base, path, ATTACHMENT_COPY.outside);
      this.opened.push(one);
      return one;
    } catch (err) {
      if (await this.gone(path)) throw new ChatError(ATTACHMENT_COPY.gone(basename(path)));
      throw err;
    }
  }

  private async gone(path: string): Promise<boolean> {
    if (!isAbsolute(path)) return false;
    const inside = [this.base, attachmentsDir(this.dataDir)].some((dir) => {
      const rel = relative(dir, path);
      return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
    });
    return (
      inside &&
      (await lstat(path).then(
        () => false,
        () => true,
      ))
    );
  }

  /** The scaled copy the desktop saved beside an image, opened; null when it has none. */
  async scaledCopy(real: string): Promise<OpenedFile | null> {
    return this.open(join(dirname(real), SCALED_DIR, basename(real))).catch(() => null);
  }

  async close() {
    await Promise.all(this.opened.map((o) => o.file.close()));
  }
}

/** One opened file, sniffed and checked against `rules`; for an agent that `takes` images, the image that may go. */
async function readOne(
  files: SentFiles,
  opened: OpenedFile,
  rules: AttachmentRules,
  takes: ImageLimits | undefined,
): Promise<Candidate | SentFile> {
  const { real, bytes } = opened;
  const name = basename(real);
  const { kind, mime } = sniffKind(await headOf(opened.file, SNIFF_BYTES));
  const refused = attachmentRefusal({ name, kind, bytes }, rules);
  if (refused) throw new ChatError(refused);
  const sent: SentFile = { name, path: real, kind, bytes, image: null };
  if (!mime || !takes) return sent;
  const own = await sizeOf(opened);
  const from = own && fits({ bytes, ...own }, takes) ? opened : await files.scaledCopy(real);
  const size = from === opened ? own : from && (await sizeOf(from));
  if (!from || !size || !fits({ bytes: from.bytes, ...size }, takes)) return sent;
  const image: ImageAttachment = { name, path: real, bytes: from.bytes, ...size, data: null };
  return { file: sent, image, from };
}

/**
 * Reads the files the window sent with a message, in order. Refuses the message if any isn't one Featra saved, is no
 * longer there, or isn't one the chat's provider takes (`rules`; none at all without them). Each file's folder is
 * marked as used, so the sweep of week-old attachments spares it. The images an agent that `takes` them will be given
 * carry their bytes; the rest are read at their paths.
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
  const files = new SentFiles(base, dataDir);
  try {
    const read: (Candidate | SentFile)[] = [];
    for (const path of paths) read.push(await readOne(files, await files.open(path), rules, takes));
    const sent = read.map((r) => ("from" in r ? r.file : r));
    const now = new Date();
    await Promise.all(sent.map((f) => utimes(dirname(f.path), now, now).catch(() => {})));
    const candidates = read.filter((r): r is Candidate => "from" in r);
    const picked = pickImages(
      candidates.map((c) => c.image),
      takes,
    );
    for (const [i, c] of candidates.entries()) {
      if (picked[i]) c.file.image = { ...c.image, data: (await c.from.file.readFile()).toString("base64") };
    }
    return sent;
  } finally {
    await files.close();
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
