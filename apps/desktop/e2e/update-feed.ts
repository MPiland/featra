import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ElectronApplication } from "@playwright/test";

/**
 * GitHub's releases.atom for the update journeys (STORY-89, STORY-90), served locally: Featra reads it through
 * FEATRA_UPDATE_FEED, which an e2e run honours only for a loopback address.
 */
const entry = (tag: string) =>
  `<entry><id>tag:github.com,2008:Repository/1/${tag}</id>` +
  `<link rel="alternate" type="text/html" href="https://github.com/MPiland/featra/releases/tag/${tag}"/></entry>`;

/** A local releases feed listing `tags`, newest first as GitHub lists them; the paths asked for are kept. */
export async function serveFeed(tags: string[]) {
  const asked: string[] = [];
  let listed = tags;
  const server = createServer((req, res) => {
    asked.push(req.url ?? "");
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
