import { type ChildProcess } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test, type ElectronApplication, type TestInfo } from "@playwright/test";
import { closeWithin, hungMessage, type CloseOutcome } from "./app-close.ts";
import { askInspector } from "./inspector-probe.ts";
import { logFolders } from "./kept-logs.ts";

/**
 * What a failed e2e test keeps of each app it launched (BUG-30): a screenshot of each window and the app's own trace,
 * with its actions, DOM snapshots and screencast, and its log (BUG-31). Playwright's `trace` option only records browser
 * contexts, not an Electron app, so the app is traced here, from launch until it closes. They are saved to the test's
 * output folder as `electron-<n>-window-<w>.png`, `electron-<n>.zip` and `electron-<n>-logs/`;
 * `preserveOutput: "failures-only"` drops them for a test that
 * passes. A test that fails or times out before it closes its app gets them too: the evidence fixture (`fixtures.ts`)
 * closes what it left running, after the test, when Playwright gives fixture teardown its own time.
 *
 * Every close is timed (BUG-84, `app-close.ts`): an app that doesn't close is ended, and the close fails saying where
 * it stuck. The log is copied once the close is over, so it shows how far the app's quit got.
 */

/** The annotation each kept file is named with, for the reporter and for tests. */
export const EVIDENCE = "app evidence";

type Annotation = { type: string; description?: string };

/** The files kept for a test, once each, from its annotations. */
export function keptFiles(...annotations: readonly (readonly Annotation[])[]): string[] {
  const all = annotations.flat();
  return [...new Set(all.flatMap((a) => (a.type === EVIDENCE && a.description ? [a.description] : [])))];
}

const SCREENSHOT_MS = 10_000;
let launches = 0;

/**
 * Each launched app not yet closed, with its process and what closes it keeping its evidence. The process is taken at
 * launch: Playwright drops the app as soon as its process exits, and reports it closed only on a later turn of the
 * event loop, so `app.process()` throws in between (BUG-55, BUG-47). `closing`: whether its close is under way.
 */
const openApps = new Map<
  ElectronApplication,
  { proc: ChildProcess; closing: () => boolean; shut: () => Promise<CloseOutcome> }
>();

/** Whether an app the test launched is still open, or still closing (BUG-38: its folders wait for it). */
export const appsOpen = () => openApps.size > 0;

/**
 * Screenshots taken while the test was still passing, when a spec closed its app: written only if the test then fails.
 * A spec that closes its app in `finally` after a failed step closes it before Playwright marks the test failed.
 */
let unsaved: { info: TestInfo; path: string; png: Buffer }[] = [];

const failing = (info: TestInfo) => info.status !== info.expectedStatus;

async function save(info: TestInfo, path: string, png: Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, png);
  name(info, path);
}

function name(info: TestInfo, path: string): void {
  info.annotations.push({ type: EVIDENCE, description: path });
}

/**
 * Copies the app's log folder (`<userData>/logs`, BUG-31) into the test's output as `electron-<n>-logs/`: the main
 * process's and the server's lines, such as a git command that failed. Nothing is kept when there is no log yet. With
 * FEATRA_E2E_LOG_DIR set, a copy is kept there too, for passing tests as well (`kept-logs.ts`). Returns the main
 * process log's last line, if it has one.
 */
async function keepLogs(info: TestInfo, userData: string, n: number): Promise<string | undefined> {
  const from = join(userData, "logs");
  const names = await readdir(from).catch(() => [] as string[]);
  const [output, ...kept] = logFolders(info.outputDir, n);
  let last: string | undefined;
  for (const file of names) {
    // Read first, so a log that can't be read leaves no empty folder behind.
    const bytes = await readFile(join(from, file)).catch(() => null);
    if (!bytes) continue;
    for (const folder of [output, ...kept]) {
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, file), bytes);
    }
    name(info, join(output, file));
    if (file === "main.log") last = bytes.toString("utf8").trimEnd().split("\n").at(-1);
  }
  return last;
}

/**
 * Run in the app's main process: what its event loop is waiting on, by kind, e.g. "FSReqCallback ×2, Timeout ×1"
 * (`process.getActiveResourcesInfo`). A quit whose log line or store writes never land shows file requests here.
 */
export function waitingOn(): string {
  const counts = new Map<string, number>();
  for (const r of process.getActiveResourcesInfo()) counts.set(r, (counts.get(r) ?? 0) + 1);
  return [...counts].map(([r, c]) => `${r} ×${c}`).join(", ") || "nothing";
}

/**
 * What a hung app's main process is asked, run there: what its event loop waits on (`waitingOn`), then how far its
 * quit got (`featraTest.quit`, the app's quit-path.ts), e.g. "FSReqCallback ×2; quit: before-quit +0 ms, will-quit
 * +9 ms".
 */
export const MAIN_STATE = `(${waitingOn.toString()})() + "; quit: " + (globalThis.featraTest?.quit?.() ?? "not known")`;

/** An error's message, its first line, with its cause's code: fetch's "fetch failed (ECONNREFUSED)". */
function said(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { code?: string; message?: string } | undefined;
  const why = cause ? ` (${cause.code ?? cause.message})` : "";
  return `${err.message.split("\n")[0]}${why}`;
}

/**
 * Asks the app's main process `MAIN_STATE`: through Playwright, or, once Playwright's close has dropped its connection
 * to it (it does as soon as it has asked the app to quit), through the app's inspector on `port` (BUG-84). `signal`:
 * the caller has given up.
 */
export async function askMain(
  app: Pick<ElectronApplication, "evaluate">,
  port: Promise<unknown>,
  signal?: AbortSignal,
): Promise<string> {
  try {
    return String(await app.evaluate(MAIN_STATE));
  } catch (err) {
    const at = await port;
    if (typeof at !== "number" || at <= 0) throw err;
    return askInspector(at, MAIN_STATE, { signal }).catch((direct: unknown) => {
      throw new Error(`${said(err)}; through its inspector: ${said(direct)}`, { cause: err });
    });
  }
}

/**
 * Starts tracing a launched app on the profile in `userData`; its `close` saves the evidence first, and fails if the
 * app doesn't close (BUG-84). Settles once tracing has started, or failed to: only a window opened after that gets DOM
 * snapshots (BUG-55).
 */
export function traceUntilClosed(app: ElectronApplication, userData: string): Promise<void> {
  const context = app.context();
  const started = context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const close = app.close.bind(app);
  const proc = app.process();
  // The main process's inspector port, for asking it once Playwright's close has dropped its connection (BUG-84).
  const port = app.evaluate(() => process.debugPort).catch(() => undefined);
  let closing: Promise<CloseOutcome> | undefined;
  let closed = false;
  const shut = (afterTest: boolean) => {
    if (!closing) {
      closing = closeKeeping(
        app,
        close,
        proc,
        started.then(() => context),
        afterTest,
        userData,
        port,
      );
      const over = () => {
        closed = true;
      };
      closing.then(over, over);
    }
    return closing;
  };
  openApps.set(app, { proc, closing: () => closing !== undefined && !closed, shut: () => shut(true) });
  // Kept until it has closed: a test that times out while its spec's close hangs leaves teardown that close to join.
  app.once("close", () => openApps.delete(app));
  app.close = async () => {
    const outcome = await shut(false);
    if (outcome.kind === "failed") throw outcome.error;
  };
  return started.then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Saves a screenshot of each shown window and the trace, closes the app (timed: `closeWithin`), then keeps its log and
 * names them all on the test for the reporter. The evidence is saved before the close is timed, so ending an app that
 * won't close can't cut off its trace. A hung close throws, with where it stuck.
 */
async function closeKeeping(
  app: ElectronApplication,
  close: () => Promise<void>,
  proc: ChildProcess,
  tracing: Promise<ReturnType<ElectronApplication["context"]>>,
  afterTest: boolean,
  userData: string,
  port: Promise<unknown>,
): Promise<CloseOutcome> {
  const info = test.info();
  launches += 1;
  const n = launches;
  const shots: { path: string; png: Buffer }[] = [];
  for (const [w, page] of app.windows().entries()) {
    // A hidden or minimised window (in the tray) draws no frame, so a screenshot of it would only wait.
    const shown = await page.evaluate(() => document.visibilityState === "visible").catch(() => false);
    if (!shown) continue;
    const png = await page.screenshot({ timeout: SCREENSHOT_MS }).catch(() => undefined);
    if (png) shots.push({ path: info.outputPath(`electron-${n}-window-${w + 1}.png`), png });
  }
  const now = afterTest || failing(info);
  for (const shot of shots) {
    if (now) await save(info, shot.path, shot.png);
    else unsaved.push({ info, ...shot });
  }
  const trace = info.outputPath(`electron-${n}.zip`);
  await tracing
    .then((context) => context.tracing.stop({ path: trace }))
    .then(
      () => name(info, trace),
      () => undefined,
    );
  // An app launched without a profile folder of its own (userData "") keeps its log where Electron put it.
  const logsIn = userData || (await app.evaluate(({ app: a }) => a.getPath("userData")).catch(() => ""));
  const outcome = await closeWithin(close, proc, {
    probe: (signal) => askMain(app, port, signal),
    stacksPath: info.outputPath(`electron-${n}-stacks.txt`),
  });
  const last = logsIn ? await keepLogs(info, logsIn, n) : undefined;
  if (outcome.kind === "hung") {
    if (outcome.stacks) name(info, outcome.stacks);
    throw new Error(hungMessage(outcome, last));
  }
  return outcome;
}

/**
 * Closes every app the test left running, after saving its evidence (BUG-30): a spec closes its app at the end of
 * `try`, so one that fails or times out never does. An app that exited on its own is skipped (BUG-47). One that
 * won't close is ended, and teardown then fails saying so (BUG-84). Then writes the screenshots a spec's own close
 * took if the test failed.
 */
export async function closeLeftRunning(): Promise<void> {
  const hung: unknown[] = [];
  for (const [app, { proc, closing, shut }] of openApps) {
    openApps.delete(app);
    // A close under way is joined even once the app has exited: Playwright's close can still be waiting on its
    // output (BUG-84). Otherwise an exited app is skipped (BUG-47).
    if (!closing() && (proc.exitCode !== null || proc.signalCode !== null)) continue;
    await shut().catch((err: unknown) => hung.push(err));
  }
  const held = unsaved;
  unsaved = [];
  for (const { info, path, png } of held) {
    if (failing(info)) await save(info, path, png);
  }
  throwAll(hung, "Apps the test left running didn't close");
}

/**
 * Throws what failed: the one error, or one error for several whose message holds each of theirs (BUG-38). Playwright
 * reports an error by its message and stack, so an `AggregateError`'s own `errors` would not be seen.
 */
export function throwAll(failed: readonly unknown[], what: string): void {
  if (failed.length === 1) throw failed[0];
  if (failed.length === 0) return;
  const each = failed.map((err, i) => `${i + 1}. ${err instanceof Error ? err.message : String(err)}`);
  throw new AggregateError(failed, `${what}:\n${each.join("\n")}`);
}
