/**
 * BUG-115: an action that had done part of its work when its project could no longer be read says what it did, and then
 * why it stopped. The real Abandon, Accept, Create PR, scanner, watches and git, with a worktree registered halfway
 * once that part is done; GitHub, the chats and the clock are faked.
 */
import { describe, expect, it } from "vitest";
import {
  ABANDON_MESSAGES,
  ACCEPT_MESSAGES,
  changeId,
  evidenceState,
  FEATURE_END_MESSAGES,
  parseCard,
  withHandIn,
  type KnowledgeChange,
} from "@featra/work-format";
import { acceptKnowledgeMessage } from "../src/knowledge-accept.ts";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";
import { abandonWorld, SESSION, STORY_BRANCH } from "./story-abandon-world.ts";

/** Why `work` was refused: `done` first, and then the scan's own error. */
async function expectRefusedAfter(done: string, work: Promise<unknown>) {
  const said = await work.then(
    () => "went through",
    (err: Error) => err.message,
  );
  expect(said.slice(0, done.length)).toBe(done);
  expect(said.slice(done.length)).toMatch(
    done ? /^ Can't read the project's cards\. / : /^Can't read the project's cards\. /,
  );
  expect(said).toMatch(HALF_THERE);
}

describe("an action whose project can't be read once part of it is done", () => {
  describe("on a story", () => {
    const a = abandonWorld();
    const { m } = a;
    const { w } = m;
    const nothingRemoved = () => {
      expect(a.treeExists()).toBe(true);
      // `git branch` fails while the worktree is half registered; this doesn't.
      expect(m.tip(STORY_BRANCH)).toMatch(/^[0-9a-f]{40}$/);
      expect(m.retired).toEqual([]);
    };

    it("Abandon says that it stopped the agent", async () => {
      await a.start({ remote: false });
      await m.verified();
      const { token } = await a.check();
      m.running = true;
      a.onRead = async () => {
        if (a.stopped.length > 0) await halfRegister(w.repo);
      };
      await expectRefusedAfter(ABANDON_MESSAGES.stopped("STORY-1"), a.abandon(true, token));
      expect(a.stopped).toEqual([SESSION]);
      nothingRemoved();
    });

    it("Abandon says that it closed the PR, and nothing of an agent that wasn't running", async () => {
      await a.start();
      await m.verified();
      const { token } = await a.check();
      a.onRead = async () => {
        if ((await w.gh.load()).prs[0]?.state === "CLOSED") await halfRegister(w.repo);
      };
      await expectRefusedAfter(ABANDON_MESSAGES.prClosed, a.abandon(true, token));
      expect(a.stopped).toEqual([]);
      nothingRemoved();
    });

    it.each([1, 2, 3, 4])(
      "Accept, which reads the project again as it goes, is refused with why: read %i",
      async (nth) => {
        await a.start({ remote: false });
        await m.verified("Acceptance");
        let reads = 0;
        const acceptance = createStoryAcceptance({
          // What a watched project's scan answers while it can't be read.
          scan: async () => null,
          read: async (dir) => {
            if (++reads === nth) await halfRegister(w.repo);
            return w.watches.read(dir);
          },
          now: w.clock.now,
          chats: m.chats,
        });
        await expectRefusedAfter("", acceptance.accept(w.repo.main, "STORY-1"));
        expect(reads).toBe(nth);
        expect(evidenceState(await w.read()).accepted).toBe(false);
      },
    );

    it("Accept says that the knowledge changes are saved and the story isn't accepted", async () => {
      await a.start({ remote: false });
      await m.verified("Acceptance");
      const change: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
      const pending = [{ id: changeId(change), change, markers: [] }];
      await w.repo.write(w.tree, withHandIn(await w.read(), { written: [], pending, applied: [] }));
      const acceptance = createStoryAcceptance({
        scan: w.watches.scan,
        read: async (dir) => {
          const saved = w.repo.git(dir, "log", "-1", "--format=%s", STORY_BRANCH).trim();
          if (saved === acceptKnowledgeMessage("STORY-1")) await halfRegister(w.repo);
          return w.watches.read(dir);
        },
        now: w.clock.now,
        chats: m.chats,
      });
      const review = [{ id: changeId(change), keep: true }];
      await expectRefusedAfter(
        ACCEPT_MESSAGES.knowledgeSaved("STORY-1"),
        acceptance.accept(w.repo.main, "STORY-1", review),
      );
      expect(w.repo.git(w.repo.main, "show", `${STORY_BRANCH}:NOTES.md`)).toContain("Run them one at a time.");
      expect(evidenceState(await w.read()).accepted).toBe(false);
    });
  });

  describe("on a feature", () => {
    const w = featureWorld();
    it("Create PR says that the PR is open", async () => {
      await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "openFeaturePrs: false\n" });
      w.beforeLane = async () => {
        await halfRegister(w.repo);
      };
      await expectRefusedAfter(FEATURE_END_MESSAGES.prOpened, w.features.createPr(w.repo.main, "FEAT-1"));
      expect((await w.gh.load()).prs).toMatchObject([{ head: FEATURE_BRANCH, base: "main", state: "OPEN" }]);
      expect(parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "FEAT-1")).pr).toBeNull();
    });
  });
});
