import { execFile, type ChildProcess } from "node:child_process";

/**
 * A PowerShell helper of the e2e harness (`user32-helper.ps1`, `busy-user.ps1`), watched so that one that doesn't
 * answer says why (BUG-11, BUG-27). Each helper writes its steps to stderr with the time since its PowerShell started
 * (`helper-steps.ps1`). A failure carries those steps, whether the helper is still running or how it ended, and on
 * Windows its child processes (a compiler still running under Add-Type) and the busiest processes on the machine; the
 * helper is then stopped with its children, so a start failure doesn't also show as a teardown leak.
 */

/** The end of a helper's stderr that is kept: its steps and any PowerShell error. */
const KEPT_STDERR = 4_000;
/** A first answer slower than this is logged with the helper's steps, so CI shows how close a start came to failing. */
export const SLOW_ANSWER_MS = 5_000;
/** How long listing the helper's children and the busiest processes may take, on a machine that is already slow. */
const LIST_TIMEOUT_MS = 10_000;
/** Windows PowerShell's arguments before a helper's script path: no profile, no prompts, any execution policy. */
export const POWERSHELL_FILE = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"] as const;

export interface WatchedHelper {
  /** Its pid, whether it is still running or how it ended, after how long, then its stderr. */
  state: () => string;
  /** Call on its first answer: one that took longer than SLOW_ANSWER_MS is logged with the helper's steps. */
  answered: () => void;
  /** The error for a helper that didn't answer: `message`, its state and what it was waiting on; it is stopped. */
  failure: (message: string) => Promise<Error>;
}

/** Lists the helper's children and the five busiest processes, in one PowerShell (Windows only). */
const LIST_SCRIPT = (pid: number) =>
  `$c = Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | ForEach-Object { "$($_.Name) (pid $($_.ProcessId))" }; ` +
  `"Its child processes: $(if ($c) { $c -join ', ' } else { 'none' })."; ` +
  `$b = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -notin '_Total', 'Idle' } | ` +
  `Sort-Object PercentProcessorTime -Descending | Select-Object -First 5 | ForEach-Object { "$($_.Name) $($_.PercentProcessorTime)%" }; ` +
  `"Busiest processes (% of one core): $($b -join ', ')."`;

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: "utf8", timeout: LIST_TIMEOUT_MS, windowsHide: true }, (error, stdout) => {
      if (!error) resolve(stdout.trim());
      // A timed-out command's message is the whole command line: say what happened instead.
      else if (error.killed) resolve(`They couldn't be listed: it didn't finish within ${LIST_TIMEOUT_MS / 1000} s.`);
      else resolve(`They couldn't be listed: ${error.message.split("\n")[0]}`);
    });
  });
}

export function watchHelper(name: string, child: ChildProcess, now: () => number = Date.now): WatchedHelper {
  const started = now();
  let stderr = "";
  let ended: string | undefined;
  let logged = false;
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-KEPT_STDERR);
  });
  child.once("exit", (code, signal) => {
    ended = signal ? `was ended by ${signal}` : `exited with code ${code}`;
  });
  const steps = () => (stderr.trim() ? `Its stderr:\n${stderr.trimEnd()}` : "It wrote nothing to stderr.");
  const state = () =>
    `(pid ${child.pid ?? "none"}) ${ended ?? "was still running"} after ${now() - started} ms. ${steps()}`;
  return {
    state,
    answered: () => {
      const ms = now() - started;
      if (logged || ms <= SLOW_ANSWER_MS) return;
      logged = true;
      process.stdout.write(`e2e: ${name} answered after ${ms} ms, slower than ${SLOW_ANSWER_MS} ms. ${steps()}\n`);
    },
    failure: async (message) => {
      const running = ended === undefined;
      const report = `${message}: ${name} ${state()}`;
      if (!running || process.platform !== "win32" || child.pid === undefined) {
        child.kill();
        return new Error(report);
      }
      const listed = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", LIST_SCRIPT(child.pid)]);
      // Listing can take seconds: one that ended meanwhile is reported as it ended, and its pid, which Windows may have
      // given another process by now, isn't killed.
      if (ended !== undefined) return new Error(`${message}: ${name} ${state()}\n${listed}`);
      // Its children too: a compiler Add-Type started would otherwise outlive it.
      await run("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
      child.kill();
      return new Error(`${report}\n${listed}\nIt was stopped, with its child processes.`);
    },
  };
}
