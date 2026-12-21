import { createServer, request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * The proxy settings the platform would give Chromium, faked locally: what the e2e runs pass as Chromium's proxy
 * switches (`--proxy-pac-url`, `--proxy-server`), which a session nothing has set follows as it follows the system's.
 */

/** Listens on a free loopback port; its address. */
async function listen(server: ReturnType<typeof createServer>): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/**
 * A proxy script whose URL never answers, which Chromium waits about 30 s on before it connects directly (BUG-40).
 * The paths asked of it are kept, and which asks are still waiting: those whose asker has not dropped the connection.
 */
export async function stalledProxyScript() {
  const asked: string[] = [];
  const held: IncomingMessage[] = [];
  const server = createServer((req) => {
    asked.push(req.url ?? "");
    held.push(req); // never answered
  });
  const address = await listen(server);
  return {
    url: `http://${address}/proxy.pac`,
    asked,
    waiting: () => held.filter((req) => !req.socket.destroyed).map((req) => req.url ?? ""),
    dispose: () =>
      new Promise<void>((resolve) => {
        for (const req of held) req.socket.destroy();
        server.close(() => resolve());
      }),
  };
}

/** A proxy that forwards each request it is sent and keeps the URLs it was asked for; it refuses tunnels. */
export async function forwardingProxy() {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    const out = request(req.url ?? "", { method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    out.on("error", () => res.writeHead(502).end());
    req.pipe(out);
  });
  // A tunnel (a WebSocket or https through the proxy) is recorded and refused.
  server.on("connect", (req, socket) => {
    asked.push(`CONNECT ${req.url ?? ""}`);
    socket.destroy();
  });
  const address = await listen(server);
  return {
    address,
    /** What was asked of it for this computer: anything else is Chromium's own traffic, not Featra's. */
    askedLocally: () => asked.filter((url) => url.includes("127.0.0.1") || url.includes("localhost")),
    close: () => new Promise((r) => server.close(r)),
  };
}
