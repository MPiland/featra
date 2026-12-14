/**
 * BUG-62: a merge that answers late names the step it waited on. Each step of the settle after a merge (the card
 * lane, the scans, the card's commit, the worktree's removal and the remote branch's deletion) is timed, and one that
 * takes SLOW_MS or more is logged. Real merge, settle, scanner, card lane and git over a bare remote standing in for
 * GitHub; the platform's timing clock is faked (story-merge-world.ts), and moved on only where a test makes a step slow.
 */
import { describe, expect, it } from "vitest";
import { runGit } from "../src/git-run.ts";
import { SLOW_MS } from "../src/slow-log.ts";
import { mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const SLOW = SLOW_MS * 6;

const settling = () => m.logs.filter((line) => line.startsWith("Settling "));

describe("the settle's timing (BUG-62)", () => {
  it("logs nothing when no step is slow", async () => {
    await m.start();
    await m.verified();
    await m.merges.merge(w.repo.main, "STORY-1");
    expect(settling()).toEqual([]);
  });

  it("names the remote branch's deletion when the push waits", async () => {
    await m.start();
    await m.verified();
    m.gitRun = async (command, root, args, options) => {
      const run = await runGit(command, root, args, options);
      if (args[0] === "push" && args.includes("--delete")) m.elapse(SLOW);
      return run;
    };
    await m.merges.merge(w.repo.main, "STORY-1");
    expect(settling()).toEqual([`Settling STORY-1: deleting its remote branch took ${SLOW} ms`]);
  });

  it("names the card lane when the settle waits behind another writer", async () => {
    await m.start();
    await m.verified();
    let held: Promise<void> | undefined;
    let queued!: () => void;
    const settleQueued = new Promise<void>((resolve) => {
      queued = resolve;
    });
    // Another writer takes the lane as the session ends and holds it until the settle has queued behind it; the clock
    // moves on before it lets go.
    m.onRetire = async () => {
      held = m.lane.exclusive(async () => {
        await settleQueued;
        m.elapse(SLOW);
      });
      const real = m.lane.exclusive.bind(m.lane);
      m.lane.exclusive = <T>(job: () => Promise<T>) => {
        const result = real(job);
        queued();
        return result;
      };
    };
    await m.merges.merge(w.repo.main, "STORY-1");
    await held;
    expect(settling()).toEqual([`Settling STORY-1: waiting for the card lane took ${SLOW} ms`]);
  });
});
