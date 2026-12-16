/**
 * BUG-78 review: when a newer run of a bug replaces the one in flight. Only another own commit, or the bug's card gone,
 * stops it; a project that couldn't be read for a moment, or a commit git couldn't give, leaves it running. The real
 * rule (check-evidence.ts), on what bug-checks.ts reads; and the real read and requests a bug's run is stopped through.
 */
import { describe, expect, it } from "vitest";
import { ownMovedFrom, ownMovedWhen } from "../src/check-evidence.ts";
import { createCheckRequests } from "../src/check-requests.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { gate } from "./gate.ts";

const OWN = "a".repeat(40);
const NEXT = "b".repeat(40);
const DIR = "project";
const ID = "BUG-1";

describe("a bug's run, as its own commit is read again (BUG-78 review)", () => {
  it("is replaced by another own commit, or its card gone", () => {
    expect(ownMovedFrom(OWN, { commit: NEXT })).toBe(true);
    expect(ownMovedFrom(OWN, "gone")).toBe(true);
  });

  it("goes on while its commit is still the own one, or the read failed for a moment", () => {
    expect(ownMovedFrom(OWN, { commit: OWN })).toBe(false);
    expect(ownMovedFrom(OWN, "unread")).toBe(false);
    expect(ownMovedFrom(OWN, { commit: null })).toBe(false);
  });

  it("isn't stopped by a newer request while the project can't be read for a moment", async () => {
    const requests = createCheckRequests(
      async () => null,
      () => {},
      "Bug checks",
    );
    let reads = 0;
    // The project can't be read: the scan a bug's run reads its own commit again through answers nothing.
    const scanDir = async () => {
      reads += 1;
      return null;
    };
    const started = gate();
    const held = gate();
    const decided = gate<boolean>();
    const stopped: boolean[] = [];
    requests.runs(async (dir, id, run) => {
      if (stopped.length === 0) {
        const replaced = ownMovedWhen(scanDir, createMergeGit(), dir, id, OWN);
        run.supersededWhen(async () => {
          const answer = await replaced();
          decided.open(answer);
          return answer;
        });
        started.open();
        await held.passed;
      }
      stopped.push(run.signal.aborted);
      return null;
    });
    const first = requests.request(DIR, ID);
    await started.passed;
    const newer = requests.request(DIR, ID);
    expect(await decided.passed).toBe(false);
    // Whatever the answer set going runs before the next turn of the event loop.
    await new Promise((go) => setImmediate(go));
    held.open();
    await Promise.all([first, newer]);
    expect(reads).toBe(1);
    expect(stopped).toEqual([false, false]);
  });
});
