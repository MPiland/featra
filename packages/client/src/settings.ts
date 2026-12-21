/**
 * The settings model. App settings are the user's, for every project: stored by the host in the user's config folder
 * (Electron's userData, `settings.json`). Work settings exist at both scopes: the app holds the defaults and a
 * project's `.featra/config.yaml` can override any of them. A project overrides a setting exactly when its file sets
 * the key; resetting removes the key so the app default applies again.
 */
import type { KnowledgePermission, ProgressMode, ProjectConfig } from "@featra/work-format";
import { isOneOf, isRecord } from "@featra/work-format/guards";
import { DEFAULT_INBOX_WAIT_MINUTES, normalizeWaitMinutes } from "@featra/work-format/inbox";
import { DEFAULT_PROJECT_SWITCHES } from "@featra/work-format/project-switches";
import { THEME_CHOICES, type ThemeChoice } from "./theme.ts";

/** What the window's close button (and Alt+F4) does. */
export type CloseButton = "tray" | "quit";
export const CLOSE_BUTTON_CHOICES: readonly CloseButton[] = ["tray", "quit"];

/**
 * Project settings that also have an app-wide default. Featra's own defaults match work-format's DEFAULT_CONFIG.
 * `browserTools` is the one a project can't set in its config (ADR 0050): its override is kept on this computer.
 */
export type WorkSettings = Pick<
  ProjectConfig,
  "progress" | "requireAccept" | "autoMerge" | "worktrees" | "mcp" | "knowledge" | "maxStoryAgents"
> & { browserTools: boolean };
export type WorkSettingKey = keyof WorkSettings;
export type WorkOverrides = Partial<WorkSettings>;

export const DEFAULT_WORK_SETTINGS: WorkSettings = {
  progress: "stories",
  requireAccept: true,
  autoMerge: true,
  worktrees: true,
  mcp: true,
  browserTools: DEFAULT_PROJECT_SWITCHES.browserTools,
  knowledge: "propose",
  maxStoryAgents: 3,
};

export interface AppSettings {
  theme: ThemeChoice;
  closeButton: CloseButton;
  /** A desktop notification when an approval or question arrives and Featra isn't focused (STORY-7). */
  notifications: boolean;
  /** Minutes an approval or question waits in its chat before it is also in the Inbox (STORY-7). */
  inboxWaitMinutes: number;
  /** Checks for updates at startup and every few hours; off, only Help > Check for Updates checks (STORY-90). */
  checkForUpdates: boolean;
  /** The defaults every project gets unless its own config overrides them. */
  work: WorkSettings;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: "system",
  closeButton: "tray",
  notifications: true,
  inboxWaitMinutes: DEFAULT_INBOX_WAIT_MINUTES,
  checkForUpdates: true,
  work: DEFAULT_WORK_SETTINGS,
};

/** One option of a choice setting. */
export interface ChoiceDef<V> {
  value: V;
  label: string;
}
export type WorkSettingDef =
  | { key: "progress"; kind: "choice"; label: string; help?: string; choices: readonly ChoiceDef<ProgressMode>[] }
  | {
      key: "knowledge";
      kind: "choice";
      label: string;
      help?: string;
      choices: readonly ChoiceDef<KnowledgePermission>[];
    }
  | { key: "maxStoryAgents"; kind: "choice"; label: string; help?: string; choices: readonly ChoiceDef<number>[] }
  | {
      key: "requireAccept" | "autoMerge" | "worktrees" | "mcp" | "browserTools";
      kind: "toggle";
      label: string;
      help?: string;
    };

/** Work settings in the order Settings shows them, with their wording. */
export const WORK_SETTINGS: readonly WorkSettingDef[] = [
  {
    key: "progress",
    kind: "choice",
    label: "Feature progress",
    choices: [
      { value: "stories", label: "Stories" },
      { value: "tasks", label: "Tasks" },
    ],
  },
  { key: "requireAccept", kind: "toggle", label: "Require acceptance before Done" },
  {
    key: "autoMerge",
    kind: "toggle",
    label: "Auto-merge stories",
    help: "A story merges into its feature once it's Verified and Proven.",
  },
  { key: "worktrees", kind: "toggle", label: "Give each story its own folder" },
  {
    key: "mcp",
    kind: "toggle",
    label: "Featra MCP",
    help: "Lets agents log decisions and open questions. Turning it off also stops running chats.",
  },
  {
    key: "browserTools",
    kind: "toggle",
    label: "Browser tools",
    help: "Lets agents open, read and click pages in the Browser pane. Off, they cost no tokens. Kept on this computer.",
  },
  {
    key: "knowledge",
    kind: "choice",
    label: "Agent access to project knowledge",
    // "Project knowledge" alone doesn't say what it covers.
    help: "Glossary, decisions and ADRs.",
    choices: [
      { value: "edit", label: "Edit" },
      { value: "propose", label: "Propose edits" },
      { value: "read-only", label: "Read only" },
    ],
  },
  {
    key: "maxStoryAgents",
    kind: "choice",
    label: "Story agents at once",
    help: "More wait as Queued.",
    choices: [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: String(n) })),
  },
];

export const WORK_SETTING_KEYS: readonly WorkSettingKey[] = WORK_SETTINGS.map((d) => d.key);

/** The definition of one work setting. Every key has one: WORK_SETTINGS lists them all. */
export function workSettingDef(key: WorkSettingKey): WorkSettingDef {
  const def = WORK_SETTINGS.find((d) => d.key === key);
  if (!def) throw new Error(`No work setting "${key}"`);
  return def;
}

const record = (raw: unknown): Record<string, unknown> => (isRecord(raw) ? raw : {});

function validWorkValue(key: WorkSettingKey, value: unknown): boolean {
  const def = workSettingDef(key);
  if (def.kind === "toggle") return typeof value === "boolean";
  return (def.choices as readonly ChoiceDef<unknown>[]).some((c) => c.value === value);
}

/** Only the work settings, and only valid values: anything else is not an override. */
export function normalizeWorkOverrides(raw: unknown): WorkOverrides {
  const r = record(raw);
  const out: Record<string, unknown> = {};
  for (const key of WORK_SETTING_KEYS) if (key in r && validWorkValue(key, r[key])) out[key] = r[key];
  return out;
}

/** Reads stored app settings defensively: unknown or malformed fields fall back to defaults. */
export function normalizeAppSettings(raw: unknown): AppSettings {
  const r = record(raw);
  return {
    theme: isOneOf(THEME_CHOICES, r.theme) ? r.theme : DEFAULT_APP_SETTINGS.theme,
    closeButton: isOneOf(CLOSE_BUTTON_CHOICES, r.closeButton) ? r.closeButton : DEFAULT_APP_SETTINGS.closeButton,
    notifications: typeof r.notifications === "boolean" ? r.notifications : DEFAULT_APP_SETTINGS.notifications,
    inboxWaitMinutes: normalizeWaitMinutes(r.inboxWaitMinutes),
    checkForUpdates: typeof r.checkForUpdates === "boolean" ? r.checkForUpdates : DEFAULT_APP_SETTINGS.checkForUpdates,
    work: { ...DEFAULT_WORK_SETTINGS, ...normalizeWorkOverrides(r.work) },
  };
}

/** What a project actually uses: its overrides on top of the app defaults. */
export function effectiveWork(defaults: WorkSettings, overrides: WorkOverrides): WorkSettings {
  return { ...defaults, ...overrides };
}

export const isOverridden = (overrides: WorkOverrides, key: WorkSettingKey): boolean => key in overrides;

/** The label of a setting's value, as in "App default: Stories". */
export function workValueLabel(key: WorkSettingKey, value: WorkSettings[WorkSettingKey]): string {
  const def = workSettingDef(key);
  if (def.kind === "toggle") return value ? "On" : "Off";
  return (def.choices as readonly ChoiceDef<unknown>[]).find((c) => c.value === value)?.label ?? String(value);
}

/** A project's work settings as its config file has them. */
export interface ProjectSettings {
  dir: string;
  overrides: WorkOverrides;
  /** Set when `.featra/config.yaml` can't be read; Settings shows it and changes nothing. */
  error: string | null;
  /** Set when the change just made couldn't be saved (BUG-32): the overrides are what the files still hold. */
  saveError?: string;
}

/** What the host answers to a save of app settings: what is stored, and why the save failed, or null (BUG-32). */
export interface AppSettingsSave {
  app: AppSettings;
  error: string | null;
}

/** Why a change on Settings wasn't saved, over the page (BUG-32). */
export const saveFailedText = (reason: string) => `Couldn't save: ${reason}`;

/**
 * The reasons Settings gives for a save that failed (BUG-32): short, and never the system's own error, which names
 * the user's folders. The host picks one by the error's code and logs the full error.
 */
export const SAVE_FAILED_REASONS = {
  busy: "another program is using the settings file. Try again.",
  denied: "Featra isn't allowed to write the settings file.",
  full: "the disk is full.",
  other: "the settings file couldn't be written.",
  /** The save itself failed to answer: the host or the page threw. */
  unknown: "something went wrong. Try again.",
  browser: "the browser's storage refused it.",
} as const;

/**
 * Reads the host's answer to a save defensively. An answer with no settings in it (none at all, from a host that
 * answered nothing before BUG-32, or a malformed one) is read as stored `fallback`, the settings that were sent, and
 * an answer with no usable reason as a save that worked.
 */
export function normalizeAppSettingsSave(raw: unknown, fallback: AppSettings): AppSettingsSave {
  const r = record(raw);
  return {
    app: isRecord(r.app) ? normalizeAppSettings(r.app) : fallback,
    error: typeof r.error === "string" && r.error ? r.error : null,
  };
}

/**
 * Whether the close button can keep Featra running. `null` where there is no window to close (a browser tab).
 * Unavailable on a Linux desktop without a tray: a hidden window could not be brought back, so close always quits.
 */
export type CloseToTraySupport =
  | null
  | { available: true; place: "tray" | "dock" }
  | { available: false; reason: string };

export interface SettingsSnapshot {
  app: AppSettings;
  closeToTray: CloseToTraySupport;
  /** Whether this Featra checks for updates (main has an update source), so its automatic checks setting means something. */
  checksForUpdates: boolean;
}

export const NO_TRAY_REASON = "No system tray, so closing quits.";

function normalizeCloseToTray(raw: unknown): CloseToTraySupport {
  if (raw === null || raw === undefined) return null;
  const r = record(raw);
  if (r.available === true) return { available: true, place: r.place === "dock" ? "dock" : "tray" };
  return { available: false, reason: typeof r.reason === "string" && r.reason ? r.reason : NO_TRAY_REASON };
}

export function normalizeSettingsSnapshot(raw: unknown): SettingsSnapshot {
  const r = record(raw);
  return {
    app: normalizeAppSettings(r.app),
    closeToTray: normalizeCloseToTray(r.closeToTray),
    checksForUpdates: r.checksForUpdates === true,
  };
}

export function normalizeProjectSettings(raw: unknown, dir: string): ProjectSettings {
  const r = record(raw);
  return {
    dir,
    overrides: normalizeWorkOverrides(r.overrides),
    error: typeof r.error === "string" && r.error ? r.error : null,
    ...(typeof r.saveError === "string" && r.saveError ? { saveError: r.saveError } : {}),
  };
}
