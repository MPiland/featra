/**
 * Asks an app's main process a question through its Node inspector, on a connection of the harness's own (BUG-84).
 * Playwright's close drops its own connection to the main process as soon as it has asked the app to quit, so once a
 * close hangs, Playwright can no longer ask anything. Playwright launches Electron with `--inspect=0`, and the
 * inspector keeps listening after Playwright leaves: its HTTP side answers from a thread of its own, while the question
 * itself runs on the main thread, so no answer means the main thread isn't running JavaScript.
 */

/** How long the inspector has to answer, unless the caller gives up first. */
const ANSWER_MS = 3_000;

/**
 * Evaluates `expression` in the main process listening on inspector `port`, and resolves with its string value. Gives
 * up, closing its connection, after `ms` or once `signal` aborts.
 */
export async function askInspector(
  port: number,
  expression: string,
  { host = "127.0.0.1", ms = ANSWER_MS, signal }: { host?: string; ms?: number; signal?: AbortSignal } = {},
): Promise<string> {
  const limit = AbortSignal.timeout(ms);
  const until = signal ? AbortSignal.any([signal, limit]) : limit;
  const listed = await fetch(`http://${host}:${port}/json/list`, { signal: until });
  const targets = (await listed.json()) as { webSocketDebuggerUrl?: string }[];
  const url = targets.find((t) => t.webSocketDebuggerUrl)?.webSocketDebuggerUrl;
  if (!url) throw new Error("its inspector lists no target");
  until.throwIfAborted();
  const socket = new WebSocket(url);
  try {
    return await new Promise<string>((resolve, reject) => {
      until.addEventListener("abort", () => reject(new Error(`its inspector didn't answer: ${String(until.reason)}`)));
      socket.addEventListener("error", () => reject(new Error("its inspector's connection failed")));
      socket.addEventListener("close", () => reject(new Error("its inspector closed the connection")));
      socket.addEventListener("open", () => {
        const params = { expression, includeCommandLineAPI: true, returnByValue: true };
        socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params }));
      });
      socket.addEventListener("message", (event) => {
        const reply = JSON.parse(String(event.data)) as {
          id?: number;
          error?: { message: string };
          result?: { result?: { value?: unknown }; exceptionDetails?: { exception?: { description?: string } } };
        };
        if (reply.id !== 1) return;
        const thrown = reply.result?.exceptionDetails;
        if (reply.error) reject(new Error(reply.error.message));
        else if (thrown) reject(new Error(thrown.exception?.description?.split("\n")[0] ?? "it threw"));
        else resolve(String(reply.result?.result?.value));
      });
    });
  } finally {
    socket.close();
  }
}
