import type { QuitPath } from "./quit-path.ts";

/**
 * Main's quit (BUG-84): what `before-quit` and `will-quit` do, each step noted on the quit path, so an app that doesn't
 * close says which call its quit stopped in. Free of Electron imports.
 */
export interface QuitParts {
  path: QuitPath;
  /** Stops the server; the exit waits on it (it stops the dev servers it started first). */
  stopServer: () => Promise<void>;
  /** Stops the stall watch, so "Quitting" stays the log's last line. */
  stopStalls: () => void;
  log: { info: (message: string) => void; flush: () => Promise<void> };
  /** The stores' pending writes, by name, flushed before the exit. */
  flushes: () => Record<string, Promise<unknown>>;
  exit: (code: number) => void;
}

export interface QuitHandlers {
  /** Electron's `before-quit`; `lifecycle` is the window's, created once the app is ready. */
  beforeQuit: (lifecycle: { onBeforeQuit: () => void }) => void;
  /** Electron's `will-quit`: holds the quit until every write has landed and the server has stopped, then exits. */
  willQuit: (event: { preventDefault: () => void }) => void;
}

export function createQuitHandlers(parts: QuitParts): QuitHandlers {
  const { path, log } = parts;
  let serverStopped: Promise<void> = Promise.resolve();
  let loggedQuit = false;
  let exiting = false;
  return {
    // The start is noted first and each call as it returns: a call that throws or never returns is the one after the
    // last step noted.
    beforeQuit(lifecycle) {
      path.begin();
      lifecycle.onBeforeQuit();
      path.step("lifecycle");
      // A server main stops logs nothing, so "Quitting" stays the log's last line.
      serverStopped = parts.stopServer();
      path.step("server stop asked");
      parts.stopStalls();
      path.step("stalls stopped");
      if (!loggedQuit) log.info("Quitting");
      loggedQuit = true;
      path.step("logged");
    },
    // By will-quit the windows are closed and every quit handler has run, so finish with exit() rather than a second
    // quit(): on Linux a re-entered quit after DevTools have been opened is sometimes dropped and the app hangs.
    willQuit(event) {
      event.preventDefault();
      path.step(exiting ? "will-quit again" : "will-quit");
      if (exiting) return;
      exiting = true;
      const work = Object.entries(parts.flushes()).map(([name, flush]) => path.waitFor(name, flush));
      void Promise.all([
        ...work,
        path.waitFor("log", log.flush()),
        // On Windows the app's exit ends the server process at once, and the dev servers it hadn't stopped yet would
        // keep running (STORY-25). A server that doesn't exit in time is ended (server-process.ts).
        path.waitFor("server", serverStopped),
      ]).finally(() => {
        path.step("exit");
        parts.exit(0);
      });
    },
  };
}
