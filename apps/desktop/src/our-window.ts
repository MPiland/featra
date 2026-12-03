import { BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";

/** The window that sent an IPC message, when it is one of Featra's own; null for any other sender. */
export const fromOurWindow = (e: IpcMainEvent | IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);
