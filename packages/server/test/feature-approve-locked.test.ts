/**
 * BUG-34 review: Approve merged the feature's PR on GitHub, and main, checked out, then can't take the Done card
 * because another git keeps its index locked for longer than Featra waits. As when GitHub can't be fetched then, the
 * merge stands and Featra settles the card later, with the Accept; nothing is reported as failed. Real feature end,
 * accept, merge, settle, checks, PRs, scanner, card lane and git with a real lock file; GitHub is the fake `gh` over
 * a bare remote.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_END_MESSAGES } from "@featra/work-format";
import { checkRun } from "./fake-gh.ts";
import { featureWorld } from "./feature-end-world.ts";

const w = featureWorld();
const ID = "FEAT-1";
const dir = () => w.repo.main;
const ci = { gh: { prs: [], next: 1 }, checks: "ci" as const };

describe("Approve while another git keeps main's index locked (BUG-34 review)", () => {
  it("merges on GitHub and says Featra settles the card later", async () => {
    await w.start(ci);
    await w.gh.change((s) => {
      for (const pr of s.prs) pr.checks = [checkRun("SUCCESS")];
    });
    await w.poll();
    const lock = join(dir(), ".git", "index.lock");
    w.beforeLane = async () => writeFileSync(lock, "");
    try {
      await expect(w.features.approve(dir(), ID)).resolves.toEqual({
        remains: [FEATURE_END_MESSAGES.settleLater("main")],
      });
    } finally {
      rmSync(lock, { force: true });
    }
    expect((await w.gh.load()).prs[0]?.state).toBe("MERGED");
    expect(w.onMain().status).not.toBe("done");
  });
});
