import { readManifest } from "../packaging/modules.ts";
import { DESKTOP } from "../packaging/paths.ts";
import { expect, test } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempProject, tempUserData } from "./app.ts";
import { stalledProxyScript } from "./proxies.ts";
import { feedEnv, serveFeed } from "./update-feed.ts";

/**
 * BUG-58 with BUG-40: an installed Featra checks for updates as it starts (automatic checks are on by default), and that
 * check keeps the system's proxy settings, so it may wait on a proxy script at launch. It does so in a network context
 * of its own: the window and the local server still give their first answers without waiting on it, as
 * `startup-proxy.spec.ts` checks with no update check running. Faked is only the platform: a proxy script whose URL
 * never answers (`--proxy-pac-url`) and GitHub's releases.atom (a local server, FEATRA_UPDATE_FEED).
 */
test("The first answers come from the local server while the startup update check waits on the proxy script", async () => {
  const { version } = await readManifest(DESKTOP);
  const feed = await serveFeed([`v${version}`]);
  const userData = await tempUserData();
  const project = await tempProject("version: 1\n");
  const bin = await standInClaude();
  const proxy = await stalledProxyScript();
  const { app, page } = await launch(
    userData.dir,
    {
      FEATRA_PROJECT_DIR: project.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      [PATH_KEY]: bin.path,
      ...feedEnv(feed.repo, "install"),
    },
    [`--proxy-pac-url=${proxy.url}`],
  );
  try {
    // The provider group is the server's answer to the chat list, as in startup-proxy.spec.ts.
    await expect(page.getByRole("region", { name: "Chats" }).getByRole("group", { name: "Claude Code" })).toBeVisible();
    // The startup check waits on the script, which never answers: its session keeps the system's settings. A session that
    // went direct may also have asked as Chromium made it, but dropped that ask at once (ADR 0073), so only an ask still
    // open is the check's.
    await expect.poll(() => proxy.waiting()).toContain("/proxy.pac");
  } finally {
    await app.close();
    await proxy.dispose();
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
    await feed.close();
  }
});
