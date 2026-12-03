import { ipcMain } from "electron";
import { IPC } from "@featra/client/bridge";
import { ATTACHMENT_COPY, type AttachedFile } from "@featra/work-format/attachment-files";
import { normalizeImageFit } from "@featra/work-format/image-fit";
import { saveAttachments, readAttachRequests } from "./attachment-save.ts";
import { pickFiles } from "./folder-dialog.ts";
import { nativeImageCodec } from "./native-image-codec.ts";
import { fromOurWindow } from "./our-window.ts";

/**
 * The composer's calls to attach files (STORY-84, ADR 0058): pick them in the system picker, or save ones pasted or
 * dropped. Only Featra's own windows may ask, and every request is checked, as the page is not trusted. Files are
 * saved into `dataDir`'s attachments, never into a project. The window says how large an image its chat's agent takes
 * (`fit`); a larger one also gets a copy scaled down to that, with Electron's own image codec.
 */
export function registerAttachmentsIpc(dataDir: string, log: (message: string) => void) {
  const save = (requests: Parameters<typeof saveAttachments>[1], fit: unknown) => {
    const shrinkTo = normalizeImageFit(fit);
    return saveAttachments(dataDir, requests, Date.now(), log, shrinkTo && { fit: shrinkTo, codec: nativeImageCodec });
  };

  ipcMain.handle(IPC.attachmentsPick, async (e, fit: unknown): Promise<AttachedFile[]> => {
    const win = fromOurWindow(e);
    if (!win) return [];
    const paths = await pickFiles(win, ATTACHMENT_COPY.attach);
    return save(
      paths.map((path) => ({ name: path, path })),
      fit,
    );
  });
  ipcMain.handle(IPC.attachmentsAdd, async (e, raw: unknown, fit: unknown): Promise<AttachedFile[]> => {
    const requests = fromOurWindow(e) ? readAttachRequests(raw) : null;
    return requests ? save(requests, fit) : [];
  });
}
