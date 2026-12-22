import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// BUG-11 and BUG-27: the real user32 helper, in a real Windows PowerShell, writes its steps to stderr, timed from its
// PowerShell's start, and still answers on stdout. Windows only: the e2e harness's helpers run nowhere else. No time
// limit of its own (BUG-28): a helper that never ends is named by the suite's hang guard.

const script = fileURLToPath(new URL("../e2e/user32-helper.ps1", import.meta.url));

describe.runIf(process.platform === "win32")("e2e harness: the user32 helper's steps (Windows)", () => {
  it("writes each step to stderr with its time, then answers ready and the commands on stdout", async () => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script],
      {
        windowsHide: true,
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.stdin.end("pid\n");
    const [status] = (await once(child, "close")) as [number | null];
    expect(status).toBe(0);
    const [ready, pid] = stdout.trim().split(/\r?\n/);
    expect(ready).toBe("ready");
    expect(Number(pid)).toBeGreaterThan(0);
    expect(stderr.trim().split(/\r?\n/)).toEqual([
      expect.stringMatching(/^\d+ ms: PowerShell is running user32-helper\.ps1$/),
      expect.stringMatching(/^\d+ ms: compiling the user32 bindings \(Add-Type\)$/),
      expect.stringMatching(/^\d+ ms: compiled$/),
      expect.stringMatching(/^\d+ ms: answering ready$/),
    ]);
  });
});
