/**
 * An agent's call on the Browser pane (STORY-40, ADR 0050): the pane is the desktop host's, so the server asks it, as it
 * asks it to capture a page (host-capture.ts). This end numbers each ask and settles it with the host's answer. Without
 * a host (tests, a server run on its own) there is no pane to drive.
 */
import { BROWSER_AGENT_COPY, type BrowserCall, type BrowserOutcome } from "@featra/work-format";
import type { HostMessage, ServerMessage } from "./host-messages.ts";

/** One call on project `dir`'s pane; `story` is the card to open it on when none is open. */
export interface DriveRequest {
  dir: string;
  story: string | null;
  call: BrowserCall;
  /** The hosts the project always allows, as `webHost` gives them: the host keeps them between calls. */
  allowed: string[];
  /** The hosts the user allowed for this call alone. */
  once: string[];
  /** The hosts of the project's own dev servers, which the agent opens without asking. */
  own: string[];
}

/** Carries out one call; aborting `signal` cancels it, and the promise then rejects. */
export type DriveBrowser = (request: DriveRequest, signal?: AbortSignal) => Promise<BrowserOutcome>;
/** Tells the host project `dir`'s browser tools were switched off. */
export type BrowserOff = (dir: string) => void;
/** Tells the host project `dir`'s browser tools, switched off, are on again. */
export type BrowserOn = (dir: string) => void;
/** Tells the host the turns that drove project `dir`'s pane have ended (STORY-83): its agent bar clears. */
export type BrowserDone = (dir: string) => void;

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
    drive: ((request: DriveRequest, signal?: AbortSignal): Promise<BrowserOutcome> => {
      if (!send) return Promise.resolve({ kind: "failed", message: NO_PANE_HOST });
      if (signal?.aborted) return Promise.reject(new Error(BROWSER_AGENT_COPY.cancelled));
      seq += 1;
      const mine = seq;
      return new Promise<BrowserOutcome>((resolve, reject) => {
        // Given up on here, the host is told, so it doesn't act on the pane later for a call that has ended.
        const giveUp = () => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", cancelled);
          asked.delete(mine);
          send({ type: "browserCancel", seq: mine });
        };
        const cancelled = () => {
          giveUp();
          reject(new Error(BROWSER_AGENT_COPY.cancelled));
        };
        const timer = setTimeout(() => {
          giveUp();
          resolve({ kind: "failed", message: NO_ANSWER });
        }, driveMs);
        signal?.addEventListener("abort", cancelled, { once: true });
        asked.set(mine, (outcome) => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", cancelled);
          resolve(outcome);
        });
        send({ type: "browser", seq: mine, ...request });
      });
    }) satisfies DriveBrowser,
    /** Project `dir`'s browser tools were switched off: the host stops its pane's agent. */
    off(dir: string) {
      send?.({ type: "browserOff", dir });
    },
    /** Project `dir`'s browser tools are on again: an off the host hasn't shown yet is dropped. */
    on(dir: string) {
      send?.({ type: "browserOn", dir });
    },
    /** The turns that drove project `dir`'s pane have ended: the host clears its agent bar, once the pane is free. */
    done(dir: string) {
      send?.({ type: "browserDone", dir });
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
