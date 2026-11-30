/**
 * An agent's call on the Browser pane (STORY-40, ADR 0050): the pane is the desktop host's, so the server asks it, as it
 * asks it to capture a page (host-capture.ts). This end numbers each ask and settles it with the host's answer. Without
 * a host (tests, a server run on its own) there is no pane to drive.
 */
import type { BrowserCall, BrowserOutcome } from "@featra/work-format";
import type { HostMessage, ServerMessage } from "./host-messages.ts";

/** One call on project `dir`'s pane; `story` is the card to open it on when none is open. */
export interface DriveRequest {
  dir: string;
  story: string | null;
  call: BrowserCall;
  /** The hosts the user allowed, besides the dev server's, as `webHost` gives them. */
  allowed: string[];
}

export type DriveBrowser = (request: DriveRequest) => Promise<BrowserOutcome>;

export const NO_PANE_HOST = "Featra can't drive the Browser pane here.";

export function createHostBrowser(send: ((message: ServerMessage) => void) | null) {
  const asked = new Map<number, (outcome: BrowserOutcome) => void>();
  let seq = 0;
  return {
    drive: ((request) => {
      if (!send) return Promise.resolve({ kind: "failed", message: NO_PANE_HOST });
      seq += 1;
      const mine = seq;
      return new Promise<BrowserOutcome>((resolve) => {
        asked.set(mine, resolve);
        send({ type: "browser", seq: mine, ...request });
      });
    }) satisfies DriveBrowser,
    /** The host's answer to an ask. */
    settle(message: Extract<HostMessage, { type: "browsed" }>) {
      const resolve = asked.get(message.seq);
      asked.delete(message.seq);
      resolve?.(message.outcome);
    },
    /** The host is gone: every ask ends undone. */
    close() {
      for (const resolve of asked.values()) resolve({ kind: "failed", message: NO_PANE_HOST });
      asked.clear();
    },
  };
}
