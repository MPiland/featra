import { BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { IPC, normalizeBrowserLayout } from "@featra/client/bridge";
import { ANNOTATION_LIMITS } from "@featra/work-format/annotations";
import { isRecord } from "@featra/work-format/guards";
import { takeAnnotations } from "./annotation-files.ts";
import { markPng } from "./screenshot-marker.ts";
import { agentHandBack, agentTook } from "./agent-browser-host.ts";
import { closePane, openPane, paneOf, type BrowserTarget } from "./browser-pane.ts";

/**
 * The page's calls for its Browser pane (STORY-74, ADR 0047). Each names the pane by its key, so only the window's open
 * pane is driven; every payload is checked, as the page is not trusted, and the URL again where it is loaded.
 */
const win = (e: IpcMainEvent | IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);
const pane = (e: IpcMainEvent | IpcMainInvokeEvent, key: unknown) => paneOf(win(e), key);

/** What the pane shows, read from the page: its project and story or feature; null when malformed. */
export function targetOf(raw: unknown): BrowserTarget | null {
  if (!isRecord(raw)) return null;
  const { dir, id } = raw;
  return typeof dir === "string" && dir && dir.length <= 1000 && typeof id === "string" && id && id.length <= 100
    ? { dir, id }
    : null;
}

/** The annotations a take names (STORY-96), or undefined for all of them: a window sends anything. */
const idsOf = (v: unknown): string[] | undefined =>
  Array.isArray(v)
    ? v.filter((id): id is string => typeof id === "string").slice(0, ANNOTATION_LIMITS.annotations)
    : undefined;
/** The number the draft gives a Send's first annotation, from the page: a whole number up to 100000, else 1. */
const firstNumber = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 100_000 ? v : 1);

/** An annotation's id from the page; null when malformed. */
const annotationId = (v: unknown) => (typeof v === "string" && v.length <= 100 ? v : null);

export function registerBrowserIpc(dataDir: string, log: (message: string) => void): void {
  // Send (STORY-76): the pane's annotations, taken and their screenshots saved for the message.
  ipcMain.handle(IPC.browserAnnotationsTake, (e, key: unknown, first: unknown, ids: unknown) =>
    takeAnnotations(
      pane(e, key)?.annotations ?? null,
      dataDir,
      Date.now(),
      log,
      firstNumber(first),
      markPng,
      idsOf(ids),
    ),
  );
  ipcMain.on(IPC.browserOpen, (e, key: unknown, target: unknown) => {
    const w = win(e);
    const shows = targetOf(target);
    if (w && typeof key === "string" && key && shows) openPane(w, key.slice(0, 100), shows, log);
  });
  ipcMain.on(IPC.browserLayout, (e, key: unknown, layout: unknown) =>
    pane(e, key)?.layout(normalizeBrowserLayout(layout)),
  );
  ipcMain.on(IPC.browserNavigate, (e, key: unknown, url: unknown) => {
    if (typeof url === "string") pane(e, key)?.navigate(url);
  });
  ipcMain.on(IPC.browserBack, (e, key: unknown) => pane(e, key)?.back());
  ipcMain.on(IPC.browserForward, (e, key: unknown) => pane(e, key)?.forward());
  ipcMain.on(IPC.browserReload, (e, key: unknown) => pane(e, key)?.reload());
  ipcMain.on(IPC.browserFocus, (e, key: unknown) => pane(e, key)?.focus());
  ipcMain.on(IPC.browserClose, (e, key: unknown) => closePane(win(e), key));
  // An agent drives the pane (STORY-40): the user takes it, and hands it back.
  ipcMain.on(IPC.browserTook, (e, key: unknown) => void agentTook(pane(e, key)));
  ipcMain.on(IPC.browserHandBack, (e, key: unknown) => void agentHandBack(pane(e, key)));
  // Annotate (STORY-75): the pane's annotations are main's; the page asks for changes by id.
  ipcMain.on(
    IPC.browserAnnotate,
    (e, key: unknown, on: unknown) => void pane(e, key)?.annotations.annotate(on === true),
  );
  ipcMain.on(IPC.browserAnnotationEdit, (e, key: unknown, which: unknown) =>
    pane(e, key)?.annotations.edit(annotationId(which)),
  );
  ipcMain.on(IPC.browserAnnotationComment, (e, key: unknown, which: unknown, text: unknown) => {
    const a = annotationId(which);
    if (a && typeof text === "string") pane(e, key)?.annotations.comment(a, text);
  });
  ipcMain.on(IPC.browserAnnotationRemove, (e, key: unknown, which: unknown) => {
    const a = annotationId(which);
    if (a) pane(e, key)?.annotations.remove(a);
  });
}
