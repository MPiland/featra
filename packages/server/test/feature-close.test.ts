/**
 * Closing while the features' PRs are being read (BUG-135's journey hung on it): a read that waited on GitHub scans
 * nothing afterwards, as a scan would open the closed index of the project again. The real feature end and settings.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { gate } from "./gate.ts";
import { until } from "./until.ts";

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

  it("opens no PR once GitHub says that there is none yet (BUG-137)", async () => {
    const file = join(w.repo.root, "hold");
    await writeFile(file, "");
    const started = w.start({ checks: "ci", gh: { hold: { call: `pr list --head ${FEATURE_BRANCH}`, file } } });
    await until(async () => w.gh !== undefined && (await w.callsOf("pr list")).length > 0);
    const read = w.features.refresh(w.repo.main);
    w.features.close();
    await rm(file);
    await read;
    expect(await w.callsOf("api repos/{owner}/{repo}/pulls")).toEqual([]);
    await started;
  });
});
