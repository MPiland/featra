import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ElectronApplication, Page } from "@playwright/test";

/**
 * GitHub's releases.atom for the update journeys (STORY-89, STORY-90), served locally: Featra reads it through
 * FEATRA_UPDATE_FEED, which an e2e run honours only for a loopback address.
 */
const entry = (tag: string) =>
  `<entry><id>tag:github.com,2008:Repository/1/${tag}</id>` +
  `<link rel="alternate" type="text/html" href="https://github.com/MPiland/featra/releases/tag/${tag}"/></entry>`;

/**
 * A local releases feed listing `tags`, newest first as GitHub lists them; the paths asked for are kept. Each request is
 * printed with the time it arrived, in main.log's format, so a check that stalls shows whether its read reached the feed
 * (BUG-59).
 */
export async function serveFeed(tags: string[]) {
  const asked: string[] = [];
  let listed = tags;
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
    process.stdout.write(`${new Date().toISOString()} Feed asked for ${req.url}\n`);
    res.writeHead(200, { "content-type": "application/atom+xml" }).end(`<feed>${listed.map(entry).join("")}</feed>`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const repo = `http://127.0.0.1:${(server.address() as AddressInfo).port}/MPiland/featra`;
  return {
    repo,
    asked,
    /** A release is published: the feed lists `next` from now on. */
    list: (next: string[]) => void (listed = next),
    close: () => new Promise((r) => server.close(r)),
  };
}

/** The downloads and installs the e2e run recorded instead of making them (`featraTest.updates`). */
export const recorded = (app: ElectronApplication) =>
  app.evaluate(
    () =>
      (globalThis as unknown as { featraTest: { updates: { downloaded: string[]; installs: number } } }).featraTest
        .updates,
  );

/**
 * The run's env for a local feed. `mode` says how it takes a newer release whatever the OS (FEATRA_UPDATE_MODE): install
 * it (Windows and Linux) or say it is out (macOS, STORY-92), so each journey runs on every OS. Left out, the OS decides.
 */
export const feedEnv = (repo: string, mode?: "install" | "notify") => ({
  FEATRA_UPDATE_FEED: repo,
  ...(mode ? { FEATRA_UPDATE_MODE: mode } : {}),
});

/** Help > Check for Updates from the window's menu; its dialog. */
export async function checkForUpdates(page: Page) {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Help", exact: true }).hover();
  await page.getByRole("menuitem", { name: "Check for Updates" }).click();
  return page.getByRole("dialog", { name: "Check for Updates" });
}
