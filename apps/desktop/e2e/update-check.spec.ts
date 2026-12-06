import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseVersion } from "@featra/work-format/versions";
import { expect, test, type Page } from "./fixtures.ts";
import { launch, tempUserData } from "./app.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { readManifest } from "../packaging/modules.ts";
import { DESKTOP } from "../packaging/paths.ts";
import { recorded, serveFeed } from "./update-feed.ts";

/**
 * STORY-90: with "Check for updates automatically" off, Featra doesn't check on its own; Help > Check for Updates checks
 * now and says how it went: up to date, then, once a newer release is out, downloaded and ready. In the real app, with
 * the real setting, feed reading and maturity rule. Faked are only the platform: GitHub's releases.atom (a local
 * server, FEATRA_UPDATE_FEED) and electron-updater's download, which the e2e run records (`featraTest.updates`).
 */
async function checkForUpdates(page: Page) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: "Help", exact: true }).hover();
  await page.getByRole("menuitem", { name: "Check for Updates" }).click();
  return page.getByRole("dialog", { name: "Check for Updates" });
}

test.describe("Check for updates (STORY-90)", () => {
  test("with automatic checks off, Help > Check for Updates checks now and shows the result", async () => {
    const { version } = await readManifest(DESKTOP);
    const current = parseVersion(version)!;
    const newer = `${current.major}.${current.minor + 1}.0`;
    const feed = await serveFeed([`v${version}`, "v0.0.1"]);
    const profile = await tempUserData();
    await writeFile(join(profile.dir, "settings.json"), JSON.stringify({ checkForUpdates: false }), "utf8");
    const { app, page } = await launch(profile.dir, { FEATRA_UPDATE_FEED: feed.repo });
    try {
      await atReviewSize(app, page);
      // Off, the startup check doesn't run: the service says so as it starts, and the feed isn't read.
      const log = join(profile.dir, "logs", "main.log");
      await expect.poll(() => readFile(log, "utf8").catch(() => "")).toContain("Updates: automatic checks are off");
      expect(feed.asked).toEqual([]);

      let dialog = await checkForUpdates(page);
      const status = () => dialog.getByRole("status");
      await expect(status()).toHaveText("Featra is up to date");
      expect(feed.asked).toEqual(["/MPiland/featra/releases.atom"]);
      await uxShot(page, "feat-24-check-for-updates-up-to-date", dialog);
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();

      // A newer release is out: the next check downloads it and offers the restart.
      feed.list([`v${newer}`, `v${version}`]);
      dialog = await checkForUpdates(page);
      await expect(status()).toHaveText(`Featra ${newer} is ready`);
      expect(feed.asked).toHaveLength(2);
      expect((await recorded(app)).downloaded).toEqual([`${feed.repo}/releases/download/v${newer}/`]);
      await expect(dialog.getByRole("button", { name: "Restart to update" })).toBeVisible();
      await expect(page.getByRole("banner").getByRole("button", { name: "Restart to update" })).toBeVisible();
      await uxShot(page, "feat-24-check-for-updates-ready", dialog);
    } finally {
      await app.close();
      await profile.dispose();
      await feed.close();
    }
  });
});
