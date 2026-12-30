/**
 * A story in Acceptance whose PR's check failed, behind the real socket and the real services on a real repository and
 * bare remote (BUG-133, BUG-135): the window's calls, its open card, and someone's merge of the PR on GitHub. Only
 * GitHub (`gh`) and the clock are stood in for.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll } from "vitest";
import { parseCard, type CardView } from "@featra/work-format";
import { createAllowedProjects } from "../src/allowed-projects.ts";
import { createServices } from "../src/services.ts";
import { startServer, type RunningServer } from "../src/ws-server.ts";
import { FAIL, PASS } from "./accepted-world.ts";
import { bareRemote } from "./bare-remote.ts";
import { card, cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { FAKE_GH_TIMEOUT_MS, fakeGh, type FakeGh } from "./fake-gh.ts";
import { manualClock } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { FEATURE_BRANCH, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { until } from "./until.ts";
import { openFrames, type FrameSocket } from "./ws-frames.ts";

const TOKEN = "test-token-0123456789";
const URL_1 = "https://github.com/acme/app/pull/1";
export const id = "STORY-1";
const clock = manualClock(Date.parse("2026-12-29T10:00:00Z"));
let repo: CardRepo;
let folder: string;
let remote: string;
let gh: FakeGh;
let services: ReturnType<typeof createServices>;
let server: RunningServer;

beforeAll(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await writeFile(join(repo.main, ".featra", "config.yaml"), "version: 1\nchecksWhere: ci\n");
  await repo.write(repo.main, card("FEAT-1", "feature", null, "active"));
  await repo.write(repo.main, storyCard("Ready"));
  repo.commit(repo.main, "plan");
  remote = bareRemote(join(repo.root, "github.com", "acme", "app.git"));
  repo.git(repo.main, "remote", "add", "origin", remote);
  repo.git(repo.main, "branch", FEATURE_BRANCH);
  // The feature has work of its own, so its branch is active (one with no commits reads as merged).
  await repo.commitOn(FEATURE_BRANCH, (tree) => writeFile(join(tree, "feature.txt"), "base\n"), "feature work");
  const tree = repo.worktree(STORY_BRANCH, "story-1", FEATURE_BRANCH);
  folder = tree;
  await repo.write(tree, storyCard("Acceptance", { pr: URL_1 }));
  await writeFile(join(tree, "work.txt"), "story\n");
  repo.commit(tree, "work");
  repo.git(repo.main, "push", "-q", "origin", "main", FEATURE_BRANCH, STORY_BRANCH);
  const pr = { number: 1, url: URL_1, head: STORY_BRANCH, base: FEATURE_BRANCH, state: "OPEN" as const, checks: FAIL };
  gh = await fakeGh({ remote, prs: [pr], next: 2 });
  const allowed = createAllowedProjects();
  allowed.set([repo.main]);
  services = createServices({
    allowed,
    log: () => {},
    now: clock.now,
    dataDir: join(repo.root, "data"),
    ghCommand: gh.command,
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    prTimers: clock.timers,
  });
  server = await startServer({ token: TOKEN, api: services.api, log: () => {} });
});
afterAll(async () => {
  await server.close();
  await services.close();
  await gh.dispose();
  await repo.dispose();
});

/** The card open in the window, and what the window calls. */
function windowOn(socket: FrameSocket<CardView>) {
  let calls = 0;
  let shown: CardView | null = null;
  const call = async (method: string, of = id) => {
    const n = ++calls;
    socket.send({ id: n, method, params: { dir: repo.main, id: of } });
    return await socket.next((f) => f.id === n);
  };
  return {
    call,
    openCard: async (of = id) => void (shown = (await call("card.watch", of)).result as CardView),
    /** The card once it is as `match` says, with the PR interval passing meanwhile. */
    shows: async (match: (view: CardView) => boolean): Promise<CardView> => {
      await until(() => {
        shown = socket.frames.findLast((f) => f.event === "card.view")?.data ?? shown;
        if (shown && match(shown)) return true;
        clock.advance(120_000);
        return false;
      });
      return shown!;
    },
  };
}
export const onFeature = () => parseCard(repo.show(repo.main, FEATURE_BRANCH, id));
/** Card `of` as main has it. */
export const onMain = (of: string) => parseCard(repo.show(repo.main, "main", of));
export const verified = (view: CardView) => view.ladder.steps.find((s) => s.step === "verified")!.held;

/** Someone merges the PR on GitHub; the head it was merged at. */
export async function mergedOnGithub(): Promise<string> {
  const headSha = repo.git(remote, "rev-parse", STORY_BRANCH).trim();
  mergeOutside(repo, remote);
  await gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha }));
  return headSha;
}
/** STORY-1's folder is locked, so the merge leaves it. */
export const lockFolder = () => void repo.git(repo.main, "worktree", "lock", folder);
/** The user removes that folder. */
export function removeFolder() {
  repo.git(repo.main, "worktree", "unlock", folder);
  repo.git(repo.main, "worktree", "remove", "--force", folder);
}
/** CI's checks of the PR become `checks`. */
export const checksBecome = (checks: unknown[]) => gh.change((s) => void (s.prs[0]!.checks = checks));

/** CI passes on the PR at `url`. */
export const checksPass = (url: string) => gh.change((s) => void (s.prs.find((p) => p.url === url)!.checks = PASS));

/** Runs `then` with a window connected to the server, and closes it. */
export async function withWindow(then: (win: ReturnType<typeof windowOn>) => Promise<void>): Promise<void> {
  const socket = await openFrames<CardView>(`${server.url}?token=${TOKEN}`);
  try {
    await then(windowOn(socket));
  } finally {
    socket.close();
  }
}
