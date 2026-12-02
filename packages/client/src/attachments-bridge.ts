/**
 * Attaching files in the composer (STORY-84, ADR 0058): the host saves each one into the app's attachments folder
 * and says what it is, so the composer shows a chip and checks it against what the chat's provider takes before Send.
 * Electron's preload implements it; a browser tab has none, so its composer offers no attach.
 */
import { FEATRA_FILE_MAX_BYTES, SNIFF_BYTES, type AttachedFile } from "@featra/work-format/attachment-files";
import type { ImageFit } from "@featra/work-format/image-fit";

export type { AttachedFile };

export interface AttachmentsBridge {
  /**
   * Opens the system file picker and saves the files chosen; none when it is closed. An image larger than `fit`, the
   * most the chat's agent takes as an image, is also saved scaled down to it (ADR 0058).
   */
  pick: (fit?: ImageFit) => Promise<AttachedFile[]>;
  /** Saves files pasted or dropped on the composer, as `pick` does. */
  add: (files: readonly File[], fit?: ImageFit) => Promise<AttachedFile[]>;
}

/** IPC channel names shared by preload and main. */
export const ATTACHMENTS_IPC = {
  attachmentsPick: "attachments:pick",
  attachmentsAdd: "attachments:add",
} as const;
/** One file the window asks the host to save: by its path on disk, by its bytes, or, too large, by its size and start. */
export type AttachRequest =
  | { name: string; path: string }
  | { name: string; data: Uint8Array }
  | { name: string; bytes: number; head: Uint8Array };

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/**
 * What the host is asked to save for files pasted or dropped: each by its path when it has one on disk (`pathOf`,
 * read by the host from the File itself, so the page never names a path), else by its bytes. A file larger than any
 * provider takes sends only its size and first bytes, so the composer can say why it is refused.
 */
export async function attachRequests(files: readonly File[], pathOf: (file: File) => string): Promise<AttachRequest[]> {
  return Promise.all(
    files.map(async (file): Promise<AttachRequest> => {
      const name = file.name || "Pasted image";
      const path = pathOf(file);
      if (path) return { name, path };
      if (file.size > FEATRA_FILE_MAX_BYTES)
        return { name, bytes: file.size, head: await bytesOf(file.slice(0, SNIFF_BYTES)) };
      return { name, data: await bytesOf(file) };
    }),
  );
}
