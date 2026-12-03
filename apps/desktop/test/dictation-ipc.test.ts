/**
 * STORY-85: main's side of the mic (ADR 0059). Only Electron is faked: its IPC, which hands the handler a sender, and
 * the menu call that sends the OS a responder action.
 */
import type { IpcMainEvent } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC } from "@featra/client/bridge";
import { dictationSender, registerDictationIpc } from "../src/dictation-ipc.ts";
import { testHooks } from "../src/test-hooks.ts";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown) => void>(),
  sentToOs: [] as string[],
}));

vi.mock("electron", () => ({
  ipcMain: { on: (channel: string, handler: (e: unknown) => void) => void electron.handlers.set(channel, handler) },
  Menu: { sendActionToFirstResponder: (action: string) => void electron.sentToOs.push(action) },
  BrowserWindow: { fromWebContents: () => null },
}));

beforeEach(() => {
  electron.handlers.clear();
  electron.sentToOs.length = 0;
  testHooks.dictation.length = 0;
});

/** The mic's IPC registered for `platform`, asked by a sender that is (or isn't) one of Featra's windows. */
function mic(platform: string, ours: boolean) {
  const sent: string[] = [];
  const asked: unknown[] = [];
  registerDictationIpc({
    platform,
    isOurs: (e) => (asked.push(e), ours),
    sendAction: (action) => void sent.push(action),
  });
  const event = { sender: {} } as IpcMainEvent;
  return { sent, asked, event, ask: () => electron.handlers.get(IPC.dictationStart)!(event) };
}

describe("registerDictationIpc: who may ask main to start dictation", () => {
  it("ignores a sender that isn't one of Featra's windows", () => {
    const { sent, asked, event, ask } = mic("darwin", false);
    ask();
    expect(asked).toEqual([event]);
    expect(sent).toEqual([]);
  });

  it("sends macOS the Start Dictation action when Featra's window asks", () => {
    const { sent, ask } = mic("darwin", true);
    ask();
    expect(sent).toEqual(["startDictation:"]);
  });

  it("sends nothing on Windows, even when Featra's window asks", () => {
    const { sent, ask } = mic("win32", true);
    ask();
    expect(sent).toEqual([]);
  });
});

describe("dictationSender: where main's action goes", () => {
  it("goes to the OS's focused field in the app, and nowhere else", () => {
    dictationSender(false)("startDictation:");
    expect(electron.sentToOs).toEqual(["startDictation:"]);
    expect(testHooks.dictation).toEqual([]);
  });

  it("is recorded for the test in an e2e run, and never reaches the OS", () => {
    dictationSender(true)("startDictation:");
    expect(testHooks.dictation).toEqual(["startDictation:"]);
    expect(electron.sentToOs).toEqual([]);
  });
});
