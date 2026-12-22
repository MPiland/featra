/**
 * How far a quit got (BUG-84): each step from `before-quit` on, timed from it, and what the exit still waits on. The
 * main log can't say it: its lines are written by the event loop, so a quit that stops the loop never logs them. An e2e
 * run reads this from memory (`featraTest.quit`) when an app doesn't close. Free of Electron imports.
 */
export interface QuitPath {
  /** Electron's `before-quit`: the quit starts (a later one is noted as asked again). Steps before it aren't kept. */
  begin: () => void;
  /** A step of the quit, such as the window's close; ignored before `begin`. */
  step: (name: string) => void;
  /** Waits on `work` as part of the exit, named, noting when it settles. */
  waitFor: <T>(name: string, work: Promise<T>) => Promise<T>;
  /** E.g. "before-quit +0 ms, will-quit +12 ms; waiting on: log, server", or "not asked to quit". */
  describe: () => string;
}

export function createQuitPath(now: () => number = () => performance.now()): QuitPath {
  let start: number | undefined;
  const steps: string[] = [];
  const pending = new Set<string>();
  const note = (name: string) => {
    if (start !== undefined) steps.push(`${name} +${Math.round(now() - start)} ms`);
  };
  return {
    begin() {
      if (start !== undefined) return note("before-quit again");
      start = now();
      note("before-quit");
    },
    step: note,
    waitFor(name, work) {
      pending.add(name);
      const settled = () => {
        pending.delete(name);
        note(`${name} done`);
      };
      work.then(settled, settled);
      return work;
    },
    describe() {
      if (start === undefined) return "not asked to quit";
      const waiting = pending.size > 0 ? `; waiting on: ${[...pending].join(", ")}` : "";
      return `${steps.join(", ")}${waiting}`;
    },
  };
}
