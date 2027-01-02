/** The user's terminals (STORY-27) with the real node-pty, the user's real shell and real programs in it. */
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Worker } from "node:worker_threads";
import * as nodePty from "node-pty";
import { afterEach, describe, expect, it, vi } from "vitest";
import { windowsParts } from "../src/terminal-pty.ts";
import { createTerminals, userShell, type Terminals } from "../src/terminal.ts";
import {
  allGone,
  alive,
  endLeft,
  leaveAndExit,
  leaveHeld,
  leaveRunning,
  leaveStubborn,
  screen,
  showsSize,
  typesPastExit,
} from "./terminal-journey.ts";
import { until } from "./until.ts";

const SIZE = { cols: 80, rows: 24 };
const noop = () => {};
const windows = process.platform === "win32";

let terminals: Terminals;
let left: Record<string, number> = {};
afterEach(async () => {
  vi.unstubAllEnvs();
  await terminals.endAll();
  endLeft(left);
  left = {};
});

/** Terminal `id`, open in the temporary folder. */
async function opened(id = 1) {
  const shown = screen();
  let exits = 0;
  await terminals.open(id, tmpdir(), SIZE, {
    output: (data) => shown.take(data, (answer) => terminals.write(id, answer)),
    exit: () => exits++,
  });
  const terminal = {
    write: (data: string) => terminals.write(id, data),
    resize: (size: typeof SIZE) => terminals.resize(id, size),
  };
  return { terminal, output: shown.text, exits: () => exits };
}

/** The real node-pty, whose terminals hide their inner agent. */
const spawnWithoutParts: typeof nodePty.spawn = (...args) =>
  new Proxy(nodePty.spawn(...args), {
    get(shell, key) {
      const value: unknown = key === "_agent" ? undefined : Reflect.get(shell, key, shell);
      return typeof value === "function" ? value.bind(shell) : value;
    },
  });

describe("a terminal", () => {
  it("runs commands at its size, and ends with everything it started", async () => {
    terminals = createTerminals();
    const { terminal, output, exits } = await opened();
    await showsSize(terminal, output, SIZE);
    left = await leaveRunning(terminal, output);
    expect(Object.values(left).every(alive)).toBe(true);

    await terminals.end(1);

    await allGone(left);
    await until(() => exits() === 1);
  });

  it("ends a program that ignores the terminal hanging up", async () => {
    terminals = createTerminals();
    const { terminal, output } = await opened();
    left = await leaveStubborn(terminal, output);
    await terminals.end(1);
    await allGone(left);
    expect(alive(left.stubborn!)).toBe(false);
  });

  it("tells once that its shell ended by itself, and takes nothing more", async () => {
    terminals = createTerminals();
    const { terminal, exits } = await opened();
    terminal.write("exit\r");
    await until(() => exits() === 1);
    terminal.write("more\r");
    terminal.resize({ cols: 90, rows: 30 });
    await terminals.end(1);
    expect(exits()).toBe(1);
  });

  it("ends with every other one when the app quits, and none opens after that", async () => {
    terminals = createTerminals();
    const one = await opened(1);
    const two = await opened(2);
    left = await leaveRunning(two.terminal, two.output);

    await terminals.endAll();

    await allGone(left);
    await until(() => one.exits() === 1 && two.exits() === 1);
    await expect(opened(3)).rejects.toThrow("Featra is quitting.");
  });

  it("takes what is asked of it while it opens: text, a size and its end", async () => {
    terminals = createTerminals();
    const shown = screen();
    let exits = 0;
    const on = {
      output: (data: string) => shown.take(data, (answer) => terminals.write(1, answer)),
      exit: () => exits++,
    };
    const opening = terminals.open(1, tmpdir(), SIZE, on);
    terminals.resize(1, { cols: 100, rows: 30 });
    terminals.write(1, "echo typed-early\r");
    await opening;
    await until(() => shown.text().includes("typed-early"));

    const second = terminals.open(2, tmpdir(), SIZE, { output: noop, exit: () => exits++ });
    await terminals.end(2);
    await second;
    await until(() => exits === 1);
    expect(exits).toBe(1);
  });

  it("isn't opened twice under one number", async () => {
    terminals = createTerminals();
    await opened(1);
    await expect(opened(1)).rejects.toThrow("Terminal 1 is open already.");
  });
});

describe("a terminal whose shell has ended", () => {
  it("takes no more typing, and the server goes on", async () => {
    terminals = createTerminals();
    for (const id of [1, 2, 3]) {
      const { terminal, exits } = await opened(id);
      await typesPastExit(terminal, () => exits() > 0);
      expect(exits()).toBe(1);
    }
  });

  it("shows all its last command wrote", async () => {
    terminals = createTerminals();
    const { terminal, output, exits } = await opened();
    terminal.write(windows ? "(for /L %i in (1,1,3000) do @echo row-%i.) & exit\r" : "seq -f 'row-%g.' 1 3000; exit\r");
    await until(() => exits() === 1);
    expect(output()).toContain("row-3000.");
  });

  it("gives its number free: a new one under it doesn't get the old one's end", async () => {
    terminals = createTerminals();
    const old = await opened(1);
    const closing = terminals.end(1);
    const { terminal, output, exits } = await opened(1);
    await closing;
    await showsSize(terminal, output, SIZE);
    expect([old.exits(), exits()]).toEqual([0, 0]);
  });
});

describe.runIf(windows)("on Windows, a terminal", () => {
  it("tells its end and ends what is left when its shell leaves a program running", async () => {
    terminals = createTerminals();
    const { terminal, output, exits } = await opened();
    left = await leaveAndExit(terminal, output, 'start /b "" {}');
    await until(() => exits() === 1);
    await allGone(left);
    expect(alive(left.left!)).toBe(false);
  });

  it("lets go of node-pty's thread, closed or ended by itself", async () => {
    terminals = createTerminals();
    const threads: Worker[] = [];
    const onWorker = (worker: Worker) => threads.push(worker);
    process.on("worker", onWorker);
    try {
      await opened(1);
      const two = await opened(2);
      await until(() => threads.length === 2);
      let ended = 0;
      for (const thread of threads) thread.once("exit", () => ended++);
      await terminals.end(1);
      two.terminal.write("exit\r");
      await until(() => ended === 2);
      expect(threads).toHaveLength(2);
    } finally {
      process.off("worker", onWorker);
    }
  });

  it("still runs without those parts of node-pty, and the log says so once", async () => {
    const logged: string[] = [];
    terminals = createTerminals({
      load: () => Promise.resolve({ ...nodePty, spawn: spawnWithoutParts }),
      log: (message) => logged.push(message),
    });
    const { terminal, output } = await opened(1);
    await showsSize(terminal, output, SIZE);
    await opened(2);
    expect(logged).toEqual([expect.stringContaining("node-pty lacks inner parts")]);
  });

  // What terminal-pty.ts reaches into. A new version of node-pty may have moved it: look there before changing this.
  it("finds the parts of node-pty it can't do without", async () => {
    const shell = nodePty.spawn("cmd.exe", ["/d", "/c", "exit"], { useConptyDll: true });
    const ended = new Promise((resolve) => shell.onExit(resolve));
    const parts = windowsParts(shell);
    expect(parts).not.toBeNull();
    let told = false;
    parts!.onShellEnd(() => (told = true));
    shell.onData((data) => data.includes("\u001b[c") && shell.write("\u001b[?1;2c"));
    await until(() => told);
    shell.kill();
    parts!.letGo();
    await ended;
  });
});

describe.skipIf(windows)("on macOS and Linux, closing a terminal", () => {
  it("leaves the next one alone, which may get the same terminal device", async () => {
    terminals = createTerminals();
    const first = await opened(1);
    left = await leaveHeld(first.terminal, first.output);
    const closing = terminals.end(1);
    await until(() => first.exits() === 1);
    const next = await opened(2);
    await closing;
    await showsSize(next.terminal, next.output, SIZE);
    expect(next.exits()).toBe(0);
    await allGone(left);
  });

  it.each([
    ["isn't there", null],
    ["hangs", "#!/bin/sh\nexec sleep 1000\n"],
  ])("ends its shell when `ps` %s", async (_how, ps) => {
    terminals = createTerminals();
    const { exits } = await opened();
    const bin = await mkdtemp(join(tmpdir(), "featra-ps-"));
    try {
      if (ps) {
        await writeFile(join(bin, "ps"), ps);
        await chmod(join(bin, "ps"), 0o755);
      }
      vi.stubEnv("PATH", ps ? `${bin}:${process.env.PATH}` : bin);
      await terminals.end(1);
      await until(() => exits() > 0);
      expect(exits()).toBe(1);
    } finally {
      await rm(bin, { recursive: true, force: true });
    }
  });
});

describe("the shell", () => {
  it("is the user's own, else the system's", () => {
    expect(userShell({ SHELL: "/bin/zsh" }, "darwin")).toBe("/bin/zsh");
    expect(userShell({}, "linux")).toBe("/bin/sh");
    expect(userShell({ ComSpec: "C:\\Windows\\system32\\cmd.exe" }, "win32")).toBe("C:\\Windows\\system32\\cmd.exe");
    expect(userShell({ SHELL: "/usr/bin/bash" }, "win32")).toBe("cmd.exe");
  });
});
