/**
 * The screenshots of the annotations sent with a user message (STORY-76, ADR 0049), provider neutral. The window sends
 * their paths; only a PNG in the app's attachments folder is read, as the window is not trusted. Each goes to the agent
 * when its adapter takes images and the image is within its limits; the details block after the user's text names every
 * one by its file's path and whether it was attached, so the agent can still open one that wasn't.
 */
import { mkdirSync, realpathSync } from "node:fs";
import { open, realpath, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, isAbsolute, join, relative } from "node:path";
import { detailsBlock, forAgent } from "@featra/work-format/annotation-details";
import { summaryOf, type AnnotationSummary, type SentAnnotation } from "@featra/work-format/annotations";
import { imageSize, sniffKind, SNIFF_BYTES } from "@featra/work-format/attachment-files";
import { ATTACHMENTS_DIR } from "@featra/work-format/attachments";
import { ChatError } from "./chat-error.ts";
import type { ImageAttachment, ImageLimits } from "./provider.ts";

/** The largest image read to send, whatever an agent takes: anything larger is only listed by its path. */
export const IMAGE_READ_BYTES = 20_000_000;

export const IMAGE_MESSAGES = {
  outside: "An attached image isn't one Featra saved.",
} as const;

/** The attachments folder the desktop writes into: in the data folder, or the temp folder without one. */
export const attachmentsDir = (dataDir: string | undefined) => join(dataDir ?? tmpdir(), ATTACHMENTS_DIR);

/**
 * The attachments folder, made, by its real path: the folder every agent may read (STORY-84). A message names its
 * files by their real paths, so the folder is named the same way (a temp folder can be an 8.3 name on Windows, and
 * /var is /private/var on macOS). Its plain path, logged, when it can't be made.
 */
export function readableAttachments(dataDir: string | undefined, log: (message: string) => void): string {
  const dir = attachmentsDir(dataDir);
  try {
    mkdirSync(dir, { recursive: true });
    return realpathSync.native(dir);
  } catch (err) {
    log(`The attachments folder couldn't be made: ${String(err)}`);
    return dir;
  }
}

/** A PNG's signature, then its IHDR chunk's length and type: its width and height follow, at bytes 16 and 20. */
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

/** A file opened to send: what it is, and the handle its bytes are read through if it goes to the agent. */
interface Opened {
  image: ImageAttachment;
  file: FileHandle;
}

/** A file the window named, opened: its real path, its size, and the handle its bytes are read through. */
export interface OpenedFile {
  real: string;
  bytes: number;
  file: FileHandle;
}

/** One path from the window, opened if it is a file inside `base`; refused with `outside` otherwise. */
export async function openInside(base: string, path: string, outside: string): Promise<OpenedFile> {
  if (!isAbsolute(path)) throw new ChatError(outside);
  let real: string;
  try {
    real = await realpath(path);
  } catch {
    throw new ChatError(outside);
  }
  const rel = relative(base, real);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new ChatError(outside);
  const file = await open(real, "r").catch(() => {
    throw new ChatError(outside);
  });
  try {
    const stats = await file.stat();
    if (!stats.isFile()) throw new ChatError(outside);
    return { real, bytes: stats.size, file };
  } catch (err) {
    await file.close();
    throw err;
  }
}

/** The first bytes of an opened file, up to `length`. */
export async function headOf(file: FileHandle, length: number): Promise<Buffer> {
  const head = Buffer.alloc(length);
  const { bytesRead } = await file.read(head, 0, length, 0);
  return head.subarray(0, bytesRead);
}

/** One screenshot path from the window, opened and its size read if it is a PNG file inside `base`; refused otherwise. */
async function openOne(base: string, path: string): Promise<Opened> {
  if (extname(path).toLowerCase() !== ".png") throw new ChatError(IMAGE_MESSAGES.outside);
  const { real, bytes, file } = await openInside(base, path, IMAGE_MESSAGES.outside);
  try {
    const head = await headOf(file, 24);
    const sized = head.length === 24 && head.subarray(0, PNG_HEAD.length).equals(PNG_HEAD);
    const image: ImageAttachment = {
      name: basename(real),
      path: real,
      mime: "image/png",
      bytes,
      width: sized ? head.readUInt32BE(16) : null,
      height: sized ? head.readUInt32BE(20) : null,
      data: null,
    };
    return { image, file };
  } catch (err) {
    await file.close();
    throw err;
  }
}
/**
 * Whether each image, in order, goes to an agent that `takes` them: one within its bytes and sides (an image whose size
 * isn't known is not), while the count and the total bytes of those before it allow. Without the capability, none.
 * One that isn't `ready` is passed over without counting.
 */
export function pickImages<T extends Pick<ImageAttachment, "bytes" | "width" | "height">>(
  images: readonly T[],
  takes: ImageLimits | undefined,
  ready: (image: T) => boolean = () => true,
): boolean[] {
  let count = 0;
  let total = 0;
  return images.map((image) => {
    const { bytes, width, height } = image;
    const fits =
      takes !== undefined &&
      ready(image) &&
      width !== null &&
      height !== null &&
      Math.max(width, height) <= takes.maxSide &&
      bytes <= Math.min(takes.maxBytes, IMAGE_READ_BYTES) &&
      count < takes.maxCount &&
      total + bytes <= takes.maxTotalBytes;
    if (fits) {
      count += 1;
      total += bytes;
    }
    return fits;
  });
}

/**
 * Reads the images the window sent with a message, in order; refuses the message if any isn't one Featra saved. Only
 * the bytes of those an agent that `takes` them will be given are read; the rest are listed by path.
 */
export async function readAttachments(
  dataDir: string | undefined,
  paths: readonly string[],
  takes?: ImageLimits,
): Promise<ImageAttachment[]> {
  if (!paths.length) return [];
  let base: string;
  try {
    base = await realpath(attachmentsDir(dataDir));
  } catch {
    throw new ChatError(IMAGE_MESSAGES.outside);
  }
  const opened: Opened[] = [];
  try {
    for (const path of paths) opened.push(await openOne(base, path));
    const picked = pickImages(
      opened.map((o) => o.image),
      takes,
    );
    return await Promise.all(
      opened.map(async ({ image, file }, i) =>
        picked[i] ? { ...image, data: (await file.readFile()).toString("base64") } : image,
      ),
    );
  } finally {
    await Promise.all(opened.map((o) => o.file.close()));
  }
}

/** A message's annotations as the agent is given them: the screenshots it takes, and the details block. */
export interface AnnotationMessage {
  attached: ImageAttachment[];
  details: string | null;
  /** What the thread shows of them: the same the details block reads back as from the session's history. */
  summaries: AnnotationSummary[];
}

/**
 * The screenshots of a message's annotations that go to the agent, and the details block after the user's text, which
 * names every screenshot by its file and path and says whether it was attached. `images` are the screenshots read, in
 * the order of the annotations that have one. The agent takes those `pickImages` picks for it; without the capability,
 * none, and the block names them all by path.
 */
export function annotationMessage(
  annotations: readonly SentAnnotation[],
  images: readonly ImageAttachment[],
  takes: ImageLimits | undefined,
): AnnotationMessage {
  if (!annotations.length) return { attached: [], details: null, summaries: [] };
  const picked = pickImages(images, takes, (image) => image.data !== null);
  let next = 0;
  const entries = annotations.map((annotation) => {
    if (annotation.screenshot === null) return { annotation, screenshot: null };
    const i = next++;
    const image = images[i];
    return {
      annotation,
      screenshot: image ? { file: image.name, path: image.path, attached: picked[i] === true } : null,
    };
  });
  return {
    attached: images.filter((_, i) => picked[i]),
    details: detailsBlock(entries),
    summaries: entries.map((e) => summaryOf({ ...forAgent(e.annotation), screenshot: e.screenshot?.path ?? null })),
  };
}

/** The most `readImage` reads: the thread's thumbnail of a screenshot Featra saved. */
export const THUMBNAIL_READ_BYTES = IMAGE_READ_BYTES;

/**
 * An image Featra saved, as a data URL for the thread or the composer to show (STORY-76, STORY-84): a screenshot or an
 * attached image of a type a message carries. Null for any path that isn't such an image inside the attachments
 * folder, a file gone, or one too large.
 */
export async function readImage(dataDir: string | undefined, path: string): Promise<string | null> {
  let opened: OpenedFile;
  try {
    opened = await openInside(await realpath(attachmentsDir(dataDir)), path, IMAGE_MESSAGES.outside);
  } catch {
    return null;
  }
  try {
    if (opened.bytes > THUMBNAIL_READ_BYTES) return null;
    const bytes = await opened.file.readFile();
    const { mime } = sniffKind(bytes.subarray(0, SNIFF_BYTES));
    if (!mime || !imageSize(bytes, mime)) return null;
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  } finally {
    await opened.file.close();
  }
}

/** What `takes` leaves for more images once `used` are carried: annotations' screenshots go after attached images. */
export function leftAfter(takes: ImageLimits | undefined, used: readonly ImageAttachment[]): ImageLimits | undefined {
  if (!takes || used.length === 0) return takes;
  const bytes = used.reduce((sum, image) => sum + image.bytes, 0);
  return { ...takes, maxCount: takes.maxCount - used.length, maxTotalBytes: takes.maxTotalBytes - bytes };
}
