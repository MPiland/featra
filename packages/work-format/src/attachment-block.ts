/**
 * The attachments block (STORY-84, ADR 0058): what the agent is told of the files sent with a message, after the
 * user's text and apart from it. It names each file, its path in the app's attachments folder and whether it went as
 * an image; the agent reads every other one at its path with its own tools. JSON in a fence (as the annotations'
 * details block, ADR 0049), so a session's history reads it back as the thread showed it.
 */
import { ATTACHMENT_KINDS, type AttachmentKind } from "./attachment-files.ts";
import { fenced, takeFence } from "./annotation-details.ts";
import { ATTACHMENT_LIMITS, fileName } from "./attachments.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

/** A file sent with a message, as the thread shows it: its name, where Featra saved it, and its kind. */
export interface SentAttachment {
  name: string;
  path: string;
  kind: AttachmentKind;
}

/** A file in the attachments block: as sent, and whether it went to the agent as an image. */
export interface BlockAttachment extends SentAttachment {
  attached: boolean;
}

export const ATTACHMENTS_BLOCK_HEADER =
  "Files the user attached to this message. An image marked attached is in this message; read every other file at its path.";

const isPath = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= ATTACHMENT_LIMITS.path;

/** Sent attachments read from the socket or a saved chat; null when any isn't one. */
export function readSentAttachments(raw: unknown): SentAttachment[] | null {
  if (!Array.isArray(raw) || raw.length > ATTACHMENT_LIMITS.count) return null;
  const read: SentAttachment[] = [];
  for (const a of raw as unknown[]) {
    if (!isRecord(a) || !isPath(a.path) || typeof a.name !== "string" || !isOneOf(ATTACHMENT_KINDS, a.kind))
      return null;
    read.push({ name: a.name || fileName(a.path), path: a.path, kind: a.kind });
  }
  return read;
}

/** The block for a message's files, in the order they were attached. */
export function attachmentsBlock(files: readonly BlockAttachment[]): string {
  const listed = files.map(({ name, path, kind, attached }) => ({ name, path, kind, attached }));
  return `${ATTACHMENTS_BLOCK_HEADER}\n\n${fenced(JSON.stringify({ files: listed }, null, 2), "json")}`;
}

/** The files of an attachments block at the start of `text`, and the text after it; null for any other text. */
export function readAttachmentsBlock(text: string): { attachments: SentAttachment[]; rest: string } | null {
  if (!text.startsWith(`${ATTACHMENTS_BLOCK_HEADER}\n\n`)) return null;
  const fence = takeFence(text.slice(ATTACHMENTS_BLOCK_HEADER.length + 2));
  const files = fence && isRecord(fence.json) ? readSentAttachments(fence.json.files) : null;
  return fence && files ? { attachments: files, rest: fence.rest } : null;
}
