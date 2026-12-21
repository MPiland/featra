import { expect, test } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempProject, tempUserData } from "./app.ts";
import { stalledProxyScript } from "./proxies.ts";

/**
 * BUG-40: the page's socket to the local server must not wait on the system's proxy settings. Chromium decides a proxy
 * for every request, the local server's included, and on Windows the system's settings can make it look for one first
 * (WPAD), which took up to 4.75 s on CI runners. Here the platform's proxy setting is faked: a proxy script whose URL
 * never answers, which Chromium would wait 30 s on before giving up.
 *
 * BUG-48: Chromium starts fetching the script as each session is made, before main can set it direct, and drops that
 * fetch as soon as main does (a few milliseconds later). Now and then the ask reaches the script's server first, so the
 * test allows asks at startup but none still waiting, and none after (ADR 0073).
 */

test("The first answers come from the local server without waiting on the system's proxy settings", async () => {
  const userData = await tempUserData();
  const project = await tempProject("version: 1\n");
  const bin = await standInClaude();
  const proxy = await stalledProxyScript();
  const { app, page } = await launch(
    userData.dir,
    { FEATRA_PROJECT_DIR: project.dir, FEATRA_E2E_AGENT_SDK: FAKE_SDK, [PATH_KEY]: bin.path },
    // Chromium's net log of every network context, kept with a failed test's output (BUG-48).
    [`--proxy-pac-url=${proxy.url}`, `--log-net-log=${test.info().outputPath("net-log.json")}`],
  );
  try {
    // The provider group is the server's answer to the chat list, as in chat-list.spec.ts.
    await expect(page.getByRole("region", { name: "Chats" }).getByRole("group", { name: "Claude Code" })).toBeVisible();
    // Nothing waits on the script: any startup ask was dropped as its session went direct.
    expect(proxy.waiting()).toEqual([]);
    // At most one ask each from the window's session and the default one, as each was made (BUG-48's net log).
    const atStartup = [...proxy.asked];
    expect(atStartup.length).toBeLessThanOrEqual(2);
    expect(atStartup).toEqual(atStartup.map(() => "/proxy.pac"));
    // Nor in the second after: nothing in the app fetches the proxy script in the background.
    await page.waitForTimeout(1000);
    expect(proxy.asked).toEqual(atStartup);
    expect(proxy.waiting()).toEqual([]);
  } finally {
    await app.close();
    await proxy.dispose();
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
  }
});
