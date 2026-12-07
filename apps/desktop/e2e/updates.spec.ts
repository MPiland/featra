import { parseVersion } from "@featra/work-format/versions";
import { expect, test } from "./fixtures.ts";
import { launch, tempUserData } from "./app.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { readManifest } from "../packaging/modules.ts";
import { DESKTOP } from "../packaging/paths.ts";
import { feedEnv, recorded, serveFeed } from "./update-feed.ts";

/**
 * STORY-89: an installed Featra finds a newer release, downloads it in the background, and offers Restart to update in
 * the title bar; the click installs it. In the real app, with the real feed reading and maturity rule. Faked are only
 * the platform: GitHub's releases.atom (a local server, FEATRA_UPDATE_FEED) and electron-updater's download and
 * install, which the e2e run records (`featraTest.updates`) instead of replacing the app under test.
 */
test.describe("updates install themselves (STORY-89)", () => {
  test("a newer release downloads, Restart to update appears, and the click installs it", async () => {
    const { version } = await readManifest(DESKTOP);
    const current = parseVersion(version)!;
    // A newer stable release, and a newer alpha this install isn't offered unless it is an alpha itself.
    const stable = `${current.major}.${current.minor + 1}.0`;
    const alpha = `${current.major}.${current.minor + 2}.0-alpha.1`;
    const feed = await serveFeed([`v${alpha}`, `v${stable}`, "v0.0.1"]);
    const profile = await tempUserData();
    const { app, page } = await launch(profile.dir, feedEnv(feed.repo, "install"));
    try {
      await atReviewSize(app, page);
      const banner = page.getByRole("banner");
      const restart = banner.getByRole("button", { name: "Restart to update" });
      await expect(restart).toBeVisible();
      const offered = current.pre[0] === "alpha" ? alpha : stable;
      await expect(restart).toHaveAttribute("data-tip", `Featra ${offered} is ready`);
      expect(feed.asked).toContain("/MPiland/featra/releases.atom");
      expect(await recorded(app)).toEqual({
        downloaded: [`${feed.repo}/releases/download/v${offered}/`],
        installs: 0,
      });
      await uxShot(page, "feat-24-titlebar-restart-to-update", restart);

      await restart.click();
      await expect.poll(async () => (await recorded(app)).installs).toBe(1);
    } finally {
      await app.close();
      await profile.dispose();
      await feed.close();
    }
  });
});
