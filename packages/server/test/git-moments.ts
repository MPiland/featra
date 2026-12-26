/**
 * The moment tests of BUG-99: real git, with the disk changed just before one of the gits Featra runs once its text is
 * on disk. No timing: `atGit` counts the runs, so a test says exactly which one it comes before.
 */
import { readFileSync } from "node:fs";
import { runGit } from "../src/git-run.ts";

/** Which git to come before: its first run after the write, or the first one after it whose arguments match. */
export type Moment =
  | "the first git after the write"
  | ((args: readonly string[], env: Record<string, string>) => boolean);

const textOf = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/**
 * A git runner that calls `act` once, just before the git at `moment`, counted from when `file` no longer holds what it
 * held when this was made. `fired` says whether it did.
 */
export function atGit(file: string, moment: Moment, act: () => void | Promise<void>) {
  const before = textOf(file);
  const state = { fired: false, run: runGit };
  let written = false;
  state.run = async (command, dir, args, options) => {
    written ||= textOf(file) !== before;
    if (written && !state.fired && (typeof moment === "string" || moment(args, options?.env ?? {}))) {
      state.fired = true;
      await act();
    }
    return runGit(command, dir, args, options);
  };
  return state;
}

/**
 * A git runner that calls `act` once, when the last of the gits that read the checkout has ended: they run side by side
 * before Featra looks at the file again and writes it. `fired` says whether it did.
 */
export function onceRead(act: () => void) {
  const state = { fired: false, run: runGit };
  let running = 0;
  state.run = async (command, dir, args, options) => {
    running++;
    const done = await runGit(command, dir, args, options);
    running--;
    if (running === 0 && !state.fired) {
      state.fired = true;
      act();
    }
    return done;
  };
  return state;
}
