import { fork } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseServerMessage, type HostMessage } from "@featra/server/host-messages";
import { screen, type Wait } from "../../../../packages/server/test/terminal-journey.ts";
import { tempDir } from "../temp-dirs.ts";
import type { Installed } from "./install.ts";

/**
 * The installed app's own server process, started as the desktop host starts it (src/server-process.ts), with its
 * terminals driven over the host's channel (STORY-27, ADR 0077): the real node-pty from the installed `node_modules`.
 */

/** How long one step may take: a shell's first start on a busy CI machine is the slowest. */
const STEP_MS = 30_000;
const LOOK_EVERY_MS = 50;

/** The installed checks' wait: it ends before the test's own limit, and shows what the terminal did meanwhile. */
export const until: Wait = async (what, holds, detail) => {
  const late = Date.now() + STEP_MS;
  while (!holds()) {
    if (Date.now() > late) throw new Error(`Waited ${STEP_MS} ms for ${what}. ${detail()}`);
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
  }
};

type App = Pick<Installed, "platform" | "executable" | "appFolder">;
type Slice = "arm64" | "x86_64";

/** The program itself: the AppImage only unpacks and starts the one beside its `resources`. */
const program = ({ platform, executable, appFolder }: App) =>
  platform === "linux" ? join(dirname(dirname(appFolder)), "featra") : executable;

/** node-pty as installed: every file it ships, with `/`, and where it is. */
export async function ptyFiles({ appFolder }: App) {
  const root = join(appFolder, "node_modules", "node-pty");
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(root.length + 1));
  return { root, files: files.map((f) => f.replaceAll("\\", "/")) };
}

/** Whether every user may run `file`. */
export const executableByAll = async (file: string) => ((await stat(file)).mode & 0o111) === 0o111;

/** Starts the server, on macOS as `slice` of the universal app when one is named, for the project `dir`. */
export async function installedServer(app: App, dir: string, slice?: Slice) {
  const data = await tempDir("featra-data-");
  const child = fork(join(app.appFolder, "dist", "server.cjs"), [], {
    ...(slice ? { execPath: "arch", execArgv: [`-${slice}`, program(app)] } : { execPath: program(app), execArgv: [] }),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", FEATRA_DATA_DIR: data.dir },
    stdio: ["ignore", "ignore", "pipe", "ipc"],
    serialization: "json",
  });
  const send = (message: HostMessage) => child.connected && child.send(message);
  let problems = "";
  child.stderr?.setEncoding("utf8").on("data", (text: string) => (problems += text));
  let listening = false;
  let exited: { code: number | null } | undefined;
  child.once("exit", (code) => (exited = { code }));
  const shown = new Map<number, ReturnType<typeof screen>>();
  const ended = new Map<number, string>();
  child.on("message", (raw) => {
    const message = parseServerMessage(raw);
    if (message?.type === "listening") listening = true;
    if (message?.type === "failed") problems += message.error;
    if (message?.type === "terminalExit") ended.set(message.id, message.error ?? "");
    if (message?.type === "terminalOutput") {
      const { id, data: output } = message;
      shown.get(id)?.take(output, (answer) => send({ type: "terminalInput", id, data: answer }));
    }
  });
  send({ type: "start", token: "installed-terminal-check" });
  send({ type: "projects", seq: 1, dirs: [dir] });
  await until(
    "the installed server to listen",
    () => listening,
    () => problems,
  );

  return {
    /** Opens terminal `id`. What it shows ends with why it didn't start, if it didn't. */
    open(id: number, size: { cols: number; rows: number }) {
      const page = screen();
      shown.set(id, page);
      send({ type: "terminalOpen", id, dir, ...size });
      return {
        terminal: {
          write: (text: string) => send({ type: "terminalInput", id, data: text }),
          resize: (next: { cols: number; rows: number }) => send({ type: "terminalResize", id, ...next }),
        },
        output: () => `${page.text()}${ended.get(id) ?? ""}${problems}`,
        close: () => send({ type: "terminalClose", id }),
        /** Why it never started; "" when it did and has ended; undefined while it runs. */
        ended: () => ended.get(id),
      };
    },
    /** Quits as the app does: closing the channel tells the server to end. */
    quit: () => child.disconnect(),
    kill: () => child.kill("SIGKILL"),
    exited: () => exited,
    async dispose() {
      if (!exited) child.kill("SIGKILL");
      await until(
        "the installed server to end",
        () => exited !== undefined,
        () => problems,
      );
      await data.dispose();
    },
  };
}
