/** The real Mark done anyway (BUG-133) in the merge world, with the checks this computer runs. */
import { afterEach } from "vitest";
import { waitingFor } from "@featra/tooling/waits";
import type { CardView } from "@featra/work-format";
import type { EvidenceGap } from "@featra/work-format/evidence-ladder";
import { writeAtomic } from "../src/atomic-write.ts";
import { cardViewIn } from "../src/card-actions.ts";
import { createMarkDone, type MarkDone, type MarkDoneDeps } from "../src/mark-done.ts";
import { createWorkChecks, type WorkChecks } from "../src/work-checks.ts";
import { FAKE_GH_TIMEOUT_MS } from "./fake-gh.ts";
import type { MergeWorld } from "./story-merge-world.ts";

const noNews = () => {};

export function markDoneWorld(m: MergeWorld) {
  const { w } = m;
  let checks: WorkChecks | undefined;
  let marks: MarkDone | undefined;
  let onNews = noNews;
  let afterReads: (() => unknown)[] = [];
  const writes: NonNullable<MarkDoneDeps["write"]>[] = [];
  afterEach(async () => {
    await checks?.idle();
    checks?.close();
    checks = marks = undefined;
    afterReads = [];
    writes.length = 0;
  });
  /** The project as read for a mark, and then what a test does before the mark goes on. */
  const read = async (dir: string) => {
    const scan = await w.watches.read(dir);
    await afterReads.shift()?.();
    return scan;
  };

  /** As a Featra that has just started has them: the checks watch the project once `watched`. */
  function services(watched = false) {
    const deps = {
      scan: (dir: string) => w.watches.scan(dir),
      read: w.watches.read,
      now: w.clock.now,
      lane: m.lane,
      settings: w.settings,
      log: (line: string) => void m.logs.push(line),
      ghCommand: w.gh.command,
      ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
      ended: () => w.closing,
    };
    checks?.close();
    checks = createWorkChecks({
      ...deps,
      observe: w.watches.observe,
      allowed: watched ? w.allowed : { dirs: () => [], has: () => false, onChange: () => () => {} },
      timers: w.clock.timers,
    });
    marks = createMarkDone({
      ...deps,
      read,
      checks,
      write: (file, text) => (writes.shift() ?? writeAtomic)(file, text),
      // The world's PRs are others after a restart.
      prs: { verdictOf: (dir, id, url) => w.prs.verdictOf(dir, id, url) },
      repush: (dir) => {
        w.watches.repush(dir);
        onNews();
      },
    });
    return { checks, marks };
  }
  const now = () => (checks && marks ? { checks, marks } : services());

  /** STORY-1's card as the window has it. */
  async function view(): Promise<CardView> {
    const scan = await w.watches.scan(w.repo.main);
    const state = w.prs.prState(w.repo.main, "STORY-1");
    const built = cardViewIn(scan, "STORY-1", now().checks.checksFor(w.repo.main, "STORY-1"), state);
    return now().marks.decorate(w.repo.main, scan, built)!;
  }

  return {
    services,
    /** What the next marks write a card to the disk with, one each, in place of the server's own write. */
    writes,
    view,
    /** Once the cards are sent to the window again for what Mark done anyway learned. */
    shownAgain: () =>
      waitingFor(
        "the cards to be sent again",
        new Promise<void>((resolve) => {
          onNews = resolve;
        }),
      ),
    /** What STORY-1's card says beside Verified, and offers there. */
    gap: async (): Promise<EvidenceGap | undefined> => (await view()).gaps.find((g) => g.step === "verified"),
    /** The user's confirmed click. */
    mark: async () => {
      await now().marks.mark(w.repo.main, "STORY-1");
      await w.settle();
    },
    checksIdle: () => now().checks.idle(),
    /**
     * Runs `then` between a mark's read of the project to decide on and its write: its second read, as the first is to
     * read the checks again.
     */
    beforeWrite: (then: () => unknown) => void (afterReads = [() => {}, then]),
  };
}
