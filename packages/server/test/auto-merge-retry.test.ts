/**
 * BUG-97: a merge refused for something that passes is tried again by a timer, as nothing Featra sees need change once it
 * has. The first try comes after 15 seconds, also for a story whose folder is off its branch, and none comes in a
 * project removed meanwhile or once auto-merge has closed. The real auto-merge, merge, scanner and watches, and real git;
 * the chat manager and the clock are faked, and the first merge is refused by the test.
 */
import { describe, expect, it } from "vitest";
import { isMerged } from "@featra/work-format";
import { ApiError } from "../src/api-error.ts";
import type { AutoMerge } from "../src/auto-merge.ts";
import { ownedIn } from "../src/card-actions.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { gate } from "./gate.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";
import { stops, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
const BUSY = "Git is busy just now.";

/** The real merge, whose first try is refused with something that passes, once `ready` has settled. */
function busyOnce(ready: Promise<unknown> = Promise.resolve()) {
  let tries = 0;
  const merge: typeof m.merges.merge = async (...args) => {
    tries += 1;
    if (tries > 1) return m.merges.merge(...args);
    await ready;
    throw new ApiError(BUSY);
  };
  return { merge, tries: () => tries };
}

describe("a merge refused for something that passes", () => {
  it("is tried again after 15 seconds, and merges", async () => {
    await m.start({ remote: false });
    await proven();
    const busy = busyOnce();
    const auto = autoMerge(busy.merge);
    await settled(auto);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${BUSY}`]);
    w.clock.advance(14_999);
    await auto.idle();
    expect(busy.tries()).toBe(1);
    w.clock.advance(1);
    await auto.idle();
    expect(busy.tries()).toBe(2);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("is tried again after git couldn't list the project's worktrees (BUG-111)", async () => {
    await m.start({ remote: false });
    await proven();
    let tries = 0;
    const auto = autoMerge(async (...args) => {
      tries += 1;
      const half = tries === 1 ? await halfRegister(w.repo) : null;
      return m.merges.merge(...args).finally(() => half?.finish());
    });
    await settled(auto);
    expect(m.logs.join("\n")).toMatch(/^STORY-1 didn't merge on its own: Can't read the project's cards\. /);
    expect(m.logs.join("\n")).toMatch(HALF_THERE);
    w.clock.advance(15_000);
    await auto.idle();
    expect(tries).toBe(2);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("is tried again when a rebase had taken its folder off its branch, and says what it waits for then", async () => {
    await m.start({ remote: false });
    m.running = true;
    await proven();
    const busy = busyOnce();
    const auto = autoMerge(busy.merge);
    await settled(auto);
    stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    const offBranch = async () =>
      ownedIn(await w.watches.scan(w.repo.main), "STORY-1")?.owned.owner.kind !== "worktree";
    await until(offBranch);
    m.running = false;
    m.chatsChanged();
    await auto.idle();
    expect(busy.tries()).toBe(1);
    expect(m.logs).toEqual([]);
    w.clock.advance(15_000);
    await auto.idle();
    expect(busy.tries()).toBe(2);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${UNFINISHED}`]);
    stopAll();
  });

  it("isn't tried again in a project removed while it waited", async () => {
    await m.start({ remote: false });
    await proven();
    const busy = busyOnce();
    const auto = autoMerge(busy.merge);
    await settled(auto);
    const before = w.clock.timersSet();
    w.allowed.set([]);
    await auto.idle();
    expect(before).toBeGreaterThan(0);
    expect(w.clock.timersSet()).toBe(0);
    stopAll();
  });

  const ends: [string, (auto: AutoMerge) => void][] = [
    ["its project was removed", () => w.allowed.set([])],
    ["auto-merge closed", (auto) => auto.close()],
  ];
  it.each(ends)("sets no timer when %s while it ran", async (_what, end) => {
    await m.start({ remote: false });
    await proven();
    const refused = gate();
    const busy = busyOnce(refused.passed);
    const auto = autoMerge(busy.merge);
    await until(() => busy.tries() === 1);
    end(auto);
    const before = w.clock.timersSet();
    refused.open();
    await auto.idle();
    expect(w.clock.timersSet()).toBe(before);
    expect(busy.tries()).toBe(1);
    stopAll();
  });
});
