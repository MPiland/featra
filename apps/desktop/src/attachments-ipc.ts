import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { IPC } from "@featra/client/bridge";
import { ATTACHMENT_COPY, type AttachedFile } from "@featra/work-format/attachment-files";
import { saveAttachments, readAttachRequests } from "./attachment-save.ts";
import { pickFiles } from "./folder-dialog.ts";

/** The window that asked, when it is one of Featra's own. */
const ours = (e: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);

/**
 * The composer's calls to attach files (STORY-84, ADR 0058): pick them in the system picker, or save ones pasted or
 * dropped. Only Featra's own windows may ask, and every request is checked, as the page is not trusted. Files are
 * saved into `dataDir`'s attachments, never into a project.
 */
export function registerAttachmentsIpc(dataDir: string, log: (message: string) => void) {
  const save = (requests: Parameters<typeof saveAttachments>[1]) => saveAttachments(dataDir, requests, Date.now(), log);

  ipcMain.handle(IPC.attachmentsPick, async (e): Promise<AttachedFile[]> => {
    const win = ours(e);
    if (!win) return [];
    const paths = await pickFiles(win, ATTACHMENT_COPY.attach);
    return save(paths.map((path) => ({ name: path, path })));
  });
  ipcMain.handle(IPC.attachmentsAdd, async (e, raw: unknown): Promise<AttachedFile[]> => {
    const requests = ours(e) ? readAttachRequests(raw) : null;
    return requests ? save(requests) : [];
  });
}
