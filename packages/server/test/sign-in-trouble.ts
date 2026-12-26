/**
 * GitHub's sign-in going wrong and coming back (BUG-92), for the test worlds: the stand-in `gh` (fake-gh.cjs) hangs,
 * fails or says it is signed out, or isn't there, for the settings' real detection to find. Never the real `gh`.
 */
import type { CheckSettingsDeps } from "../src/check-settings.ts";
import { FAKE_GH_TIMEOUT_MS, type FakeGh } from "./fake-gh.ts";

/** What the settings' detection of GitHub runs, which a test changes while they run, and what it logged. */
export interface Detection {
  /** The `gh` it runs; the world's stand-in when unset. */
  ghCommand?: string;
  ghTimeoutMs: number;
  logs: string[];
}

export const newDetection = (): Detection => ({ ghTimeoutMs: FAKE_GH_TIMEOUT_MS, logs: [] });

/** The settings' deps, reading `detection` as it is at each call. */
export const detectingWith = (
  detection: Detection,
  command: string,
  deps: Pick<CheckSettingsDeps, "scan" | "now">,
): CheckSettingsDeps => ({
  ...deps,
  get ghCommand() {
    return detection.ghCommand ?? command;
  },
  get ghTimeoutMs() {
    return detection.ghTimeoutMs;
  },
  log: (line) => detection.logs.push(line),
});

export type Trouble = "signed out" | "hanging" | "erroring" | "not installed";

/** What `gh auth status` prints offline: the same words as for a token GitHub refused. */
export const OFFLINE = "X Failed to log in to github.com account fake (keyring)\n  - The token in keyring is invalid.";

/** Makes the sign-in go wrong as `trouble` says. */
export async function goWrong(trouble: Trouble, gh: FakeGh, detection: Detection) {
  if (trouble === "not installed") detection.ghCommand = "gh-that-is-not-installed";
  // Slower than the limit by far, so the outcome doesn't depend on how busy the PC is.
  if (trouble === "hanging") detection.ghTimeoutMs = 500;
  await gh.change((s) => {
    if (trouble === "signed out") s.signedIn = false;
    if (trouble === "hanging") s.authDelayMs = 3000;
    if (trouble === "erroring") s.authFails = OFFLINE;
  });
}

/** GitHub confirms the sign-in again. */
export async function comeBack(gh: FakeGh, detection: Detection) {
  delete detection.ghCommand;
  detection.ghTimeoutMs = FAKE_GH_TIMEOUT_MS;
  await gh.change((s) => {
    s.signedIn = true;
    delete s.authDelayMs;
    delete s.authFails;
  });
}
