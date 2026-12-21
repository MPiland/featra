import { expect, test } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempProject, tempUserData } from "./app.ts";
import { stalledProxyScript } from "./proxies.ts";

/**
 * BUG-40: the page's socket to the local server must not wait on the system's proxy settings. Chromium decides a proxy
 * for every request, the local server's included, and on Windows the system's settings can make it look for one first
 * (WPAD), which took up to 4.75 s on CI runners. Here the platform's proxy setting is faked: a proxy script whose URL
 * never answers, which Chromium would wait 30 s on before giving up.
 */

test("The first answers come from the local server without waiting on the system's proxy settings", async () => {
  const userData = await tempUserData();
  const project = await tempProject("version: 1\n");
  const bin = await standInClaude();
  const proxy = await stalledProxyScript();
  const { app, page } = await launch(
    userData.dir,
    { FEATRA_PROJECT_DIR: project.dir, FEATRA_E2E_AGENT_SDK: FAKE_SDK, [PATH_KEY]: bin.path },
    // TEMPORARY (BUG-48 diagnosis): a net log of every network context, kept with a failed test's output.
    [`--proxy-pac-url=${proxy.url}`, `--log-net-log=${test.info().outputPath("net-log.json")}`],
  );
  try {
    // The provider group is the server's answer to the chat list, as in chat-list.spec.ts.
    await expect(page.getByRole("region", { name: "Chats" }).getByRole("group", { name: "Claude Code" })).toBeVisible();
    expect(proxy.asked).toEqual([]);
    // Nor in the second after: nothing in the app fetches the proxy script in the background.
    await page.waitForTimeout(1000);
    expect(proxy.asked).toEqual([]);
  } finally {
    await app.close();
    await proxy.dispose();
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
  }
});
