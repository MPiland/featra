import { parseVersion } from "@featra/work-format/versions";
import { expect, test } from "./fixtures.ts";
import { launch, openedExternal, tempUserData } from "./app.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { readManifest } from "../packaging/modules.ts";
import { DESKTOP } from "../packaging/paths.ts";
import { checkForUpdates, feedEnv, recorded, serveFeed } from "./update-feed.ts";

/**
 * STORY-92: on macOS, which can't install an unsigned update, Featra says a newer release is out, in the title bar and
 * in Help > Check for Updates, with a Download link to the release's page; it downloads and installs nothing. In the real
 * app, with the real feed reading, maturity rule and platform rule. Faked are only the platform: GitHub's releases.atom
 * (a local server, FEATRA_UPDATE_FEED), electron-updater (the e2e run records any download or install), and the OS
 * browser (the link is recorded). On macOS the OS decides; elsewhere the journey sets the same rule (FEATRA_UPDATE_MODE).
 */
test.describe("update notice on macOS (STORY-92)", () => {
  test("a newer release is out: the title bar and Check for Updates say so, and Download opens its page", async () => {
    const { version } = await readManifest(DESKTOP);
    const current = parseVersion(version)!;
    const newer = `${current.major}.${current.minor + 1}.0${current.pre[0] === "alpha" ? "-alpha.1" : ""}`;
    const page = `https://github.com/MPiland/featra/releases/tag/v${newer}`;
    const feed = await serveFeed([`v${newer}`, `v${version}`]);
    const profile = await tempUserData();
    const mode = process.platform === "darwin" ? undefined : "notify";
    const { app, page: window } = await launch(profile.dir, feedEnv(feed.repo, mode));
    try {
      await atReviewSize(app, window);
      const banner = window.getByRole("banner");
      await expect(banner.getByText(`Featra ${newer} is out`)).toBeVisible();
      const download = banner.getByRole("link", { name: `Download Featra ${newer}` });
      await expect(download).toHaveText("Download");
      expect(feed.asked).toContain("/MPiland/featra/releases.atom");
      await expect(banner.getByRole("button", { name: "Restart to update" })).toHaveCount(0);
      await uxShot(window, "feat-24-titlebar-update-notice", download);

      await download.click();
      await expect.poll(() => openedExternal(app)).toEqual([page]);

      const dialog = await checkForUpdates(window);
      await expect(dialog.getByRole("status")).toHaveText(`Featra ${newer} is out`);
      await expect(dialog.getByRole("link", { name: `Download Featra ${newer}` })).toBeVisible();
      await uxShot(window, "feat-24-check-for-updates-notice", dialog);
      await dialog.getByRole("button", { name: "Close" }).click();

      // The release is withdrawn: the next check says Featra is up to date, and the notice goes.
      feed.list([`v${version}`]);
      const again = await checkForUpdates(window);
      await expect(again.getByRole("status")).toHaveText("Featra is up to date");
      await expect(banner.getByText(`Featra ${newer} is out`)).toHaveCount(0);

      // Nothing was downloaded or installed.
      expect(await recorded(app)).toEqual({ downloaded: [], installs: 0 });
    } finally {
      await app.close();
      await profile.dispose();
      await feed.close();
    }
  });
});
