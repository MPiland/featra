/**
 * Closing while the features' PRs are being read (BUG-135's journey hung on it): a read that waited on GitHub scans
 * nothing afterwards, as a scan would open the closed index of the project again. The real feature end and settings.
 */
import { describe, expect, it } from "vitest";
import { featureWorld } from "./feature-end-world.ts";
import { gate } from "./gate.ts";

const w = featureWorld();

describe("closing during a read of the features' PRs", () => {
  it("scans the project no more once GitHub answers", async () => {
    const { scan } = w.watches;
    let closed = false;
    let late = 0;
    w.watches.scan = (dir) => {
      if (closed) late++;
      return scan(dir);
    };
    await w.start({ checks: "ci" });
    const { githubUse } = w.settings;
    const answer = gate();
    const asked = gate();
    w.settings.githubUse = async (dir) => {
      asked.open();
      await answer.passed;
      return githubUse(dir);
    };
    const read = w.features.refresh(w.repo.main);
    await asked.passed;
    w.features.close();
    closed = true;
    answer.open();
    await read;
    expect(late).toBe(0);
  });
});
