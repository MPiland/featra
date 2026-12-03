import { dictationWay } from "@featra/client/bridge";

/**
 * The responder action macOS's own Edit > Start Dictation item sends (ADR 0059). Sent to the first responder, the
 * focused text in the window, it starts Dictation there; macOS asks to turn Dictation on when it is off.
 */
export const START_DICTATION = "startDictation:";

/** Where Featra meets the OS to start dictation: the OS it runs on, and its call that sends a responder action. */
export interface DictationOs {
  platform: string;
  sendAction: (action: string) => void;
}

/**
 * Starts the OS's dictation in the focused field (STORY-85), where the OS lets an app start it; false where it doesn't
 * (the mic shows how instead). It sends one action to the OS: no audio is recorded, nothing downloaded, no model called.
 */
export function startDictation(os: DictationOs): boolean {
  if (dictationWay(os.platform)?.kind !== "start") return false;
  os.sendAction(START_DICTATION);
  return true;
}

/**
 * Whether Featra's window may have a permission it asks for. Never the microphone or camera (`media`): the OS's own
 * dictation hears the user, Featra never does (STORY-85 AC5). Anything else is Electron's default, granted.
 */
export const windowMayHave = (permission: string): boolean => permission !== "media";

/** The part of Electron's session that answers a page's permission requests, and its checks of what it has. */
export interface PermissionSession {
  setPermissionRequestHandler: (
    handler: (contents: unknown, permission: string, decide: (granted: boolean) => void) => void,
  ) => void;
  setPermissionCheckHandler: (handler: (contents: unknown, permission: string) => boolean) => void;
}

/**
 * Makes `session`, the window's, refuse the microphone and camera (`windowMayHave`) and grant the rest, both when a
 * page asks for one and when it checks whether it has one, so a query for the mic never says granted.
 */
export function guardWindowSession(session: PermissionSession): void {
  session.setPermissionRequestHandler((_contents, permission, decide) => decide(windowMayHave(permission)));
  session.setPermissionCheckHandler((_contents, permission) => windowMayHave(permission));
}
