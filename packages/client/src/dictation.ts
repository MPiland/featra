/**
 * Dictating a message (STORY-85, ADR 0059): the composer's mic uses the operating system's own dictation. Featra records
 * no audio, downloads nothing and calls no model; the OS types the words into the focused box, at the cursor.
 *
 * How each OS's dictation starts, from what each lets an app do (ADR 0059):
 * - macOS: an app can start Dictation, by the same responder action as Edit > Start Dictation. Where Dictation is off
 *   the action may do nothing that Featra can see, so the mic also says where to turn it on.
 * - Windows: no app can start voice typing (it opens only on the user's Win+H), so the mic says how.
 * - Linux, and a browser tab: no built-in dictation, so there is no mic.
 */

/**
 * How the mic starts dictation here: Featra asks the OS to (`start`), or the user does (`hint`). Either way the mic
 * shows its one line: how to start it, or, where Featra starts it, where to turn it on if nothing happens.
 */
export type DictationWay = { kind: "start" | "hint"; hint: string };

export const DICTATION_COPY = {
  dictate: "Dictate",
  windowsHint: "Press Win+H to dictate",
  macHint: "Dictation off? Turn it on in Keyboard settings",
} as const;

/** The way dictation starts on `platform` (`process.platform`, or "web"); null where the OS has none. */
export function dictationWay(platform: string): DictationWay | null {
  if (platform === "darwin") return { kind: "start", hint: DICTATION_COPY.macHint };
  if (platform === "win32") return { kind: "hint", hint: DICTATION_COPY.windowsHint };
  return null;
}

/** What the host offers the composer's mic: how dictation starts here, and the call that asks the OS to start it. */
export interface DictationBridge {
  way: DictationWay;
  /** Asks the OS to start dictating into the focused field. Called only when `way` is `start`. */
  start: () => void;
}

/** The host's dictation on `platform`, with `start` its call to the OS; none where the OS has no dictation. */
export function dictationBridge(platform: string, start: () => void): DictationBridge | undefined {
  const way = dictationWay(platform);
  return way ? { way, start } : undefined;
}

/** IPC channel names shared by preload and main. */
export const DICTATION_IPC = {
  dictationStart: "dictation:start",
} as const;
