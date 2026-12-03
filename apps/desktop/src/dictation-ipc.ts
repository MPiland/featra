import { ipcMain, Menu } from "electron";
import { IPC } from "@featra/client/bridge";
import { startDictation } from "./dictation.ts";
import { fromOurWindow } from "./our-window.ts";
import { e2e, testHooks } from "./test-hooks.ts";

/**
 * The composer's mic (STORY-85, ADR 0059): only Featra's own windows may ask, and the page has already put the cursor in
 * its box. E2E runs record the action instead of sending it, as Playwright can't hear or answer the OS's dictation.
 */
export function registerDictationIpc() {
  ipcMain.on(IPC.dictationStart, (e) => {
    if (!fromOurWindow(e)) return;
    startDictation({
      platform: process.platform,
      sendAction: e2e ? (action) => void testHooks.dictation.push(action) : (a) => Menu.sendActionToFirstResponder(a),
    });
  });
}
