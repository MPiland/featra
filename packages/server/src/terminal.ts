/**
 * The user's terminals (STORY-27, ADR 0077), in the server process: each is a pseudoterminal (node-pty) with a shell in
 * a project's folder. node-pty is loaded when the first one opens.
 */
import { basename } from "node:path";
import type * as NodePty from "node-pty";
import { agentEnv } from "./claude-provider.ts";
import { gitEnv } from "./git-run.ts";
import { endProcesses } from "./terminal-end.ts";
import { windowsParts } from "./terminal-pty.ts";

export interface TerminalSize {
  cols: number;
  rows: number;
}

export interface TerminalEvents {
  output: (data: string) => void;
  /** Its shell has ended, by itself or because Featra ended it. */
  exit: () => void;
}

export interface Terminal {
  write: (data: string) => void;
  resize: (size: TerminalSize) => void;
  /** Ends the shell and what it started; settles once they were told to end. */
  end: () => Promise<void>;
}

/** The shell a terminal runs: the user's own, or the system's when none is set. */
export const userShell = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform) =>
  platform === "win32" ? env.ComSpec || "cmd.exe" : env.SHELL || "/bin/sh";

/**
 * How long a terminal being ended waits for its shell to have started, which node-pty tells with its first output. Well
 * under the time the desktop gives a quitting server.
 */
const START_MS = 1_500;

type Pty = typeof NodePty;

const noop = () => {};

/** `over` is told when nothing more can be done in it: its shell or its pipes ended, and it is to be let go. */
function start(
  pty: Pty,
  dir: string,
  { cols, rows }: TerminalSize,
  on: TerminalEvents & { over: () => void; partsMissing: () => void },
): Terminal {
  const windows = process.platform === "win32";
  const env = agentEnv(gitEnv());
  const file = userShell(env);
  const shell = pty.spawn(file, [], {
    name: "xterm-256color",
    cols,
    rows,
    cwd: dir,
    env: { ...env, TERM: "xterm-256color", COLORTERM: "truecolor" },
    // Windows: the console host that comes with node-pty. With the system's own, closing a terminal looks up process ids
    // to kill after the fact, and leaves running what lost its parent (ADR 0077).
    useConptyDll: true,
  });
  const parts = windows ? windowsParts(shell) : null;
  if (windows && !parts) on.partsMissing();
  let exited = false;
  let began: () => void = noop;
  const started = new Promise<void>((resolve) => {
    began = resolve;
  });
  shell.onData((data) => {
    began();
    on.output(data);
  });
  const ended = () => {
    exited = true;
    began();
    on.over();
  };
  shell.onExit(() => {
    ended();
    on.exit();
  });
  parts?.onShellEnd(ended);
  parts?.onPipeError(on.over);
  let ending: Promise<void> | undefined;
  async function end() {
    // On Windows the shell has no process id before then, and node-pty holds back a close.
    if (windows) {
      let late: NodeJS.Timeout | undefined;
      await Promise.race([started, new Promise((resolve) => (late = setTimeout(resolve, START_MS)))]);
      clearTimeout(late);
    }
    if (!exited && shell.pid > 0) await endProcesses(shell.pid, basename(file), () => exited);
    // Closes the console, which ends what is still attached to it, and lets go of node-pty's pipes and thread.
    if (windows) {
      shell.kill();
      parts?.letGo();
    }
  }
  function resize(size: TerminalSize) {
    if (exited || ending) return;
    try {
      shell.resize(size.cols, size.rows);
    } catch {
      /* its shell is ending, which is told next */
    }
  }
  return {
    write: (data) => {
      if (!exited && !ending) shell.write(data);
    },
    // Until a Windows shell has started, node-pty would keep this for later, where its error reaches nobody.
    resize: (size) => (windows ? void started.then(() => resize(size)) : resize(size)),
    end: () => (ending ??= end()),
  };
}

export interface TerminalsDeps {
  /** Loads node-pty; its failure is what `open` rejects with. */
  load?: () => Promise<Pty>;
  /** The host's log. */
  log?: (message: string) => void;
}

/** The terminals open now, by the number the asker gave each. What is asked of one still opening waits for it. */
export function createTerminals({ load = () => import("node-pty"), log = noop }: TerminalsDeps = {}) {
  const open = new Map<number, Promise<Terminal>>();
  /** Those ending, whose processes may still run. */
  const ending = new Set<Promise<void>>();
  let closed = false;
  let saidMissing = false;
  /** Said once: each terminal would say the same. */
  function partsMissing() {
    if (saidMissing) return;
    saidMissing = true;
    log("This node-pty lacks inner parts Featra uses: typing just after `exit` may end the server (terminal-pty.ts).");
  }

  function end(id: number): Promise<void> {
    const terminal = open.get(id);
    if (!terminal) return Promise.resolve();
    open.delete(id);
    // One that couldn't start has nothing to end.
    const gone = terminal.then((t) => t.end(), noop);
    ending.add(gone);
    return gone.finally(() => ending.delete(gone));
  }

  return {
    has: (id: number) => open.has(id),
    /** Opens terminal `id` in `dir`. Rejects when it can't, and once Featra is quitting. */
    async open(id: number, dir: string, size: TerminalSize, on: TerminalEvents): Promise<void> {
      if (open.has(id)) throw new Error(`Terminal ${id} is open already.`);
      // Once its number is another's, what is left of this one is nobody's news.
      const current = () => (open.get(id) ?? terminal) === terminal;
      const terminal = load().then((pty) => {
        if (closed) throw new Error("Featra is quitting.");
        return start(pty, dir, size, {
          output: (data) => void (current() && on.output(data)),
          exit: () => void (current() && on.exit()),
          partsMissing,
          over: () => void (open.get(id) === terminal && end(id)),
        });
      });
      open.set(id, terminal);
      try {
        await terminal;
      } catch (err) {
        if (open.get(id) === terminal) open.delete(id);
        throw err;
      }
    },
    write: (id: number, data: string) => void open.get(id)?.then((t) => t.write(data), noop),
    resize: (id: number, size: TerminalSize) => void open.get(id)?.then((t) => t.resize(size), noop),
    /** Ends terminal `id` with everything it started. */
    end,
    /** Ends every terminal, and opens none from now on: the app is quitting. */
    async endAll(): Promise<void> {
      closed = true;
      for (const id of open.keys()) void end(id);
      await Promise.allSettled(ending);
    },
  };
}
export type Terminals = ReturnType<typeof createTerminals>;
