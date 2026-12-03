/**
 * What the composer does with files the host saved (STORY-84, ADR 0058): each one the chat's provider takes is attached
 * after those already there; each it doesn't is refused before Send, with a short reason. The rules come from the
 * provider's adapter, and the server checks the files again at Send.
 */
import {
  ATTACHMENT_COPY,
  attachmentRefusal,
  type AttachedFile,
  type AttachmentRules,
} from "@featra/work-format/attachment-files";
import { ATTACHMENT_LIMITS } from "@featra/work-format/attachments";
import type { ComposerDraft, DraftFile } from "../../annotation-draft.ts";

/** The files `added` to `draft`'s: those its provider takes, attached in order, and why each other one isn't. */
export function attachFiles(
  draft: ComposerDraft,
  added: readonly AttachedFile[],
  rules: AttachmentRules,
): { draft: ComposerDraft; refused: string[] } {
  const files = [...(draft.files ?? [])];
  const refused: string[] = [];
  for (const file of added) {
    const why = file.failed ? ATTACHMENT_COPY.failed(file.name) : attachmentRefusal(file, rules);
    if (why) refused.push(why);
    else if (file.path === null) refused.push(ATTACHMENT_COPY.failed(file.name));
    else if (files.length >= ATTACHMENT_LIMITS.count) {
      const full = ATTACHMENT_COPY.count(ATTACHMENT_LIMITS.count);
      if (!refused.includes(full)) refused.push(full);
    } else files.push({ ...file, path: file.path });
  }
  return { draft: { ...draft, files }, refused };
}

/** `draft` without the file saved at `path`. */
export function withoutFile(draft: ComposerDraft, path: string): ComposerDraft {
  const files = (draft.files ?? []).filter((f) => f.path !== path);
  const { files: _gone, ...rest } = draft;
  return files.length ? { ...rest, files } : rest;
}

/** The paths of the draft's files, to send. */
export const sentFiles = (draft: ComposerDraft): string[] => (draft.files ?? []).map((f: DraftFile) => f.path);
