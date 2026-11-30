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
  /** The hosts of the project's own dev servers, which the agent opens without asking. */
  own: string[];
}

export type DriveBrowser = (request: DriveRequest) => Promise<BrowserOutcome>;
/** Tells the host project `dir`'s browser tools were switched off. */
export type BrowserOff = (dir: string) => void;

export const NO_PANE_HOST = "Featra can't drive the Browser pane here.";

export const NO_ANSWER = "The Browser pane didn't answer in time.";

/**
 * Longer than the host's own longest wait (a pane asked for, then a page loaded): a host that never answers (its page
 * hung) ends the call rather than the agent's turn.
 */
export const DRIVE_MS = 60_000;

export function createHostBrowser(send: ((message: ServerMessage) => void) | null, driveMs = DRIVE_MS) {
  const asked = new Map<number, (outcome: BrowserOutcome) => void>();
  let seq = 0;
  return {
    drive: ((request) => {
      if (!send) return Promise.resolve({ kind: "failed", message: NO_PANE_HOST });
      seq += 1;
      const mine = seq;
      return new Promise<BrowserOutcome>((resolve) => {
        const timer = setTimeout(() => {
          asked.delete(mine);
          resolve({ kind: "failed", message: NO_ANSWER });
        }, driveMs);
        asked.set(mine, (outcome) => {
          clearTimeout(timer);
          resolve(outcome);
        });
        send({ type: "browser", seq: mine, ...request });
      });
    }) satisfies DriveBrowser,
    /** Project `dir`'s browser tools were switched off: the host stops its pane's agent. */
    off(dir: string) {
      send?.({ type: "browserOff", dir });
    },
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
