import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { newCard, serializeCard, setStatus } from "@featra/work-format";
import { EVIDENCE_WORDS } from "@featra/work-format/evidence-ladder";
import { expect, test, type Page } from "./fixtures.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { git, project } from "./draft-project.ts";
import { PLAIN_REPLY, PLAIN_SESSION } from "./fake-agent-plain.mjs";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const AT = "2026-11-20T09:00:00Z";
const LONG = "Spawn five agents that each report back in plain words when their story is done";

const log = (page: Page) => page.getByRole("log", { name: "Chat" });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });

/** A project in git with an active feature and its story, and a feature with no stories yet. */
async function plainProject() {
  const repo = await project();
  const cards = [
    setStatus(
      newCard({ id: "FEAT-2", type: "feature", title: "Delegation", status: "approved" }, "user", AT),
      "active",
      "user",
      AT,
    ),
    newCard({ id: "STORY-5", type: "story", title: LONG, status: "Ready", parent: "FEAT-2" }, "user", AT),
    newCard({ id: "FEAT-3", type: "feature", title: "Burn-up", status: "approved" }, "user", AT),
  ];
  for (const card of cards) {
    await writeFile(join(repo.dir, ".featra", "cards", `${card.id}.md`), serializeCard(card), "utf8");
  }
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 in progress");
  git(repo.dir, "branch", "feature/2-delegation");
  return repo;
}

/**
 * STORY-81: plain language everywhere, in the real app with its real local server and real git; only the platform and
 * the agent are faked (fake-agent-plain.mjs). A chat's tool activity reads in words, never an mcp__ name, and its reply
 * leaves out front matter, a session id and machine paths, with Details to see them; an evidence word explains itself
 * on hover; Work says a feature with no stories has none yet and shows a long title whole on hover; and the review's
 * heading names the feature once, under a quiet Back.
 */
test("STORY-81: a chat's tools read in words, machine detail stays behind Details, and evidence words explain themselves", async () => {
  const userData = await tempUserData();
  const repo = await plainProject();
  const bin = await standInClaude();
  const { app, page } = await launch(userData.dir, {
    FEATRA_PROJECT_DIR: repo.dir,
    FEATRA_E2E_AGENT_SDK: FAKE_SDK,
    [PATH_KEY]: bin.path,
  });
  try {
    await atReviewSize(app, page);

    // AC1, AC2: the chat's tool rows say what each call did; the reply leaves the machine detail out.
    await page.getByRole("button", { name: "New chat" }).click();
    await page
      .getByRole("dialog", { name: "New chat" })
      .getByRole("button", { name: /^Developer/ })
      .click();
    await composer(page).fill("plain words");
    await composer(page).press("Enter");
    await expect(log(page)).toContainText("Done: wrote src/app.ts and logged to out.log.");
    await expect(log(page).locator(".chat-tool-name")).toHaveText([
      "Read 3 files",
      "Updated STORY-12",
      "Created issue",
      "Searched the code",
    ]);
    for (const hidden of ["mcp__", "Tool said", "status: In Review", PLAIN_SESSION, "/tmp/", "worktrees"]) {
      await expect(log(page)).not.toContainText(hidden);
    }
    await uxShot(page, "feat21-plain-chat-tools", log(page));

    // AC1: the raw tool and its input are one click away.
    await log(page).getByRole("button", { name: "Updated STORY-12" }).click();
    await expect(
      log(page)
        .locator("pre")
        .filter({ hasText: /^mcp__featra__update_card$/ }),
    ).toBeVisible();
    await log(page).getByRole("button", { name: "Read 3 files" }).click();
    await expect(log(page).getByRole("button", { name: /^Read README\.md/ })).toBeVisible();

    // AC2: Details shows the reply as it was written.
    await log(page).getByText("Details", { exact: true }).click();
    await expect(log(page).locator(".more-details pre")).toHaveText(PLAIN_REPLY);

    // AC5: a feature with no stories says so; a long title shows whole on hover.
    await page.getByRole("navigation", { name: "Featra" }).getByRole("button", { name: "Work" }).click();
    const work = page.getByRole("region", { name: "Work list" });
    const empty = work.getByRole("row", { name: /Burn-up/ });
    await expect(empty).toContainText("No stories yet");
    await expect(empty).not.toContainText("0 of 0");
    await expect(empty.locator(".pbar")).toHaveCount(0);
    await work.getByRole("button", { name: "Delegation" }).click();
    const title = work.getByRole("button", { name: LONG });
    await expect(title).toHaveAttribute("title", LONG);

    // AC4: an evidence word explains itself in the shared tooltip.
    await title.click();
    const pane = page.getByRole("complementary", { name: "STORY-5 card" });
    const reported = pane.getByRole("list", { name: "Evidence" }).getByRole("listitem").first();
    await expect(reported).toHaveAttribute("data-tip", EVIDENCE_WORDS.Reported);
    await reported.hover();
    await expect
      .poll(() => reported.evaluate((el) => getComputedStyle(el, "::after").content))
      .toBe(JSON.stringify(EVIDENCE_WORDS.Reported));
    await uxShot(page, "feat21-plain-evidence-tip", pane);

    // AC5: the review's heading names the feature once, under a quiet Back with its arrow.
    await work.getByRole("button", { name: "Review FEAT-2" }).click();
    const review = page.getByRole("region", { name: "Review FEAT-2" });
    await expect(review.getByRole("heading", { name: "FEAT-2 Delegation" })).toBeVisible();
    await expect(review.getByRole("button", { name: "Back" })).toHaveAttribute("data-variant", "ghost");
  } finally {
    await app.close();
    await userData.dispose();
    await repo.dispose();
    await bin.dispose();
  }
});
