import { ipcMain, Menu, type IpcMainEvent } from "electron";
import { IPC } from "@featra/client/bridge";
import { startDictation } from "./dictation.ts";
import { fromOurWindow } from "./our-window.ts";
import { e2e, testHooks } from "./test-hooks.ts";

/** What the mic's IPC meets: the OS it runs on, who sent a request, and the call that sends the OS an action. */
export interface DictationIpc {
  platform: string;
  /** Whether the request came from one of Featra's own windows. */
  isOurs: (e: IpcMainEvent) => boolean;
  sendAction: (action: string) => void;
}

/**
 * How main sends the OS a responder action: to the focused field, or, in an e2e run, into `featraTest.dictation`
 * instead, as Playwright can't hear or answer the OS's dictation.
 */
export const dictationSender =
  (isE2e: boolean): DictationIpc["sendAction"] =>
  (action) => {
    if (isE2e) testHooks.dictation.push(action);
    else Menu.sendActionToFirstResponder(action);
  };

/**
 * The composer's mic (STORY-85, ADR 0059): only Featra's own windows may ask, and the page has already put the cursor in
 * its box.
 */
export function registerDictationIpc(
  using: DictationIpc = {
    platform: process.platform,
    isOurs: (e) => fromOurWindow(e) !== null,
    sendAction: dictationSender(e2e),
  },
) {
  ipcMain.on(IPC.dictationStart, (e) => {
    if (!using.isOurs(e)) return;
    startDictation({ platform: using.platform, sendAction: using.sendAction });
  });
}
