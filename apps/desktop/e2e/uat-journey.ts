import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  newCard,
  parseCard,
  recordEvidence,
  serializeCard,
  setStatus,
  withScenarios,
  withUatStarted,
  type Card,
} from "@featra/work-format";
import { UAT_COPY } from "@featra/work-format/uat";
import { expect } from "./fixtures.ts";
import { tempDir } from "./temp-dirs.ts";
import { leadCard } from "./branch-cards.ts";
import { composer } from "./draft-chat.ts";
import { git, project } from "./draft-project.ts";
import { openView } from "./nav.ts";
import { bareRemote } from "../../../packages/server/test/bare-remote.ts";

/**
 * The UAT journeys' steps (STORY-95, STORY-96): FEAT-2, "Ship", at UAT on its branch, its run opened from the UAT view.
 */
export const BRANCH = "feature/2-ship";
export const FEATURE_CARD = ".featra/cards/FEAT-2-ship.md";

export const run = (page: Page) => page.getByRole("region", { name: "FEAT-2: Ship" });
/** The scenario being run: a region named by its title. */
export const current = (page: Page, title: string) => run(page).getByRole("region", { name: title });

/** Opens FEAT-2's run from the UAT view. */
export async function openRun(page: Page) {
  await openView(page, UAT_COPY.view);
  const item = page
    .getByRole("region", { name: UAT_COPY.view, exact: true })
    .locator('.uat-item[data-feature="FEAT-2"]');
  await item.getByRole("button", { name: UAT_COPY.openRun }).click({ timeout: 30_000 });
  await expect(run(page)).toBeVisible();
}

/** Commits `card` to `file` on the feature's branch through a worktree of it, as a developer's session would. */
export async function commitOnBranch(dir: string, file: string, card: Card, message: string) {
  const side = `${dir}-side`;
  git(dir, "worktree", "add", "-q", side, BRANCH);
  try {
    await writeFile(join(side, file), serializeCard(card), "utf8");
    git(side, "commit", "-q", "-am", message);
  } finally {
    git(dir, "worktree", "remove", "--force", side);
    await rm(side, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

const AT = "2026-12-01T09:00:00Z";
/** A scenario of STORY-2's, as the Tester writes one. */
const scenario = (title: string) => ({
  title,
  steps: ["Open the app", `${title} the order`],
  expected: "The order shows shipped",
  story: "STORY-2",
});

/**
 * A project with UAT on and a bare remote on disk, `main` pushed to it: FEAT-2 in progress with its story STORY-2 Done,
 * at UAT with a scenario per title the Tester wrote, and the feature's work on its branch, not checked out, as when its
 * stories are done: the results are commits on it. `config` is the project's config file.
 */
export async function featureAtUat(titles: string[], config = "version: 1\nuat: true\nchecksWhere: ci\n") {
  const repo = await project(config);
  const github = await tempDir("featra-github-");
  const remote = bareRemote(join(github.dir, "github.com", "acme", "app.git"));
  git(repo.dir, "remote", "add", "origin", remote);
  const active = setStatus(
    newCard({ id: "FEAT-2", type: "feature", title: "Ship", status: "approved" }, "user", AT),
    "active",
    "user",
    AT,
  );
  const feature = withScenarios(withUatStarted(active, AT), titles.map(scenario), "session:t", AT);
  const story = newCard(
    { id: "STORY-2", type: "story", title: "Ship it", status: "Done", parent: "FEAT-2" },
    "user",
    AT,
  );
  const cards = join(repo.dir, ".featra", "cards");
  await writeFile(join(cards, "FEAT-2-ship.md"), serializeCard(feature), "utf8");
  await writeFile(join(cards, "STORY-2-ship-it.md"), serializeCard(story), "utf8");
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 at UAT");
  git(repo.dir, "push", "-q", "origin", "main");
  git(repo.dir, "checkout", "-q", "-b", BRANCH);
  await writeFile(join(repo.dir, "feature.txt"), "the feature's work\n");
  git(repo.dir, "add", "feature.txt");
  git(repo.dir, "commit", "-q", "-m", "The feature's work");
  git(repo.dir, "checkout", "-q", "main");
  const onBranch = (file: string) => parseCard(git(repo.dir, "show", `${BRANCH}:${file}`));
  const dispose = async () => {
    await repo.dispose();
    await github.dispose();
  };
  return { repo, remote, feature, onBranch, dispose };
}

/**
 * A project with UAT on: FEAT-2 in progress on its branch, its one story STORY-2 waiting in Acceptance, verified, and the
 * branch checked out beside main (`side`), so its cards can be edited there: the story's Accept among them.
 * `onBranch` reads the feature's card there: its owner copy, which the user's Accept and the Tester edit.
 */
export async function lastStoryAtAcceptance() {
  const repo = await project("version: 1\nuat: true\n");
  const feature = setStatus(
    newCard(
      { id: "FEAT-2", type: "feature", title: "Ship", status: "approved", description: "People ship." },
      "user",
      AT,
    ),
    "active",
    "user",
    AT,
  );
  const story = recordEvidence(
    newCard({ id: "STORY-2", type: "story", title: "Ship it", status: "Acceptance", parent: "FEAT-2" }, "user", AT),
    "verified",
    "system",
    AT,
  );
  const cards = join(repo.dir, ".featra", "cards");
  await writeFile(join(cards, "FEAT-2-ship.md"), serializeCard(feature), "utf8");
  await writeFile(join(cards, "STORY-2-ship-it.md"), serializeCard(story), "utf8");
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 in progress");
  git(repo.dir, "checkout", "-q", "-b", BRANCH);
  await writeFile(join(repo.dir, "feature.txt"), "the feature's work\n");
  git(repo.dir, "add", "feature.txt");
  git(repo.dir, "commit", "-q", "-m", "The feature's work");
  git(repo.dir, "checkout", "-q", "main");
  const side = join(repo.dir, "..", `${repo.dir.split(/[\\/]/).at(-1)}-feature`);
  git(repo.dir, "worktree", "add", "-q", side, BRANCH);
  const onBranch = async () => parseCard(await readFile(join(side, FEATURE_CARD), "utf8"));
  const dispose = async () => {
    git(repo.dir, "worktree", "remove", "--force", side);
    await repo.dispose();
  };
  return { repo, side, onBranch, dispose };
}

/** A new Dev Lead chat, made FEAT-2's Dev Lead as the chat that drafted it is: resolves with its id. */
export async function leadFeature(page: Page, dir: string, feature: Card): Promise<string> {
  await page.getByRole("button", { name: "New chat" }).click();
  const picker = page.getByRole("dialog", { name: "New chat" });
  await picker.getByRole("button", { name: /^Dev Lead/ }).click();
  await expect(picker).toBeHidden({ timeout: 20_000 });
  await expect(composer(page)).toBeEditable();
  const lead = await page.locator("section.chat[data-chat]").getAttribute("data-chat");
  expect(lead).toBeTruthy();
  // The app opens the finished feature's PR and records it on the branch; this commit waits for that one (BUG-72).
  let led: Card | null = null;
  await expect.poll(() => (led = leadCard(dir, BRANCH, feature, String(lead))), { timeout: 30_000 }).not.toBeNull();
  if (!led) throw new Error("FEAT-2's card had no PR recorded");
  await commitOnBranch(dir, FEATURE_CARD, led, "FEAT-2: led by the Dev Lead's chat");
  return String(lead);
}
