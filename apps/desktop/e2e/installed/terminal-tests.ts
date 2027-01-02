import { join } from "node:path";
import {
  allGone,
  endLeft,
  leaveRunning,
  showsSize,
  typesPastExit,
} from "../../../../packages/server/test/terminal-journey.ts";
import { tempProject } from "../app.ts";
import { expect, test } from "../fixtures.ts";
import type { Installed } from "./install.ts";
import { machArchs } from "./platform-checks.ts";
import { executableByAll, installedServer, ptyFiles, until } from "./terminal.ts";

const mac = process.platform === "darwin";
const windows = process.platform === "win32";
/** A terminal's size as it opens. */
const SIZE = { cols: 80, rows: 24 };

/** The installed app's terminals (STORY-27, ADR 0077): part of the installed app's smoke test, which installed `app`. */
export function terminalTests(app: () => Installed): void {
  // The universal macOS app runs a terminal as each of its two processors.
  for (const slice of mac ? (["arm64", "x86_64"] as const) : [undefined])
    test(`a terminal runs in the installed app, and ends with everything it started${slice ? `, on ${slice}` : ""} (STORY-27)`, async () => {
      const project = await tempProject("version: 1\n");
      const server = await installedServer(app(), project.dir, slice);
      let left: Record<string, number> = {};
      try {
        const first = server.open(1, SIZE);
        await showsSize(first.terminal, first.output, SIZE, until);
        left = await leaveRunning(first.terminal, first.output, until);
        first.close();
        await allGone(left, until);
        await until("the terminal's end to be told", () => first.ended() !== undefined, first.output);
        expect(first.ended()).toBe("");

        // Typing on after `exit` ends that terminal only, not the server.
        const typed = server.open(3, SIZE);
        await typesPastExit(typed.terminal, () => typed.ended() !== undefined, until);
        expect(typed.ended()).toBe("");

        // Quitting ends the terminals too, before the server exits by itself.
        const second = server.open(2, SIZE);
        left = await leaveRunning(second.terminal, second.output, until);
        server.quit();
        await until("the server to exit", () => server.exited() !== undefined, second.output);
        expect(server.exited()).toEqual({ code: 0 });
        await allGone(left, until);
      } finally {
        endLeft(left);
        await server.dispose();
        await project.dispose();
      }
    });

  test("a server that is killed takes what runs in its terminals along (STORY-27)", async () => {
    const project = await tempProject("version: 1\n");
    const server = await installedServer(app(), project.dir);
    let left: Record<string, number> = {};
    try {
      const { terminal, output } = server.open(1, SIZE);
      left = await leaveRunning(terminal, output, until);
      server.kill();
      // On macOS and Linux the system hangs up what is in the front; the shell decides about its background jobs.
      const { background, ...front } = left as Awaited<ReturnType<typeof leaveRunning>>;
      await allGone(windows ? { background, ...front } : front, until);
    } finally {
      endLeft(left);
      await server.dispose();
      await project.dispose();
    }
  });

  test("the installed terminal library holds only this system's binaries, and no debug symbols (STORY-27)", async () => {
    const { root, files } = await ptyFiles(app());
    const others = files.filter((f) => !/^(lib\/.*\.js|package\.json|LICENSE)$/.test(f));
    expect(others.length).toBeGreaterThan(0);
    expect(others.filter((f) => !f.startsWith(`prebuilds/${process.platform}-`) || f.endsWith(".pdb"))).toEqual([]);
    if (!mac) return;
    for (const [folder, arch] of [
      ["darwin-arm64", "arm64"],
      ["darwin-x64", "x86_64"],
    ] as const)
      for (const name of ["pty.node", "spawn-helper"])
        expect(machArchs(join(root, "prebuilds", folder, name)), `${folder}/${name}`).toEqual([arch]);
    // Without this bit no terminal starts on macOS.
    expect(await executableByAll(join(root, "prebuilds", "darwin-arm64", "spawn-helper"))).toBe(true);
    expect(await executableByAll(join(root, "prebuilds", "darwin-x64", "spawn-helper"))).toBe(true);
  });
}
