/**
 * Messages between the desktop host and the server child process, over Node's IPC channel (not the WebSocket).
 * The host starts the server with the token, keeps its list of open projects current and says when the app's settings
 * are saved; the server says where it
 * listens, acknowledges each list, forwards failures for the host's log and tells how many agents wait on the user
 * across the open projects, for the taskbar and Dock badge (STORY-67). The server also asks the host to capture a page of a
 * story's dev server (`capture`), which Electron's own Chromium does, and the host answers `captured` (STORY-25). It asks
 * the host to carry out an agent's call on the Browser pane (`browser`), and the host answers `browsed` (STORY-40).
 * The user's terminals have messages of their own (terminal-messages.ts, STORY-27).
 */
import {
  isRecord,
  parseBrowserCall,
  parseBrowserOutcome,
  readHosts,
  type BrowserCall,
  type BrowserOutcome,
} from "@featra/work-format";
import { parseTerminalAsk, parseTerminalNews, type TerminalAsk, type TerminalNews } from "./terminal-messages.ts";

/** `settings`: the host saved the app's settings, which the server reads from the data folder as it needs them. */
export type HostMessage =
  | { type: "start"; token: string }
  | { type: "projects"; seq: number; dirs: string[] }
  | { type: "settings" }
  /** The page captured, as base64 png or jpg; or `error` when it couldn't be (it didn't load). */
  | { type: "captured"; seq: number; data: string; ext: "png" | "jpg" }
  | { type: "captured"; seq: number; error: string }
  | { type: "browsed"; seq: number; outcome: BrowserOutcome }
  | TerminalAsk;

export type ServerMessage =
  | { type: "listening"; port: number }
  | { type: "projects-ack"; seq: number }
  | { type: "log"; message: string }
  | { type: "failed"; error: string }
  | { type: "waiting"; count: number }
  /** `origin` is the dev server's: the host loads `url` only on it. */
  | { type: "capture"; seq: number; url: string; origin: string }
  /**
   * An agent's call on project `dir`'s Browser pane; `allowed` are the hosts the project always allows, `once` those
   * the user allowed for this call alone, `own` the project's dev servers'.
   */
  | {
      type: "browser";
      seq: number;
      dir: string;
      story: string | null;
      call: BrowserCall;
      allowed: string[];
      once: string[];
      own: string[];
    }
  /** The server stopped waiting on call `seq` (it timed out, or was cancelled): the host does no more of it. */
  | { type: "browserCancel"; seq: number }
  /** Project `dir`'s browser tools were switched off: its pane's agent stops. */
  | { type: "browserOff"; dir: string }
  /** Project `dir`'s browser tools, switched off, are on again: an off its pane hasn't shown yet is dropped. */
  | { type: "browserOn"; dir: string }
  /** The turns that drove project `dir`'s pane have ended (STORY-83): its agent bar clears once the pane is free. */
  | { type: "browserDone"; dir: string }
  | TerminalNews;

/** True for a whole number JavaScript holds exactly, narrowing it to a number. */
const wholeNumber = (value: unknown): value is number => Number.isSafeInteger(value);

const strings = (raw: unknown): raw is string[] => Array.isArray(raw) && raw.every((s) => typeof s === "string");

export function parseHostMessage(raw: unknown): HostMessage | null {
  if (!isRecord(raw)) return null;
  if (raw.type === "start" && typeof raw.token === "string" && raw.token) return { type: "start", token: raw.token };
  if (raw.type === "projects" && typeof raw.seq === "number" && strings(raw.dirs)) {
    return { type: "projects", seq: raw.seq, dirs: raw.dirs };
  }
  if (raw.type === "settings") return { type: "settings" };
  if (raw.type === "captured" && wholeNumber(raw.seq)) {
    if (typeof raw.error === "string") return { type: "captured", seq: raw.seq, error: raw.error };
    if (typeof raw.data === "string" && raw.data && (raw.ext === "png" || raw.ext === "jpg")) {
      return { type: "captured", seq: raw.seq, data: raw.data, ext: raw.ext };
    }
  }
  if (raw.type === "browsed" && wholeNumber(raw.seq)) {
    return { type: "browsed", seq: raw.seq, outcome: parseBrowserOutcome(raw.outcome) };
  }
  return parseTerminalAsk(raw);
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isRecord(raw)) return null;
  if (raw.type === "listening" && typeof raw.port === "number") return { type: "listening", port: raw.port };
  if (raw.type === "projects-ack" && typeof raw.seq === "number") return { type: "projects-ack", seq: raw.seq };
  if (raw.type === "log" && typeof raw.message === "string") return { type: "log", message: raw.message };
  if (raw.type === "failed" && typeof raw.error === "string") return { type: "failed", error: raw.error };
  if (raw.type === "waiting" && wholeNumber(raw.count) && raw.count >= 0) {
    return { type: "waiting", count: raw.count };
  }
  if (raw.type === "capture" && wholeNumber(raw.seq) && typeof raw.url === "string" && typeof raw.origin === "string") {
    return { type: "capture", seq: raw.seq, url: raw.url, origin: raw.origin };
  }
  return parseTerminalNews(raw) ?? parseBrowserAsk(raw);
}

function parseBrowserAsk(raw: Record<string, unknown>): ServerMessage | null {
  if (
    (raw.type === "browserOff" || raw.type === "browserOn" || raw.type === "browserDone") &&
    typeof raw.dir === "string"
  )
    return { type: raw.type, dir: raw.dir };
  if (raw.type === "browserCancel" && wholeNumber(raw.seq)) return { type: "browserCancel", seq: raw.seq };
  const call = parseBrowserCall(raw.call);
  if (raw.type !== "browser" || !wholeNumber(raw.seq) || typeof raw.dir !== "string" || !call.ok) return null;
  if (raw.story !== null && typeof raw.story !== "string") return null;
  return {
    type: "browser",
    seq: raw.seq,
    dir: raw.dir,
    story: raw.story,
    call: call.value,
    allowed: readHosts(raw.allowed),
    once: readHosts(raw.once),
    own: readHosts(raw.own),
  };
}
