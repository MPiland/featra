import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { newCard, serializeCard, setStatus } from "@featra/work-format";
import { expect, test, type ElectronApplication, type Page } from "./fixtures.ts";
import { launch, tempUserData } from "./app.ts";
import { git, project } from "./draft-project.ts";
import { pressShortcut } from "./keys.ts";
import { proofSettings } from "./proof-setup.ts";
import { atReviewSize, uxShot } from "./ux-shot.ts";

const AT = "2026-11-12T09:00:00Z";
const SHOTS = "test-results/shots";

/** The page column's left edge and width, as laid out in the window. */
async function column(page: Page) {
  const box = await page.locator(".page .page-column").boundingBox();
  expect(box, "a page column").not.toBeNull();
  return { x: Math.round(box!.x), width: Math.round(box!.width) };
}

/**
 * STORY-80: one page layout and no dead ends, in the real app with its real local server and real git; only the
 * platform is faked (temporary userData and project). Inbox, Settings, Setup and a feature's Review are pages: one
 * centred column of one width at one left edge, under one header. Work stays full width. The Inbox says what will show
 * up there, Artifacts and Plugins aren't offered, and a Settings field saves itself when it is left and is still there
 * after a reload. Each page is taken in both themes for the design review.
 */
test("STORY-80: Inbox, Settings, Setup and Review share one page, Work is full width, and fields save themselves", async () => {
  const userData = await tempUserData();
  const repo = await project();
  const feature = setStatus(
    newCard({ id: "FEAT-2", type: "feature", title: "Review", status: "approved" }, "user", AT),
    "active",
    "user",
    AT,
  );
  await writeFile(join(repo.dir, ".featra", "cards", "FEAT-2-review.md"), serializeCard(feature), "utf8");
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 in progress");
  git(repo.dir, "branch", "feature/2-review");
  let running: ElectronApplication | undefined;
  try {
    const { app, page } = await launch(userData.dir, { FEATRA_PROJECT_DIR: repo.dir });
    running = app;
    await atReviewSize(app, page);
    const nav = page.getByRole("navigation", { name: "Featra" });

    // AC3: Artifacts and Plugins are not offered, in the sidebar or the Go menu.
    await expect(nav.getByRole("button", { name: "Work" })).toBeVisible();
    for (const name of ["Artifacts", "Plugins"]) await expect(nav.getByRole("button", { name })).toHaveCount(0);
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: "Go", exact: true }).hover();
    const item = (name: string) => page.locator("[role=menuitem]").filter({ hasText: new RegExp(`^${name}`) });
    await expect(item("Inbox")).toBeVisible();
    for (const name of ["Artifacts", "Plugins"]) await expect(item(name)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(item("Inbox")).toHaveCount(0);

    // AC1: Work stays full width; it is no page.
    await nav.getByRole("button", { name: "Work" }).click();
    const work = page.getByRole("region", { name: "Work list" });
    await expect(work).toBeVisible();
    await expect(page.locator(".page")).toHaveCount(0);
    const workWidth = (await work.boundingBox())!.width;

    // AC2: the empty Inbox has its header and says what will show up there.
    await nav.getByRole("button", { name: "Inbox" }).click();
    const inbox = page.getByRole("region", { name: "Inbox" });
    await expect(inbox.getByRole("heading", { name: "Inbox", level: 2 })).toBeVisible();
    await expect(inbox.getByText("Nothing is waiting for you.")).toBeVisible();
    await expect(inbox.getByText("Questions and approvals from your agents show up here.")).toBeVisible();
    const inboxColumn = await column(page);
    await uxShot(page, "feat21-page-inbox");

    // AC4: a Settings field saves itself when it is left, says Saved, and is there after a reload.
    const proof = await proofSettings(page);
    const shots = proof.getByRole("textbox", { name: "Test screenshots folder" });
    await shots.fill(SHOTS);
    await page.keyboard.press("Tab");
    await expect(proof.getByText("Saved", { exact: true })).toBeVisible();
    await expect.poll(() => readFile(join(repo.dir, ".featra", "config.yaml"), "utf8")).toContain(SHOTS);
    expect(await column(page)).toEqual(inboxColumn);
    await pressShortcut(page, "reload");
    await expect(nav.getByRole("button", { name: "Work" })).toBeVisible();
    await expect((await proofSettings(page)).getByRole("textbox", { name: "Test screenshots folder" })).toHaveValue(
      SHOTS,
    );
    await expect(page.getByRole("button", { name: /^Save/ })).toHaveCount(0);
    await uxShot(page, "feat21-page-settings");

    // AC1: the project's setup page, reopened from Settings.
    await page.getByRole("button", { name: "Set up project", exact: true }).click();
    const setup = page.getByRole("region", { name: "Set up project" });
    await expect(setup.getByRole("heading", { name: "Set up project", level: 2 })).toBeVisible();
    expect(await column(page)).toEqual(inboxColumn);
    await uxShot(page, "feat21-page-setup");

    // AC1: a feature's review, from its row in Work. The setup page is shown in Work (STORY-42): Skip leaves it.
    await setup.getByRole("button", { name: "Skip" }).click();
    await nav.getByRole("button", { name: "Work" }).click();
    await page.getByRole("button", { name: "Review FEAT-2" }).click();
    const review = page.getByRole("region", { name: "Review FEAT-2" });
    await expect(review.getByRole("heading", { name: "Review FEAT-2: Review" })).toBeVisible();
    expect(await column(page)).toEqual(inboxColumn);
    await uxShot(page, "feat21-page-review");

    // The pages hold one column narrower than Work, which uses the whole width.
    expect(inboxColumn.width).toBeLessThan(workWidth);
    await app.close();
  } finally {
    // Closed before its folders go: a running app holds them open on Windows.
    await running?.close().catch(() => {});
    await repo.dispose();
    await userData.dispose();
  }
});
