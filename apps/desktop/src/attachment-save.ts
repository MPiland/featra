/**
 * Files the user attaches in the composer (STORY-84, ADR 0058), saved for Send: each into a folder of its own in the
 * data folder's attachments, under its own name, so the message sends it by path and the agent reads it there. Never
 * into the project. A file larger than any provider takes, or of a kind none reads, is not saved: the composer refuses
 * it with its provider's reason. Folders older than a week are swept as for screenshots (ADR 0049).
 */
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, open, writeFile } from "node:fs/promises";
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
import { isRecord } from "@featra/work-format/guards";
import type { AttachRequest } from "@featra/client/bridge";
import { sweepAttachments } from "./annotation-files.ts";

export type { AttachRequest };

/** The window's requests, checked: the window is not trusted. Null when they aren't requests. */
export function readAttachRequests(raw: unknown): AttachRequest[] | null {
  if (!Array.isArray(raw) || raw.length > ATTACHMENT_LIMITS.count) return null;
  const read: AttachRequest[] = [];
  for (const r of raw as unknown[]) {
    if (!isRecord(r)) return null;
    const { name, path, data, bytes, head } = r;
    if (typeof name !== "string" || name.length > ATTACHMENT_LIMITS.path) return null;
    if (typeof path === "string" && isAbsolute(path) && path.length <= ATTACHMENT_LIMITS.path)
      read.push({ name, path });
    else if (data instanceof Uint8Array) read.push({ name, data });
    else if (typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0 && head instanceof Uint8Array)
      read.push({ name, bytes, head: head.subarray(0, SNIFF_BYTES) });
    else return null;
  }
  return read;
}

/** A new folder for one file in `dataDir`'s attachments, the old ones swept first. */
async function folderFor(dataDir: string, now: number): Promise<string> {
  const base = join(dataDir, ATTACHMENTS_DIR);
  await sweepAttachments(base, now);
  const folder = join(base, randomUUID());
  await mkdir(folder, { recursive: true });
  return folder;
}

/** Saves the file at `source`, unless no provider would take it. */
async function saveFrom(dataDir: string, name: string, source: string, now: number): Promise<AttachedFile> {
  const file = await open(source, "r");
  let kind: AttachmentKind;
  let bytes: number;
  try {
    const stats = await file.stat();
    if (!stats.isFile()) throw new Error(`Not a file: ${source}`);
    bytes = stats.size;
    const head = Buffer.alloc(Math.min(SNIFF_BYTES, bytes));
    await file.read(head, 0, head.length, 0);
    kind = sniffKind(head).kind;
  } finally {
    await file.close();
  }
  if (!savable(kind, bytes)) return { name, kind, bytes, path: null };
  const path = join(await folderFor(dataDir, now), name);
  await copyFile(source, path);
  return { name, kind, bytes, path };
}

/** Saves pasted bytes, unless no provider would take them. */
async function saveBytes(dataDir: string, name: string, data: Uint8Array, now: number): Promise<AttachedFile> {
  const { kind } = sniffKind(data.subarray(0, SNIFF_BYTES));
  if (!savable(kind, data.length)) return { name, kind, bytes: data.length, path: null };
  const path = join(await folderFor(dataDir, now), name);
  await writeFile(path, data);
  return { name, kind, bytes: data.length, path };
}

/**
 * Saves what the window asks to attach, in order. One that can't be read or saved comes back `failed`, so the
 * composer says so; one only sized is larger than any provider takes, so it comes back unsaved.
 */
export async function saveAttachments(
  dataDir: string,
  requests: readonly AttachRequest[],
  now: number,
  log: (message: string) => void,
): Promise<AttachedFile[]> {
  const saved: AttachedFile[] = [];
  for (const r of requests) {
    const name = safeFileName(r.name);
    try {
      if ("path" in r) saved.push(await saveFrom(dataDir, name, r.path, now));
      else if ("data" in r) saved.push(await saveBytes(dataDir, name, r.data, now));
      else saved.push({ name, kind: sniffKind(r.head).kind, bytes: r.bytes, path: null });
    } catch (err) {
      log(`Can't attach a file: ${String(err)}`);
      saved.push({ name, kind: "other", bytes: 0, path: null, failed: true });
    }
  }
  return saved;
}
