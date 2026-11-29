/**
 * The screenshots of the annotations sent with a user message (STORY-76, ADR 0049), provider neutral. The window sends
 * their paths; only a PNG in the app's attachments folder is read, as the window is not trusted. Each goes to the agent
 * when its adapter takes images and the image is within its limits; the details block after the user's text names every
 * one by its file's path and whether it was attached, so the agent can still open one that wasn't.
 */
import { open, realpath, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, isAbsolute, join, relative } from "node:path";
import { detailsBlock, forAgent } from "@featra/work-format/annotation-details";
import { summaryOf, type AnnotationSummary, type SentAnnotation } from "@featra/work-format/annotations";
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

/** A PNG's signature, then its IHDR chunk's length and type: its width and height follow, at bytes 16 and 20. */
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

/** A file opened to send: what it is, and the handle its bytes are read through if it goes to the agent. */
interface Opened {
  image: ImageAttachment;
  file: FileHandle;
}

/** One image path from the window, opened and its size read if it is a PNG file inside `base`; refused otherwise. */
async function openOne(base: string, path: string): Promise<Opened> {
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
    const head = Buffer.alloc(24);
    const { bytesRead } = await file.read(head, 0, head.length, 0);
    const sized = bytesRead === head.length && head.subarray(0, PNG_HEAD.length).equals(PNG_HEAD);
    const image: ImageAttachment = {
      name: basename(real),
      path: real,
      mime: "image/png",
      bytes: stats.size,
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
 * A screenshot Featra saved, as a PNG data URL for the thread's thumbnail (STORY-76); null for any path that isn't a
 * PNG inside the attachments folder, a file gone, or one too large.
 */
export async function readImage(dataDir: string | undefined, path: string): Promise<string | null> {
  let opened: Opened;
  try {
    opened = await openOne(await realpath(attachmentsDir(dataDir)), path);
  } catch {
    return null;
  }
  try {
    if (opened.image.width === null || opened.image.bytes > THUMBNAIL_READ_BYTES) return null;
    return `data:image/png;base64,${(await opened.file.readFile()).toString("base64")}`;
  } catch {
    return null;
  } finally {
    await opened.file.close();
  }
}
