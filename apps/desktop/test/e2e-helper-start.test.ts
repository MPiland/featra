import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Foreground from "../e2e/foreground.ts";

// BUG-11 and BUG-27: a PowerShell helper of the e2e harness that doesn't answer says why, and is stopped. Only the
// platform is faked: the processes (node:child_process), the clock and the OS name; foreground.ts is the real one.

class FakeChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  pid = 2868;
  kill = vi.fn<() => boolean>(() => {
    this.emit("exit", null, "SIGTERM");
    this.emit("close", null, "SIGTERM");
    return true;
  });
  /** Ends on its own, as PowerShell does after an error. */
  end(code: number) {
    this.emit("exit", code, null);
    this.emit("close", code, null);
  }
}

const { LISTED, spawned, execFile } = vi.hoisted(() => {
  const listed = "Its child processes: csc.exe (pid 4411).\nBusiest processes (% of one core): MsMpEng 96%, csc 40%.";
  return {
    LISTED: listed,
    spawned: [] as FakeChild[],
    execFile: vi.fn<(file: string, args: string[], options: object, done: ExecDone) => void>(
      (file, _args, _options, done) => done(null, file === "powershell.exe" ? `${listed}\n` : ""),
    ),
  };
});

type ExecDone = (e: (Error & { killed?: boolean }) | null, out: string) => void;

/** Holds the next listing of the helper's processes until the returned function lets it finish. */
function holdListing(): () => void {
  let done: ExecDone | undefined;
  execFile.mockImplementationOnce((_file, _args, _options, d) => (done = d));
  return () => done!(null, `${LISTED}\n`);
}

const taskkilled = () => execFile.mock.calls.some(([file]) => file === "taskkill");

vi.mock("node:child_process", () => ({
  spawn: vi.fn<() => FakeChild>(() => {
    const child = new FakeChild();
    spawned.push(child);
    return child;
  }),
  execFile,
  execFileSync: vi.fn<() => string>(() => ""),
}));

/** The helper answers `desktop` as the real one would, once asked. */
function answersDesktop(child: FakeChild) {
  child.stdin.on("data", (chunk: Buffer) => {
    if (chunk.toString() === "desktop\n") child.stdout.write("Default 8192 77 8192 10 Code\n");
  });
}

const platform = process.platform;
let foreground: typeof Foreground;

beforeEach(async () => {
  vi.useFakeTimers({ now: 0 });
  Object.defineProperty(process, "platform", { value: "win32" });
  vi.stubEnv("WSL_DISTRO_NAME", "");
  vi.resetModules();
  spawned.length = 0;
  execFile.mockClear();
  foreground = await import("../e2e/foreground.ts");
});

afterEach(() => {
  foreground.stopHelper();
  Object.defineProperty(process, "platform", { value: platform });
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const steps = "690 ms: PowerShell is running user32-helper.ps1\n712 ms: compiling the user32 bindings (Add-Type)\n";

/** Settles `promise` while the fake clock runs `ms` on. */
async function after<T>(ms: number, promise: Promise<T>): Promise<T> {
  const settled = promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.advanceTimersByTimeAsync(ms);
  const result = await settled;
  if ("error" in result) throw result.error;
  return result.value;
}

describe("e2e harness: the user32 helper", () => {
  it("that doesn't answer ready fails with its steps, its children and the busiest processes, and is stopped", async () => {
    const asked = foreground.desktopState();
    spawned[0]!.stderr.write(steps);
    await expect(after(15_000, asked)).rejects.toThrow(
      new Error(
        `The user32 helper didn't answer "ready" in 15000 ms: the user32 helper (pid 2868) was still running after ` +
          `15000 ms. Its stderr:\n${steps.trimEnd()}\n${LISTED}\nIt was stopped, with its child processes.`,
      ),
    );
    expect(execFile).toHaveBeenCalledWith(
      "taskkill",
      ["/PID", "2868", "/T", "/F"],
      expect.anything(),
      expect.anything(),
    );
    expect(spawned[0]!.kill).toHaveBeenCalled();
  });

  it("that failed to start is replaced by a new one on the next call", async () => {
    await expect(after(15_000, foreground.desktopState())).rejects.toThrow(/didn't answer "ready"/);
    const again = foreground.desktopState();
    expect(spawned).toHaveLength(2);
    answersDesktop(spawned[1]!);
    spawned[1]!.stdout.write("ready\n");
    await expect(after(0, again)).resolves.toMatchObject({ inputDesktop: "Default" });
  });

  it("that ends before answering says how it ended, with its stderr", async () => {
    const asked = foreground.desktopState();
    spawned[0]!.stderr.write(`${steps}Add-Type : Cannot add type. Compilation errors occurred.\n`);
    await vi.advanceTimersByTimeAsync(900);
    spawned[0]!.end(1);
    await expect(asked).rejects.toThrow(
      new Error(
        `The user32 helper (pid 2868) exited with code 1 after 900 ms. Its stderr:\n${steps}` +
          "Add-Type : Cannot add type. Compilation errors occurred.",
      ),
    );
  });

  it("that answers ready slowly logs its steps, so CI shows how close it came", async () => {
    const log = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const asked = foreground.desktopState();
    spawned[0]!.stderr.write(steps);
    await vi.advanceTimersByTimeAsync(7_000);
    answersDesktop(spawned[0]!);
    spawned[0]!.stdout.write("ready\n");
    await after(0, asked);
    expect(log).toHaveBeenCalledWith(
      `e2e: the user32 helper answered after 7000 ms, slower than 5000 ms. Its stderr:\n${steps.trimEnd()}\n`,
    );
  });

  it("that doesn't answer a command after ready is stopped too, and the next call starts a new one", async () => {
    const asked = foreground.desktopState();
    spawned[0]!.stdout.write("ready\n");
    await expect(after(15_000, asked)).rejects.toThrow(
      new Error(
        `The user32 helper didn't answer "desktop" in 15000 ms: the user32 helper (pid 2868) was still running after ` +
          `15000 ms. It wrote nothing to stderr.\n${LISTED}\nIt was stopped, with its child processes.`,
      ),
    );
    expect(spawned[0]!.kill).toHaveBeenCalled();
    const again = foreground.desktopState();
    expect(spawned).toHaveLength(2);
    answersDesktop(spawned[1]!);
    spawned[1]!.stdout.write("ready\n");
    await expect(after(0, again)).resolves.toMatchObject({ inputDesktop: "Default" });
  });

  it("whose ready comes after it timed out doesn't log it as answered", async () => {
    const log = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const asked = foreground.desktopState();
    const release = holdListing();
    await vi.advanceTimersByTimeAsync(15_000);
    spawned[0]!.stdout.write("ready\n");
    await vi.advanceTimersByTimeAsync(0);
    release();
    await expect(after(0, asked)).rejects.toThrow(/didn't answer "ready"/);
    expect(log.mock.calls.filter(([text]) => String(text).includes("answered after"))).toEqual([]);
  });
});

describe("e2e harness: a helper being reported", () => {
  it("that ends while its processes are listed isn't killed by its pid, which may be another process's by then", async () => {
    const { watchHelper } = await import("../e2e/helper-process.ts");
    const child = new FakeChild();
    const release = holdListing();
    const report = watchHelper("the user32 helper", child as never, () => 900).failure("It didn't answer");
    await vi.advanceTimersByTimeAsync(0);
    child.end(0);
    release();
    await expect(report).resolves.toEqual(
      new Error(
        `It didn't answer: the user32 helper (pid 2868) exited with code 0 after 0 ms. It wrote nothing to stderr.\n` +
          LISTED,
      ),
    );
    expect(taskkilled()).toBe(false);
  });

  it("whose processes can't be listed in time says so, not the whole command line", async () => {
    const { watchHelper } = await import("../e2e/helper-process.ts");
    execFile.mockImplementationOnce((_file, _args, _options, done) =>
      done(
        Object.assign(new Error("Command failed: powershell.exe -NoProfile -Command $c = Get-CimInstance"), {
          killed: true,
        }),
        "",
      ),
    );
    const report = await watchHelper("the user32 helper", new FakeChild() as never, () => 0).failure(
      "It didn't answer",
    );
    expect(report.message).toBe(
      "It didn't answer: the user32 helper (pid 2868) was still running after 0 ms. It wrote nothing to stderr.\n" +
        "They couldn't be listed: it didn't finish within 10 s.\nIt was stopped, with its child processes.",
    );
  });
});

describe("e2e harness: the busy-user window", () => {
  it("that doesn't open in 15 s fails with its steps, its children and the busiest processes, and is stopped", async () => {
    const opening = foreground.busyUserInFront();
    const busy = "560 ms: PowerShell is running busy-user.ps1\n570 ms: loading Windows Forms\n";
    spawned[0]!.stderr.write(busy);
    await expect(after(15_000, opening)).rejects.toThrow(
      new Error(
        "The busy-user window didn't open in 15 s: the busy-user window (pid 2868) was still running after 15000 ms. " +
          `Its stderr:\n${busy.trimEnd()}\n${LISTED}\nIt was stopped, with its child processes.`,
      ),
    );
    expect(execFile).toHaveBeenCalledWith(
      "taskkill",
      ["/PID", "2868", "/T", "/F"],
      expect.anything(),
      expect.anything(),
    );
  });

  it("whose line comes while it is being stopped for not opening fails, and isn't used", async () => {
    const opening = foreground.busyUserInFront();
    let outcome: unknown = "pending";
    opening.then(
      () => (outcome = "opened"),
      (e: unknown) => (outcome = e),
    );
    const release = holdListing();
    await vi.advanceTimersByTimeAsync(15_000);
    spawned[0]!.stdout.write("busy 1234 5678\n");
    await vi.advanceTimersByTimeAsync(0);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(outcome).toEqual(
      new Error(
        "The busy-user window didn't open in 15 s: the busy-user window (pid 2868) was still running after 15000 ms. " +
          `It wrote nothing to stderr.\n${LISTED}\nIt was stopped, with its child processes.`,
      ),
    );
  });

  it("that ends before opening says how it ended, with its stderr", async () => {
    const opening = foreground.busyUserInFront();
    spawned[0]!.stderr.write("Add-Type : Cannot add type.\n");
    await vi.advanceTimersByTimeAsync(0);
    spawned[0]!.end(1);
    await expect(opening).rejects.toThrow(
      new Error(
        "The busy-user window (pid 2868) exited with code 1 after 0 ms. Its stderr:\nAdd-Type : Cannot add type.",
      ),
    );
  });
});
