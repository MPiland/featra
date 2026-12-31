import { writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { newCard, serializeCard, setStatus } from "@featra/work-format";
import { bareRemote } from "../../../packages/server/test/bare-remote.ts";
import { fakeGh } from "../../../packages/server/test/fake-gh.ts";
import { FAKE_SDK, PATH_KEY, standInClaude } from "./agent.ts";
import { launch, tempUserData } from "./app.ts";
import { git, project } from "./draft-project.ts";
import type { ElectronApplication } from "./fixtures.ts";
import { tempDir } from "./temp-dirs.ts";
import { atReviewSize } from "./ux-shot.ts";

export const FEATURE = "feature/2-ship";
export const FEATURE_CARD = ".featra/cards/FEAT-2-ship.md";
const AT = "2026-11-12T09:00:00Z";

/**
 * The app on a project whose FEAT-2 is in progress on its branch, which has work of its own, with its one story Done:
 * finished, so its PR to main opens by itself, unless `yaml`, more of the project's config, says not. The real app, its
 * real local server and real git; only the platform, the agent (agent.ts) and GitHub are faked: `gh` is a stand-in on
 * the PATH (fake-gh.cjs) and the remote is a bare repository on disk whose path names github.com.
 */
export async function finishedFeature(yaml = "") {
  const userData = await tempUserData();
  const repo = await project(`version: 1\nchecksWhere: ci\n${yaml}`);
  const github = await tempDir("featra-github-");
  const remote = bareRemote(join(github.dir, "github.com", "acme", "app.git"));
  git(repo.dir, "remote", "add", "origin", remote);

  const feature = setStatus(
    newCard({ id: "FEAT-2", type: "feature", title: "Ship", status: "approved" }, "user", AT),
    "active",
    "user",
    AT,
  );
  const story = newCard(
    { id: "STORY-2", type: "story", title: "Ship it", status: "Done", parent: "FEAT-2" },
    "user",
    AT,
  );
  await writeFile(join(repo.dir, FEATURE_CARD), serializeCard(feature), "utf8");
  await writeFile(join(repo.dir, ".featra", "cards", "STORY-2-ship-it.md"), serializeCard(story), "utf8");
  git(repo.dir, "add", "-A");
  git(repo.dir, "commit", "-q", "-m", "FEAT-2 in progress");
  git(repo.dir, "push", "-q", "origin", "main");
  git(repo.dir, "checkout", "-q", "-b", FEATURE);
  await writeFile(join(repo.dir, "feature.txt"), "the feature's work\n");
  git(repo.dir, "add", "feature.txt");
  git(repo.dir, "commit", "-q", "-m", "The feature's work");
  git(repo.dir, "checkout", "-q", "main");

  const gh = await fakeGh({ remote });
  const bin = await standInClaude();
  let running: ElectronApplication | undefined;
  const dispose = async () => {
    // Close the app first: a failing step must fail on its own, not hang the cleanup on files the app still holds.
    await running?.close().catch(() => {});
    await userData.dispose();
    await repo.dispose();
    await github.dispose();
    await gh.dispose();
    await bin.dispose();
  };
  try {
    const { app, page } = await launch(userData.dir, {
      FEATRA_PROJECT_DIR: repo.dir,
      FEATRA_E2E_AGENT_SDK: FAKE_SDK,
      // The stand-in gh comes first, so the real one and its login are never used.
      [PATH_KEY]: [gh.bin, bin.path].join(delimiter),
    });
    running = app;
    await atReviewSize(app, page);
    return { app, page, repo: repo.dir, remote, gh, dispose };
  } catch (err) {
    await dispose();
    throw err;
  }
}
