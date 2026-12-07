/**
 * Featra updating itself (STORY-89, ADR 0061). Main checks for a newer release, downloads it in the background, and
 * then says it is ready; the title bar shows Restart to update. Featra never restarts on its own: only the user's click
 * installs the update and reopens Featra on the new version. Help > Check for Updates checks now and shows how that
 * check goes (STORY-90). Where Featra can't install an update (macOS until it is signed), it says a newer release is
 * out instead, with a link to its page (STORY-92).
 */
import { assertNever } from "@featra/work-format/guards";
import { isReleasePage } from "@featra/work-format/updates";

/** A newer release that is out, where Featra doesn't install it (STORY-92): its version and its page on the repo. */
export type UpdateOut = { kind: "available"; version: string; page: string };

/** Where the update stands: none, one downloaded and ready to install, or (macOS) one that is out. */
export type UpdateState = { kind: "none" } | { kind: "ready"; version: string } | UpdateOut;

export const NO_UPDATE: UpdateState = { kind: "none" };

/**
 * How the latest check goes, for Help > Check for Updates (STORY-90): reading the feed, then up to date, or the newer
 * release downloading and then ready; or failed at the check or the download. Unavailable where Featra doesn't update
 * itself (a build from source).
 */
export type UpdateCheck =
  | { kind: "checking" }
  | { kind: "upToDate" }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string }
  | UpdateOut
  | { kind: "checkFailed" }
  | { kind: "downloadFailed"; version: string }
  | { kind: "unavailable" };

/** A check starting, or joined as it starts. */
export const CHECKING: UpdateCheck = { kind: "checking" };
/** Where Featra doesn't update itself. */
export const UNAVAILABLE: UpdateCheck = { kind: "unavailable" };

/** A download's percent, whole and between 0 and 100; anything not a number is 0. */
export const wholePercent = (p: number) => (Number.isFinite(p) ? Math.min(100, Math.max(0, Math.floor(p))) : 0);

export const UPDATE_COPY = {
  restart: "Restart to update",
  ready: (version: string) => `Featra ${version} is ready`,
  /** Where Featra doesn't install it (STORY-92): the release is out, and Download opens its page. */
  out: (version: string) => `Featra ${version} is out`,
  download: "Download",
  downloadLabel: (version: string) => `Download Featra ${version}`,
} as const;

/** The words of Restart to update with agents at work (STORY-91). */
export const RESTART_COPY = {
  title: "Restart to update",
  working: (n: number) =>
    n === 1 ? "1 agent is working. Restart anyway?" : `${n} agents are working. Restart anyway?`,
  /** The prompt once the agents finished while it was open. */
  finished: "No agents are working now. Restart now?",
  now: "Restart now",
  anyway: "Restart anyway",
  whenDone: (n: number) => (n === 1 ? "Restart when it finishes" : "Restart when they finish"),
  waiting: "Restarting when agents finish",
  cancel: "Cancel",
  cancelLabel: "Cancel restart",
} as const;

/**
 * Whether Restart to update asks first (STORY-91): only when agents are working. A count the server hasn't given
 * (null: it isn't reachable) asks nothing, so the restart is never stuck on it.
 */
export const restartAsks = (working: number | null): working is number => working !== null && working > 0;

/** Whether a restart waiting for agents to finish can go now: the server says none is working. */
export const agentsFinished = (working: number | null): boolean => working === 0;

/** The words of Help > Check for Updates and its setting (STORY-90). */
export const CHECK_COPY = {
  menu: "Check for Updates",
  checking: "Checking for updates…",
  upToDate: "Featra is up to date",
  downloading: (version: string) => `Downloading Featra ${version}`,
  progress: "Download progress",
  checkFailed: "Couldn't check for updates. Check your internet connection and try again.",
  downloadFailed: (version: string) => `Couldn't download Featra ${version}. Try again later.`,
  unavailable: "This copy of Featra doesn't update itself.",
  setting: "Check for updates automatically",
  settingHelp: "When off, Featra checks only when you choose Help > Check for Updates.",
} as const;

/** What the dialog says about a check. */
export function checkText(check: UpdateCheck): string {
  switch (check.kind) {
    case "checking":
      return CHECK_COPY.checking;
    case "upToDate":
      return CHECK_COPY.upToDate;
    case "downloading":
      return CHECK_COPY.downloading(check.version);
    case "ready":
      return UPDATE_COPY.ready(check.version);
    case "available":
      return UPDATE_COPY.out(check.version);
    case "checkFailed":
      return CHECK_COPY.checkFailed;
    case "downloadFailed":
      return CHECK_COPY.downloadFailed(check.version);
    case "unavailable":
      return CHECK_COPY.unavailable;
    default:
      return assertNever(check);
  }
}

const versioned = (v: unknown): v is string => typeof v === "string" && v !== "";

/** A release that is out, from IPC; null unless its page is one of the public repo's release pages. */
function updateOut(value: { version?: unknown; page?: unknown }): UpdateOut | null {
  const { version, page } = value;
  return versioned(version) && isReleasePage(page) ? { kind: "available", version, page } : null;
}

/** An update state from IPC: anything malformed is no update. */
export function normalizeUpdateState(value: unknown): UpdateState {
  const v = (value ?? {}) as { kind?: unknown; version?: unknown; page?: unknown };
  if (v.kind === "available") return updateOut(v) ?? NO_UPDATE;
  return v.kind === "ready" && versioned(v.version) ? { kind: v.kind, version: v.version } : NO_UPDATE;
}

/** A check from IPC: anything malformed is a failed check, so the dialog never claims Featra is up to date. */
export function normalizeUpdateCheck(value: unknown): UpdateCheck {
  const v = (value ?? {}) as { kind?: unknown; version?: unknown; percent?: unknown; page?: unknown };
  const { kind, version, percent } = v;
  switch (kind) {
    case "checking":
    case "upToDate":
    case "checkFailed":
    case "unavailable":
      return { kind };
    case "ready":
    case "downloadFailed":
      return versioned(version) ? { kind, version } : { kind: "checkFailed" };
    case "downloading":
      return versioned(version) && typeof percent === "number" && Number.isFinite(percent)
        ? { kind, version, percent: wholePercent(percent) }
        : { kind: "checkFailed" };
    case "available":
      return updateOut(v) ?? { kind: "checkFailed" };
    default:
      return { kind: "checkFailed" };
  }
}

/** What the host offers: the update's state, its changes, and the install. Absent where Featra doesn't update itself. */
export interface UpdatesBridge {
  state: () => Promise<UpdateState>;
  /** Calls back with each new state; returns the unsubscribe. */
  onState: (listener: (state: UpdateState) => void) => () => void;
  /** Quits, installs the ready update, and reopens Featra on it. */
  install: () => void;
  /** Checks now, or joins the check already running; answers how it stands as it starts (STORY-90). */
  check: () => Promise<UpdateCheck>;
  /** Calls back as the check goes; returns the unsubscribe. */
  onCheck: (listener: (check: UpdateCheck) => void) => () => void;
}

/** IPC channel names shared by preload and main. */
export const UPDATES_IPC = {
  updatesState: "updates:state",
  updatesChanged: "updates:changed",
  updatesInstall: "updates:install",
  updatesCheck: "updates:check",
  updatesCheckChanged: "updates:check-changed",
} as const;
