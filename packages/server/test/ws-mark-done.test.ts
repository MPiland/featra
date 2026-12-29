/**
 * BUG-133's journey over the real socket and the real services, on a real repository and bare remote: a story in
 * Acceptance is accepted, its PR is merged on GitHub though CI's check failed, and its open card says why it isn't
 * Verified. The user marks it done anyway: it is Done, the card still reads Not verified, and CI's later pass makes it
 * Verified. Only GitHub (`gh`) and the clock are stood in for.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARK_DONE_MESSAGES, parseCard, UNVERIFIED_WHY, type CardView } from "@featra/work-format";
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
const id = "STORY-1";
const clock = manualClock(Date.parse("2026-12-29T10:00:00Z"));
let repo: CardRepo;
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
  const call = async (method: string, params: object = { dir: repo.main, id }) => {
    const n = ++calls;
    socket.send({ id: n, method, params });
    return await socket.next((f) => f.id === n);
  };
  return {
    call,
    openCard: async () => void (shown = (await call("card.watch")).result as CardView),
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
const onFeature = () => parseCard(repo.show(repo.main, FEATURE_BRANCH, id));
const verified = (view: CardView) => view.ladder.steps.find((s) => s.step === "verified")!.held;

describe("BUG-133: a story merged on GitHub without its checks passing, over the socket", () => {
  it("is accepted, says why it isn't Verified, is marked done by the user, and is Verified once CI passes", async () => {
    const socket = await openFrames<CardView>(`${server.url}?token=${TOKEN}`);
    try {
      const { call, openCard, shows } = windowOn(socket);
      await openCard();
      await shows((v) => v.prState?.status?.checks === "failing");
      // Not merged yet, so it can't be finished this way.
      expect(await call("story.markDone")).toMatchObject({ ok: false, error: MARK_DONE_MESSAGES.notAccepted(id) });
      expect(await call("story.accept")).toMatchObject({ ok: true });
      expect(await call("story.markDone")).toMatchObject({ ok: false, error: MARK_DONE_MESSAGES.notMerged(id) });

      const headSha = repo.git(remote, "rev-parse", STORY_BRANCH).trim();
      mergeOutside(repo, remote);
      await gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha }));
      const stuck = await shows((v) => v.gaps.some((g) => g.action === "mark-done"));
      expect(stuck.status).toBe("Acceptance");
      expect(stuck.gaps.filter((g) => g.action === "mark-done")).toEqual([
        { step: "verified", text: `Not verified: ${UNVERIFIED_WHY.prFailed}.`, action: "mark-done" },
      ]);

      expect(await call("story.markDone")).toMatchObject({ ok: true, result: null });
      const done = await shows((v) => v.status === "Done");
      expect(done.gaps).toEqual([
        {
          step: "verified",
          text: `Not verified: ${UNVERIFIED_WHY.prFailed}. You marked it done anyway.`,
          action: null,
        },
      ]);
      expect(verified(done)).toBe(false);
      expect(onFeature().history.findLast((e) => e.field === "done-anyway")).toMatchObject({
        to: UNVERIFIED_WHY.prFailed,
        by: "user",
      });

      await gh.change((s) => void (s.prs[0]!.checks = PASS));
      const after = await shows(verified);
      expect(after).toMatchObject({ status: "Done", gaps: [] });
    } finally {
      socket.close();
    }
  });
});
