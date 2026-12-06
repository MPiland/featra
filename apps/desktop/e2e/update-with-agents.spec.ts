import { parseVersion } from "@featra/work-format/versions";
import { expect, test, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempProject, tempUserData } from "./app.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";
import { readManifest } from "../packaging/modules.ts";
import { DESKTOP } from "../packaging/paths.ts";
import { recorded, serveFeed } from "./update-feed.ts";

/**
 * STORY-91: Restart to update with an agent at work asks first; Restart when it finishes waits in the title bar and
 * restarts once the agent's turn ends. In the real app with its real local server, update service and working count.
 * Faked are only the platform: GitHub's releases.atom (FEATRA_UPDATE_FEED), electron-updater's download and install
 * (recorded, `featraTest.updates`), and the agent (agent.ts): fake-agent-sdk.mjs asks about a Bash call and waits.
 */
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const approval = (page: Page) =>
  page.getByRole("log", { name: "Chat" }).getByRole("group", { name: "Approve: Run tests" });
// The window's title bar; found by its class, as the open chat has a header of its own.
const titleBar = (page: Page) => page.locator("header.titlebar");

test("Restart to update with an agent at work asks first, then waits for the agent to finish", async () => {
  const { version } = await readManifest(DESKTOP);
  const current = parseVersion(version)!;
  const newer = `${current.major}.${current.minor + 1}.0${current.pre[0] === "alpha" ? "-alpha.1" : ""}`;
  const feed = await serveFeed([`v${newer}`, `v${version}`]);
  const userData = await tempUserData();
  const project = await tempProject("version: 1\n");
  const bin = await standInClaude();
  const { app, page } = await launch(userData.dir, {
    FEATRA_UPDATE_FEED: feed.repo,
    FEATRA_PROJECT_DIR: project.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    [PATH_KEY]: bin.path,
  });
  try {
    await atReviewSize(app, page);
    // An agent at work: its turn waits on an approval, so it is still running.
    await page.getByRole("button", { name: "New chat" }).click();
    await page
      .getByRole("dialog", { name: "New chat" })
      .getByRole("button", { name: /^Developer/ })
      .click();
    await composer(page).fill("use a tool");
    await composer(page).press("Enter");
    await expect(approval(page)).toBeVisible();

    // AC1: the restart asks first, saying how many are working.
    const restart = titleBar(page).getByRole("button", { name: "Restart to update" });
    await expect(restart).toBeVisible();
    await restart.click();
    const prompt = page.getByRole("dialog", { name: "Restart to update" });
    await expect(prompt).toContainText("1 agent is working. Restart anyway?");
    await expect(prompt.getByRole("button", { name: "Cancel" })).toBeFocused();
    await uxShot(page, "feat-24-restart-with-agents-working", prompt);

    // AC2: Restart when it finishes waits, saying so in the title bar; nothing installs while the agent works.
    await prompt.getByRole("button", { name: "Restart when it finishes" }).click();
    await expect(prompt).toBeHidden();
    await expect(titleBar(page).getByRole("status")).toHaveText("Restarting when agents finish");
    await expect(titleBar(page).getByRole("button", { name: "Cancel restart" })).toBeVisible();
    expect((await recorded(app)).installs).toBe(0);

    // The agent finishes its turn: the restart goes.
    await approval(page).getByRole("button", { name: "Allow", exact: true }).click();
    await expect.poll(async () => (await recorded(app)).installs).toBe(1);

    // The chat list marks what the prompt counts: a second agent thinking it over shows Working on its row; the first,
    // its turn over, doesn't.
    await page.getByRole("button", { name: "New chat" }).click();
    await page
      .getByRole("dialog", { name: "New chat" })
      .getByRole("button", { name: /^Developer/ })
      .click();
    await composer(page).fill("take it slow");
    await composer(page).press("Enter");
    const chats = page.getByRole("region", { name: "Chats" });
    await expect(chats.locator(".chat-row [data-working]")).toHaveCount(1);
    await expect(chats.locator(".chat-row [data-working]")).toHaveText("Working");
    await uxShot(page, "feat-24-chat-list-working", chats);
  } finally {
    await app.close();
    await userData.dispose();
    await project.dispose();
    await bin.dispose();
    await feed.close();
  }
});
