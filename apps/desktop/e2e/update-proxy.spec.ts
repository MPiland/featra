import { writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { readManifest } from "../packaging/modules.ts";
import { DESKTOP } from "../packaging/paths.ts";
import { expect, test } from "./fixtures.ts";
import { launch, tempUserData } from "./app.ts";
import { checkForUpdates, feedEnv, serveFeed } from "./update-feed.ts";

/**
 * BUG-58: behind a proxy, an update check reads the releases feed through it, while the window still connects
 * directly (BUG-40). Faked is only the platform: the proxy the system's settings name (Chromium's `--proxy-server`,
 * which a session nothing has set follows, as it follows the system's settings), with loopback not bypassed so the local
 * feed goes through it, and GitHub's releases.atom (a local server, FEATRA_UPDATE_FEED).
 */
async function forwardingProxy() {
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
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    address: `127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** What was asked of it for this computer: anything else is Chromium's own traffic, not Featra's. */
    askedLocally: () => asked.filter((url) => url.includes("127.0.0.1") || url.includes("localhost")),
    close: () => new Promise((r) => server.close(r)),
  };
}

test("An update check behind a proxy reads the releases through it, and the window still connects directly", async () => {
  const { version } = await readManifest(DESKTOP);
  const feed = await serveFeed([`v${version}`]);
  const proxy = await forwardingProxy();
  const profile = await tempUserData();
  await writeFile(join(profile.dir, "settings.json"), JSON.stringify({ checkForUpdates: false }), "utf8");
  const { app, page } = await launch(profile.dir, feedEnv(feed.repo, "install"), [
    `--proxy-server=${proxy.address}`,
    "--proxy-bypass-list=<-loopback>",
  ]);
  try {
    const dialog = await checkForUpdates(page);
    await expect(dialog.getByRole("status")).toHaveText("Featra is up to date");
    expect(proxy.askedLocally()).toEqual([`${feed.repo}/releases.atom`]);
    expect(feed.asked).toEqual(["/MPiland/featra/releases.atom"]);
  } finally {
    await app.close();
    await profile.dispose();
    await proxy.close();
    await feed.close();
  }
});
