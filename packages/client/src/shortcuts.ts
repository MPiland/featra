import type { EditCommand } from "./bridge.ts";

export type KeyInput = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** Shortcuts the app handles itself. Edit shortcuts are left to the browser engine, which already does them. */
export const APP_SHORTCUTS = [
  "newChat",
  "newProject",
  "openFolder",
  "projectSettings",
  "settings",
  "keyboardShortcuts",
  "closeWindow",
  "toggleSidebar",
  "toggleChanges",
  "zoomReset",
  "zoomIn",
  "zoomOut",
  "fullScreen",
  "reload",
  "back",
  "forward",
] as const;
export type AppShortcut = (typeof APP_SHORTCUTS)[number];
/** Every shortcut the menu shows: the app's own, the edit commands, and macOS's Cmd+Q (handled by its app menu). */
export type ShortcutId = AppShortcut | Exclude<EditCommand, "delete"> | "quit";

const isMac = (platform: string) => platform === "darwin";

/** Ctrl on Windows and Linux, Cmd on macOS — and not the other one. */
function primary(e: KeyInput, platform: string): boolean {
  return isMac(platform) ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/** The letter key, by character or by physical key, so shortcuts work on non-Latin keyboard layouts too. */
const letter = (e: KeyInput, l: string) => e.key.toLowerCase() === l || e.code === `Key${l.toUpperCase()}`;
const noModifiers = (e: KeyInput) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;

/** Ctrl+B (Cmd+B on macOS). */
export function isToggleSidebarShortcut(e: KeyInput, platform: string): boolean {
  return primary(e, platform) && letter(e, "b") && !e.altKey && !e.shiftKey;
}

export function matchShortcut(e: KeyInput, platform: string): AppShortcut | null {
  const mac = isMac(platform);

  if (!mac) {
    if (noModifiers(e) && e.key === "F5") return "reload";
    if (noModifiers(e) && e.key === "F11") return "fullScreen";
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      if (e.key === "ArrowLeft") return "back";
      if (e.key === "ArrowRight") return "forward";
    }
  } else if (e.ctrlKey && e.metaKey && !e.altKey && !e.shiftKey && letter(e, "f")) {
    return "fullScreen";
  }

  if (!primary(e, platform) || e.altKey) return null;
  if (isToggleSidebarShortcut(e, platform)) return "toggleSidebar";
  // "+" is Shift+= on most layouts, so Shift is allowed for zoom in.
  if (e.key === "=" || e.key === "+" || e.code === "NumpadAdd") return "zoomIn";
  // Ctrl+Shift+W on Windows and Linux (Ctrl+W alone is too easy to hit); Cmd+W on macOS.
  if (letter(e, "w") && e.shiftKey !== mac) return "closeWindow";
  // By the physical key too: Shift turns "," into "<" on most layouts.
  if (e.shiftKey && (e.code === "Comma" || e.key === "," || e.key === "<")) return "projectSettings";
  if (e.shiftKey && letter(e, "n")) return "newProject";
  if (e.shiftKey && letter(e, "d")) return "toggleChanges";
  if (e.shiftKey) return null;
  if (letter(e, "n")) return "newChat";
  if (letter(e, "o")) return "openFolder";
  if (e.key === "-" || e.code === "NumpadSubtract") return "zoomOut";
  if (e.key === "0" || e.code === "Numpad0") return "zoomReset";
  if (e.key === ",") return "settings";
  if (e.key === "/" || e.code === "Slash") return "keyboardShortcuts";
  if (mac && (e.key === "[" || e.code === "BracketLeft")) return "back";
  if (mac && (e.key === "]" || e.code === "BracketRight")) return "forward";
  if (mac && letter(e, "r")) return "reload";
  return null;
}

const LABELS: Record<Exclude<ShortcutId, "quit">, [pc: string, mac: string]> = {
  newChat: ["Ctrl+N", "⌘N"],
  newProject: ["Ctrl+Shift+N", "⇧⌘N"],
  openFolder: ["Ctrl+O", "⌘O"],
  projectSettings: ["Ctrl+Shift+,", "⇧⌘,"],
  settings: ["Ctrl+,", "⌘,"],
  keyboardShortcuts: ["Ctrl+/", "⌘/"],
  closeWindow: ["Ctrl+Shift+W", "⌘W"],
  toggleSidebar: ["Ctrl+B", "⌘B"],
  toggleChanges: ["Ctrl+Shift+D", "⇧⌘D"],
  zoomReset: ["Ctrl+0", "⌘0"],
  zoomIn: ["Ctrl+=", "⌘="],
  zoomOut: ["Ctrl+-", "⌘-"],
  fullScreen: ["F11", "⌃⌘F"],
  reload: ["F5", "⌘R"],
  back: ["Alt+Left", "⌘["],
  forward: ["Alt+Right", "⌘]"],
  undo: ["Ctrl+Z", "⌘Z"],
  redo: ["Ctrl+Y", "⇧⌘Z"],
  cut: ["Ctrl+X", "⌘X"],
  copy: ["Ctrl+C", "⌘C"],
  paste: ["Ctrl+V", "⌘V"],
  selectAll: ["Ctrl+A", "⌘A"],
};

/**
 * The label the menu shows, or undefined when there is no shortcut: Exit has none on Windows and Linux (Alt+F4 is
 * close, which goes to the tray), while macOS quits with Cmd+Q.
 */
export function shortcutLabel(id: ShortcutId, platform: string): string | undefined {
  if (id === "quit") return isMac(platform) ? "⌘Q" : undefined;
  if (id === "redo" && platform === "linux") return "Ctrl+Shift+Z";
  return LABELS[id][isMac(platform) ? 1 : 0];
}

export function toggleSidebarShortcutLabel(platform: string): string {
  return shortcutLabel("toggleSidebar", platform) ?? "";
}

/** A button's shortcut: what its tooltip shows, and the keys as `aria-keyshortcuts` names them. */
export interface Shortcut {
  label: string;
  keys: string;
}

const KEY_NAMES: Record<string, string> = {
  Ctrl: "Control",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  "⌘": "Meta",
  "⇧": "Shift",
  "⌃": "Control",
  "⌥": "Alt",
};

/** A shortcut's label in `aria-keyshortcuts` form: "Ctrl+Shift+W" is "Control+Shift+W", "⇧⌘N" is "Shift+Meta+N". */
export function ariaKeys(label: string): string {
  const parts =
    label.includes("+") && label.length > 1
      ? label.split("+")
      : [...label.matchAll(/[⌘⇧⌃⌥]|[^⌘⇧⌃⌥]+/g)].map((m) => m[0]);
  return parts.map((p) => KEY_NAMES[p] ?? p).join("+");
}

/** The shortcut a button shows in its tooltip, or undefined when it has none on this platform. */
export function shortcutOf(id: ShortcutId, platform: string): Shortcut | undefined {
  const label = shortcutLabel(id, platform);
  return label === undefined ? undefined : { label, keys: ariaKeys(label) };
}
