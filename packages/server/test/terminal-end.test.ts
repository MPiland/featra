/** Which processes are a terminal's on macOS and Linux (STORY-27), from what `ps` lists. */
import { describe, expect, it } from "vitest";
import { parseProcesses, stillRunning, terminalProcesses, type Listed } from "../src/terminal-end.ts";

const LINUX = [
  "    1     0 ? Thu Dec 31 18:00:00 2026",
  "  900     1 ? Thu Dec 31 18:00:00 2026",
  " 1000   900 pts/3 Thu Dec 31 18:00:00 2026",
  " 1001  1000 pts/3 Thu Dec 31 18:00:00 2026",
  " 1002  1001 pts/3 Thu Dec 31 18:00:00 2026",
  " 1003     1 pts/3 Thu Dec 31 18:00:00 2026",
  " 1004  1000 ? Thu Dec 31 18:00:00 2026",
  " 1005     1 ? Thu Dec 31 18:00:00 2026",
  " 2000   900 pts/4 Thu Dec 31 18:00:00 2026",
  " 2001  2000 pts/4 Thu Dec 31 18:00:00 2026",
].join("\n");
const pids = (out: string, shell: number, owner: number) =>
  terminalProcesses(parseProcesses(out), shell, owner).map((p) => p.pid);

describe("a terminal's processes", () => {
  it("are those on its terminal, whatever their group or parent, and those under its shell without one", () => {
    expect(pids(LINUX, 1000, 900)).toEqual([1000, 1001, 1002, 1003, 1004]);
  });

  it("are only those under the shell when it has no terminal, as macOS writes it too", () => {
    const mac = [
      "900 1 ?? Thu Dec 31 18:00:00 2026",
      "1000 900 ?? Thu Dec 31 18:00:00 2026",
      "1001 1000 ?? Thu Dec 31 18:00:00 2026",
      "1002 1 ?? Thu Dec 31 18:00:00 2026",
    ].join("\n");
    expect(pids(mac, 1000, 900)).toEqual([1000, 1001]);
  });

  it("are none when the shell has ended, or its number is another process's since", () => {
    expect(pids(LINUX, 1234, 900)).toEqual([]);
    expect(pids(LINUX, 1003, 900)).toEqual([]);
  });
});

/** Processes by number: parent, terminal and the second they started at. */
const table = (rows: Record<number, [parent: number, tty: string | null, second: number]>): Listed[] =>
  Object.entries(rows).map(([pid, [parent, tty, second]]) => ({
    pid: Number(pid),
    parent,
    tty,
    started: second * 1000,
  }));

describe("what still runs of a terminal being closed", () => {
  const known = new Map(table({ 1000: [900, "pts/3", 10], 1001: [1, "pts/3", 20] }).map((p) => [p.pid, p]));
  const left = (rows: Parameters<typeof table>[0]) => stillRunning(table(rows), known, 1000).map((p) => p.pid);

  it("isn't the next terminal, which has the same device once the shell has ended", () => {
    expect(left({ 1001: [1, null, 20], 3000: [900, "pts/3", 60], 3001: [3000, "pts/3", 61] })).toEqual([1001]);
  });

  it("isn't another process that has one's number since", () => {
    expect(left({ 1000: [900, "pts/3", 60], 1001: [1, "pts/5", 61], 3000: [900, "pts/3", 62] })).toEqual([]);
  });

  it("is what began meanwhile too: under one of them, or on the terminal while its shell runs", () => {
    expect(left({ 1000: [900, "pts/3", 11], 3000: [1, "pts/3", 60] })).toEqual([1000, 3000]);
    expect(left({ 1001: [1, null, 20], 3000: [1001, null, 60] })).toEqual([1001, 3000]);
  });
});
