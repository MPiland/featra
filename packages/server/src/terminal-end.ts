/**
 * Ends what a terminal started (STORY-27, ADR 0077): its shell and every program under it, on each system's own terms.
 *
 * - Windows: the shell's process tree. What left the tree (a program whose parent ended) goes when the console closes.
 * - macOS and Linux: an interactive shell gives each job a process group of its own, so the shell's group isn't enough.
 *   Every process on the shell's terminal, or under the shell, is hung up, and killed if it stays. Once the shell has
 *   ended, another terminal may have that terminal's name, so from then on only the processes seen before count, by
 *   number and start time, and those under them.
 *
 * A process that both left the terminal and lost its parent (a daemon) can't be told from any other, and stays.
 */
import { execFile } from "node:child_process";

/** How long a program that was hung up has to end by itself, so a shell can save its history. */
export const HANG_UP_MS = 1_000;
const LOOK_EVERY_MS = 25;
/** How long a system command may take, so one that hangs can't hold up a close, or the quit of the whole app. */
const COMMAND_MS = { ps: 1_000, taskkill: 2_000 };

/** A process as `ps` lists it. */
export interface Listed {
  pid: number;
  parent: number;
  /** Its terminal, as `ps` names it; null when it has none. */
  tty: string | null;
  /** When it started, in ms, to the second. */
  started: number;
}

/** What a command printed; null when it failed, took too long or isn't there. */
const printed = (command: keyof typeof COMMAND_MS, args: readonly string[]) =>
  new Promise<string | null>((resolve) => {
    const options = {
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      timeout: COMMAND_MS[command],
      killSignal: "SIGKILL",
      // `ps` writes dates in the user's language otherwise.
      env: { ...process.env, LC_ALL: "C" },
    } as const;
    execFile(command, [...args], options, (err, stdout) => resolve(err ? null : stdout));
  });

/** The rows of `ps -A -o pid=,ppid=,tty=,lstart=`. A process with no terminal has `?`, or `??` on macOS. */
export function parseProcesses(out: string): Listed[] {
  return out.split("\n").flatMap((line) => {
    const [, pid, parent, tty, start] = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S.*)$/.exec(line) ?? [];
    const started = Date.parse(start ?? "");
    if (!pid || !parent || !tty || Number.isNaN(started)) return [];
    return [{ pid: Number(pid), parent: Number(parent), tty: /^[?-]+$/.test(tty) ? null : tty, started }];
  });
}

/** The numbers in `roots` and of every process under them. */
function withUnder(all: readonly Listed[], roots: Iterable<number>): Set<number> {
  const under = new Set(roots);
  for (let size = 0; size !== under.size;) {
    size = under.size;
    for (const p of all) if (under.has(p.parent)) under.add(p.pid);
  }
  return under;
}

/**
 * The processes of the terminal whose shell is `shell`: those on its terminal, and those under it. None unless the shell
 * is `owner`'s own child: another process may have its number once it has ended.
 */
export function terminalProcesses(all: readonly Listed[], shell: number, owner: number): Listed[] {
  const root = all.find((p) => p.pid === shell && p.parent === owner);
  if (!root) return [];
  const under = withUnder(all, [shell]);
  return all.filter((p) => under.has(p.pid) || (root.tty !== null && p.tty === root.tty));
}

/** `ps` may round a start time up once and down the next time. */
const ROUNDING_MS = 2_000;

/**
 * What still runs of `known`, a terminal's processes seen earlier, and what began under them since. While the shell is
 * among them its terminal is still its own, so what began on that counts too.
 */
export function stillRunning(all: readonly Listed[], known: ReadonlyMap<number, Listed>, shell: number): Listed[] {
  const same = all.filter((p) => Math.abs(p.started - (known.get(p.pid)?.started ?? Infinity)) <= ROUNDING_MS);
  const under = withUnder(
    all,
    same.map((p) => p.pid),
  );
  const tty = same.find((p) => p.pid === shell)?.tty ?? null;
  return all.filter((p) => under.has(p.pid) || (tty !== null && p.tty === tty));
}

async function listed(): Promise<Listed[] | null> {
  const out = await printed("ps", ["-A", "-o", "pid=,ppid=,tty=,lstart="]);
  return out === null ? null : parseProcesses(out);
}

function signal(pid: number, name: NodeJS.Signals) {
  try {
    process.kill(pid, name);
  } catch {
    /* already gone */
  }
}

const pause = () => new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));

/** Ends the shell alone: what runs in its front is then hung up by the system. */
async function endShell(shell: number, ended: () => boolean): Promise<void> {
  if (ended()) return;
  signal(shell, "SIGHUP");
  signal(shell, "SIGCONT");
  const until = Date.now() + HANG_UP_MS;
  while (!ended() && Date.now() < until) await pause();
  if (!ended()) signal(shell, "SIGKILL");
}

async function endUnix(shell: number, ended: () => boolean): Promise<void> {
  let left = terminalProcesses((await listed()) ?? [], shell, process.pid);
  // `ps` isn't there or can't tell.
  if (left.length === 0) return endShell(shell, ended);
  for (const { pid } of left) signal(pid, "SIGHUP");
  // A job stopped with Ctrl+Z hears the hang-up only once it goes on.
  for (const { pid } of left) signal(pid, "SIGCONT");
  const known = new Map<number, Listed>();
  const until = Date.now() + HANG_UP_MS;
  for (;;) {
    for (const p of left) known.set(p.pid, p);
    const now = await listed();
    if (now) left = stillRunning(now, known, shell);
    if (left.length === 0) return;
    if (Date.now() >= until) {
      for (const { pid } of left) signal(pid, "SIGKILL");
      return;
    }
    await pause();
  }
}

/**
 * Ends the shell `pid`, started from the program named `program`, with what runs under it. `ended` says whether that
 * shell has ended, after which its number may be another program's. On Windows node-pty holds the
 * process open until just before it tells that, so it's very unlikely that `taskkill` finds another program under the
 * number; the program's name is checked too.
 */
export async function endProcesses(pid: number, program: string, ended: () => boolean): Promise<void> {
  if (process.platform !== "win32") return endUnix(pid, ended);
  await printed("taskkill", ["/pid", String(pid), "/T", "/F", "/FI", `IMAGENAME eq ${program}`]);
}
