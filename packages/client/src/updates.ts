/**
 * Featra updating itself (STORY-89, ADR 0061). Main checks for a newer release, downloads it in the background, and
 * then says it is ready; the title bar shows Restart to update. Featra never restarts on its own: only the user's click
 * installs the update and reopens Featra on the new version.
 */

/** Where the update stands: none ready yet, or one downloaded and ready to install. */
export type UpdateState = { kind: "none" } | { kind: "ready"; version: string };

export const NO_UPDATE: UpdateState = { kind: "none" };

export const UPDATE_COPY = {
  restart: "Restart to update",
  ready: (version: string) => `Featra ${version} is ready`,
} as const;

/** An update state from IPC: anything malformed is no update. */
export function normalizeUpdateState(value: unknown): UpdateState {
  const { kind, version } = (value ?? {}) as { kind?: unknown; version?: unknown };
  return kind === "ready" && typeof version === "string" && version !== "" ? { kind, version } : NO_UPDATE;
}

/** What the host offers: the update's state, its changes, and the install. Absent where Featra doesn't update itself. */
export interface UpdatesBridge {
  state: () => Promise<UpdateState>;
  /** Calls back with each new state; returns the unsubscribe. */
  onState: (listener: (state: UpdateState) => void) => () => void;
  /** Quits, installs the ready update, and reopens Featra on it. */
  install: () => void;
}

/** IPC channel names shared by preload and main. */
export const UPDATES_IPC = {
  updatesState: "updates:state",
  updatesChanged: "updates:changed",
  updatesInstall: "updates:install",
} as const;
