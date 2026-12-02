/**
 * Files the user attaches in the composer (STORY-84, ADR 0058), saved for Send: each into a folder of its own in the
 * data folder's attachments, under its own name, so the message sends it by path and the agent reads it there. Never
 * into the project. A file larger than Featra keeps, or of a kind no provider reads, is not saved: the composer refuses
 * it with its provider's reason. An image larger than the chat's agent takes as an image also gets a copy scaled down
 * to fit, beside it in `scaled/`, which is what the agent is sent; the original is what the thread shows. Folders older
 * than a week are swept as for screenshots (ADR 0049), once for each batch saved.
 */
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import {
  safeFileName,
  savable,
  sniffKind,
  SNIFF_BYTES,
  type AttachedFile,
  type AttachmentKind,
} from "@featra/work-format/attachment-files";
import { ATTACHMENT_LIMITS, ATTACHMENTS_DIR } from "@featra/work-format/attachments";
import { SCALED_DIR, type ImageFit } from "@featra/work-format/image-fit";
import { isRecord } from "@featra/work-format/guards";
import type { AttachRequest } from "@featra/client/bridge";
import { sweepAttachments } from "./annotation-files.ts";
import { shrinkImage, type ImageCodec } from "./image-shrink.ts";

export type { AttachRequest };

/** A request from the window that isn't one: refused on its own, by its name when it has one. */
export interface BadRequest {
  name: string;
  bad: string;
}

/** The name a bad request is refused under when it gives none. */
const UNNAMED = "file";

/** One request from the window, checked: the window is not trusted. */
function readOne(r: unknown): AttachRequest | BadRequest {
  if (!isRecord(r)) return { name: UNNAMED, bad: "not a request" };
  const { name, path, data, bytes, head } = r;
  if (typeof name !== "string" || name.length > ATTACHMENT_LIMITS.path) return { name: UNNAMED, bad: "bad name" };
  if (typeof path === "string" && isAbsolute(path) && path.length <= ATTACHMENT_LIMITS.path) return { name, path };
  if (data instanceof Uint8Array) return { name, data };
  if (typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0 && head instanceof Uint8Array)
    return { name, bytes, head: head.subarray(0, SNIFF_BYTES) };
  return { name, bad: "no path, bytes or size" };
}

/** The window's requests, each checked on its own; null when they aren't a list of at most the files a message takes. */
export function readAttachRequests(raw: unknown): (AttachRequest | BadRequest)[] | null {
  if (!Array.isArray(raw) || raw.length > ATTACHMENT_LIMITS.count) return null;
  return (raw as unknown[]).map(readOne);
}

/** How an image too large for the chat's agent is scaled down: to the agent's fit, by the platform's codec. */
export interface Shrink {
  fit: ImageFit;
  codec: ImageCodec;
}

/** Saves `bytes`' copy scaled down to fit in `folder`'s `scaled/`, when it is an image larger than the fit. */
async function saveScaled(folder: string, name: string, bytes: Buffer, shrink: Shrink | null) {
  const scaled = shrink ? shrinkImage(bytes, shrink.fit, shrink.codec) : null;
  if (!scaled) return;
  await mkdir(join(folder, SCALED_DIR), { recursive: true });
  await writeFile(join(folder, SCALED_DIR, name), scaled);
}

/** Saving one batch: into `base`, a new folder for each file. */
interface Batch {
  base: string;
  shrink: Shrink | null;
}

async function folderFor(batch: Batch): Promise<string> {
  const folder = join(batch.base, randomUUID());
  await mkdir(folder, { recursive: true });
  return folder;
}

/** Saves the file at `source`, unless no provider would take it. Only a regular file is opened. */
async function saveFrom(batch: Batch, name: string, source: string): Promise<AttachedFile> {
  const stats = await stat(source);
  if (!stats.isFile()) throw new Error(`Not a file: ${source}`);
  const file = await open(source, "r");
  let kind: AttachmentKind;
  const bytes = stats.size;
  try {
    const head = Buffer.alloc(Math.min(SNIFF_BYTES, bytes));
    await file.read(head, 0, head.length, 0);
    kind = sniffKind(head).kind;
  } finally {
    await file.close();
  }
  if (!savable(kind, bytes)) return { name, kind, bytes, path: null };
  const folder = await folderFor(batch);
  const path = join(folder, name);
  await copyFile(source, path);
  if (kind === "image" && batch.shrink) await saveScaled(folder, name, await readFile(path), batch.shrink);
  return { name, kind, bytes, path };
}

/** Saves pasted bytes, unless no provider would take them. */
async function saveBytes(batch: Batch, name: string, data: Uint8Array): Promise<AttachedFile> {
  const { kind } = sniffKind(data.subarray(0, SNIFF_BYTES));
  if (!savable(kind, data.length)) return { name, kind, bytes: data.length, path: null };
  const folder = await folderFor(batch);
  const path = join(folder, name);
  await writeFile(path, data);
  if (kind === "image") await saveScaled(folder, name, Buffer.from(data), batch.shrink);
  return { name, kind, bytes: data.length, path };
}

/**
 * Saves what the window asks to attach, in order. One that can't be read or saved, or isn't a request, comes back
 * `failed`, so the composer says so and keeps the rest; one only sized is larger than Featra keeps, so it comes back
 * unsaved. Images larger than `shrink`'s fit also get their scaled copy.
 */
export async function saveAttachments(
  dataDir: string,
  requests: readonly (AttachRequest | BadRequest)[],
  now: number,
  log: (message: string) => void,
  shrink: Shrink | null = null,
): Promise<AttachedFile[]> {
  const batch: Batch = { base: join(dataDir, ATTACHMENTS_DIR), shrink };
  await sweepAttachments(batch.base, now);
  const saved: AttachedFile[] = [];
  for (const r of requests) {
    const name = safeFileName(r.name);
    try {
      if ("bad" in r) throw new Error(`Not a file to attach (${r.bad})`);
      if ("path" in r) saved.push(await saveFrom(batch, name, r.path));
      else if ("data" in r) saved.push(await saveBytes(batch, name, r.data));
      else saved.push({ name, kind: sniffKind(r.head).kind, bytes: r.bytes, path: null });
    } catch (err) {
      log(`Can't attach ${name}: ${String(err)}`);
      saved.push({ name, kind: "other", bytes: 0, path: null, failed: true });
    }
  }
  return saved;
}
