/**
 * What a user does in a terminal (STORY-27), for the server's own test and for the installed app's: the shell is real,
 * and so is all that runs in it. Only the page is stood in for: it answers the one question a console asks a terminal
 * as it starts, as xterm.js does. The others (where is the cursor?) go unanswered, which costs a console a second or so.
 */
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
// Not from until.ts, which only loads inside vitest: the installed app's check runs in Playwright.
import { until } from "@featra/tooling/waits";
import type { TerminalSize } from "../src/terminal.ts";

const PROGRAM = fileURLToPath(new URL("./terminal-program.cjs", import.meta.url));
const windows = process.platform === "win32";

/** Waits until `holds`. One with a limit says it waited for `what`, and the `detail`. */
export type Wait = (what: string, holds: () => boolean, detail: () => string) => Promise<void>;

/** In a unit test the hang guard ends a wait and names it. */
const unitWait: Wait = (_what, holds) => until(holds);
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The terminal under test, by whatever way it is reached. */
export interface TerminalUnderTest {
  write: (data: string) => void;
  resize: (size: TerminalSize) => void;
}

/** The page's side of a terminal: keeps its output, and answers "what are you?" (device attributes). */
export function screen() {
  let text = "";
  return {
    text: () => text,
    take(data: string, write: (data: string) => void) {
      if (data.includes("\u001b[c") || data.includes("\u001b[0c")) write("\u001b[?1;2c");
      text += data;
    },
  };
}

/** A line that runs the program, for any shell: each word is quoted, and Node is the one running this test. */
const line = (...args: string[]) => [process.execPath, PROGRAM, ...args].map((word) => `"${word}"`).join(" ");
const inBackground = (command: string) => (windows ? `start /b "" ${command}` : `${command} &`);

const said = ({ cols, rows }: TerminalSize) => `size=${cols}x${rows}.`;

/** Runs a command at one size and again at another: each prints the size it was given. */
export async function showsSize(
  terminal: TerminalUnderTest,
  output: () => string,
  first: TerminalSize,
  wait = unitWait,
) {
  const next = { cols: first.cols + 20, rows: first.rows + 6 };
  terminal.write(`${line("size")}\r`);
  await wait(said(first), () => output().includes(said(first)), output);
  terminal.resize(next);
  terminal.write(`${line("size")}\r`);
  await wait(said(next), () => output().includes(said(next)), output);
}

/** Types each line, waiting for the programs it starts; returns every program's process id by name. */
async function startPrograms<Name extends string>(
  terminal: TerminalUnderTest,
  output: () => string,
  lines: (dir: string) => [typed: string, starts: readonly Name[]][],
  wait: Wait,
) {
  const dir = await mkdtemp(join(tmpdir(), "featra-terminal-"));
  const pids: Record<string, number> = {};
  try {
    for (const [typed, names] of lines(dir)) {
      const files = names.map((name) => join(dir, `${name}.pid`));
      terminal.write(`${typed}\r`);
      await wait(names.join(", "), () => files.every((file) => existsSync(file)), output);
      for (const [i, name] of names.entries()) pids[name] = Number(await readFile(files[i]!, "utf8"));
    }
    return pids as Record<Name, number>;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Leaves programs running in it: one in the background, one in the front with another under it, and one whose parent has
 * ended. Returns their process ids.
 */
export const leaveRunning = (terminal: TerminalUnderTest, output: () => string, wait = unitWait) =>
  startPrograms<"background" | "tree" | "child" | "orphan">(
    terminal,
    output,
    (dir) => [
      [inBackground(line("run", dir, "background")), ["background"]],
      [line("tree", dir), ["tree", "child", "orphan"]],
    ],
    wait,
  );

/** Leaves a program running that doesn't end when its terminal hangs up. */
export const leaveStubborn = (terminal: TerminalUnderTest, output: () => string) =>
  startPrograms<"stubborn">(terminal, output, (dir) => [[line("run", dir, "stubborn"), ["stubborn"]]], unitWait);

/** Ends the shell with `exit` and keeps typing until its end is told, as a user who types on does. */
export async function typesPastExit(terminal: TerminalUnderTest, ended: () => boolean, wait = unitWait) {
  terminal.write("exit\r");
  const typed = () => {
    terminal.write("more\r");
    return ended();
  };
  await wait("the terminal's end", typed, () => "It hasn't ended.");
}

/**
 * Leaves a background program on macOS or Linux that stays when its terminal hangs up, and holds nothing of it open: the
 * system can give the next terminal the same device while a close still waits for this one.
 */
export const leaveHeld = (terminal: TerminalUnderTest, output: () => string) =>
  startPrograms<"stubborn">(
    terminal,
    output,
    (dir) => [[`${line("run", dir, "stubborn")} </dev/null >/dev/null 2>&1 &`, ["stubborn"]]],
    unitWait,
  );
/** Leaves a program in the background, and ends the shell with `exit`. */
export async function leaveAndExit(terminal: TerminalUnderTest, output: () => string, background: string) {
  const left = await startPrograms(
    terminal,
    output,
    (dir) => [[background.replace("{}", line("run", dir, "left")), ["left"]]],
    unitWait,
  );
  terminal.write("exit\r");
  return left;
}

/** Waits until none of `programs` runs any more; names those that do. */
export async function allGone(programs: Record<string, number>, wait = unitWait): Promise<void> {
  const left = () => Object.keys(programs).filter((name) => alive(programs[name]!));
  await wait(
    "every program to end",
    () => left().length === 0,
    () => `Still running: ${left().join(", ")}.`,
  );
}

/** Ends what a failed test left running. */
export function endLeft(programs: Record<string, number>): void {
  for (const pid of Object.values(programs)) if (alive(pid)) process.kill(pid, "SIGKILL");
}
