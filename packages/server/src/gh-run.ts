/**
 * Runs the user's GitHub CLI (ADR 0031, STORY-11). Featra keeps no token: every GitHub call goes through `gh`, signed
 * in by the user. Arguments are fixed text or values checked before they get here (a PR URL, a branch name); text from
 * a card goes on standard input, never on the command line.
 */
import { exec, execFile } from "node:child_process";
import { isRecord } from "@featra/work-format/guards";
import { gitEnv, type Run } from "./git-run.ts";

export interface GhOptions {
  /** The GitHub CLI to run; the one on the PATH by default. */
  gh?: string;
  /** How long `gh` has to answer. */
  timeoutMs?: number;
  /** Text written to standard input. */
  input?: string;
  /** Told when what is wrong with a command changes: no answer, a failure, an unreadable answer, or none (BUG-88). */
  log?: (message: string) => void;
  /** Whether Featra has closed: then `gh` is asked nothing more (BUG-137). */
  ended?: () => boolean;
}

/** Characters cmd.exe reads even inside double quotes; an argument with one is not run on Windows. */
const UNSAFE_ON_WINDOWS = /["%^!\r\n]/;
/** An argument made only of these goes to cmd.exe as it is; any other is quoted. */
const PLAIN_ON_WINDOWS = /^[\w./:{}@+-]+$/;
const MAX_OUTPUT = 16 * 1024 * 1024;
/** How long `gh` has to answer unless told otherwise, as on a hung network. */
export const GH_TIMEOUT_MS = 15_000;

/**
 * The command line that runs `gh <args>` through cmd.exe, which a `.cmd` shim needs: the program quoted when its path
 * has a separator or a space, and each argument quoted unless it is plain. Null when a part has a character cmd.exe
 * reads even inside quotes, so it is never run.
 */
export function windowsCommand(gh: string, args: readonly string[]): string | null {
  if ([gh, ...args].some((a) => UNSAFE_ON_WINDOWS.test(a))) return null;
  const program = /[\\/ ]/.test(gh) ? `"${gh}"` : gh;
  return [program, ...args.map((a) => (PLAIN_ON_WINDOWS.test(a) ? a : `"${a}"`))].join(" ");
}

/** The `gh` command in `args` as the log names it: its fixed words, never what it was asked about. */
const nameOf = ([first = "", second = ""]: readonly string[]) =>
  first === "api" || first.startsWith("-") ? `gh ${first}` : `gh ${first} ${second}`;

/** What each `log` was last told is wrong with a command, by where it ran and what it asked, while it is. */
const troubles = new WeakMap<NonNullable<GhOptions["log"]>, Map<string, string>>();

/** Logs what is wrong with command `name`, asked as `key`, or null once nothing is: when that changes, not each time. */
export function noteTrouble(log: GhOptions["log"], key: string, name: string, trouble: string | null) {
  if (!log) return;
  const known = troubles.get(log) ?? new Map<string, string>();
  troubles.set(log, known);
  if ((known.get(key) ?? null) === trouble) return;
  if (trouble === null) known.delete(key);
  else known.set(key, trouble);
  log(`${name} ${trouble ?? "answered again"}`);
}

/** The same for `gh <args>` in `dir`. */
const note = (dir: string, args: readonly string[], log: GhOptions["log"], trouble: string | null) =>
  noteTrouble(log, [dir, ...args].join("\0"), nameOf(args), trouble);

/** Runs `gh <args>` in `dir`: what it answered, or in fixed words why there is no answer. */
function ask(dir: string, args: string[], { gh = "gh", timeoutMs = GH_TIMEOUT_MS, input, ended }: GhOptions) {
  return new Promise<Run | string>((resolve) => {
    if (ended?.()) return resolve("wasn't run: Featra is closing");
    const options = { cwd: dir, env: gitEnv(), timeout: timeoutMs, windowsHide: true, maxBuffer: MAX_OUTPUT };
    const done = (err: Error | null, stdout: string | Buffer, stderr: string | Buffer) => {
      const code = isRecord(err) ? err.code : 0;
      const killed = isRecord(err) && err.killed === true;
      if (err && (typeof code !== "number" || killed)) {
        // Killed with no error code of its own: by the time limit, not for printing too much.
        const late = killed && typeof code !== "string";
        return resolve(late ? `timed out after ${timeoutMs} ms` : "couldn't run");
      }
      resolve({ code: typeof code === "number" ? code : 0, stdout: String(stdout), stderr: String(stderr) });
    };
    // A .cmd shim on Windows needs the shell (`windowsCommand`).
    let child;
    if (process.platform === "win32") {
      const line = windowsCommand(gh, args);
      if (line === null) return resolve("wasn't run: it has a character cmd.exe would read");
      child = exec(line, options, done);
    } else child = execFile(gh, args, options, done);
    child.on("error", () => resolve("couldn't run"));
    if (input !== undefined) child.stdin?.end(input);
    else child.stdin?.end();
  });
}

/**
 * What `read` makes of `gh <args>`'s answer. Null, and logged in fixed words (never what `gh` printed), when it gave
 * none, or `read` made nothing of it: it failed, or printed something else.
 */
export async function ghRead<T>(
  dir: string,
  args: string[],
  options: GhOptions,
  read: (answer: Run) => T | null,
): Promise<T | null> {
  const answer = await ask(dir, args, options);
  if (typeof answer === "string") {
    note(dir, args, options.log, answer);
    return null;
  }
  const value = read(answer);
  const wrong = answer.code === 0 ? "gave an answer Featra couldn't read" : `exited ${answer.code}`;
  note(dir, args, options.log, value === null ? wrong : null);
  return value;
}

/** Runs `gh <args>` in `dir`, whatever its exit. Null, and logged, when it gave no answer (couldn't run, timed out). */
export const runGh = (dir: string, args: string[], options: GhOptions = {}): Promise<Run | null> =>
  ghRead(dir, args, options, (answer) => answer);

/** `gh <args>` printed JSON: what `read` makes of it; null, and logged, when it failed or printed something else. */
export function ghJson(dir: string, args: string[], options?: GhOptions): Promise<unknown>;
export function ghJson<T>(
  dir: string,
  args: string[],
  options: GhOptions,
  read: (value: unknown) => T | null,
): Promise<T | null>;
export function ghJson(
  dir: string,
  args: string[],
  options: GhOptions = {},
  read: (value: unknown) => unknown = (value) => value,
): Promise<unknown> {
  return ghRead(dir, args, options, ({ code, stdout }) => {
    if (code !== 0) return null;
    try {
      return read(JSON.parse(stdout));
    } catch {
      return null;
    }
  });
}
