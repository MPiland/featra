/**
 * STORY-1 with its checks run on this computer, by the project's own command, accepted and merged on GitHub (BUG-133),
 * and where its folder outlives the merge (BUG-145).
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { evidenceState, isMerged } from "@featra/work-format";
import { acceptedWorld } from "./accepted-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import type { MergeKind } from "./merge-outside.ts";
import type { MergeWorld } from "./story-merge-world.ts";

export interface LocalOptions {
  /** What the check command runs; one that fails by default. */
  script?: string;
  /** Whether the user accepts it before the merge; true by default. */
  accept?: boolean;
  /** More of STORY-1's own commits, before it is in review. */
  work?: () => unknown;
  /** Whether the project is on GitHub; true by default. */
  remote?: boolean;
}

/** What `onTheWay` answers for a story that is merged and never went back to Acceptance. */
export const STAYED_DONE = [true, "Done", true, 1];

export function localChecksWorld(m: MergeWorld) {
  const { w } = m;
  const world = { ...acceptedWorld(m), ...markDoneWorld(m) };

  /** STORY-1 in Acceptance, accepted unless it says otherwise, with its checks run here by `command`, if any. */
  async function accepted(command: string | null, options: LocalOptions = {}) {
    const { script = "process.exit(1);\n", accept = true, work, remote = true } = options;
    const yaml = `checksWhere: local\n${command === null ? "" : `checkCommand: ${command}\n`}`;
    await m.start({ yaml, remote });
    await world.working();
    if (command !== null) await writeFile(join(w.tree, "check.cjs"), script);
    w.repo.commit(w.tree, "Add the check");
    await work?.();
    await w.settings.set(w.repo.main, { confirm: ["command"] });
    const { checks } = world.services(command !== null);
    await world.checksIdle();
    await w.moveOn("In Review");
    await world.checksIdle();
    await w.moveOn("Acceptance");
    await world.checksIdle();
    if (accept) await world.accept();
    return checks;
  }

  return {
    ...world,
    accepted,
    /** STORY-1 Done on its folder's checks, which pass unless `options` say otherwise, before it is merged. */
    done: async (options: LocalOptions = {}) => {
      await accepted("node check.cjs", { script: "process.exit(0);\n", ...options });
      await w.settle();
      const card = await w.read();
      expect([card.status, evidenceState(card).verified]).toEqual(["Done", true]);
    },
    /** The PR was merged on GitHub as `kind`, which says with which commit when `named`, and Featra sees it. */
    mergedSeen: async (kind?: MergeKind, named?: boolean) => {
      await world.mergedOnGithub(kind, named);
      await world.nextPoll();
      await world.checksIdle();
      await w.settle();
      expect(isMerged(world.onFeature())).toBe(true);
    },
    /** STORY-1 as its feature has it: whether it is merged, its stage and Verified, and how often it was in Acceptance. */
    onTheWay: () => {
      const card = world.onFeature();
      const stages = card.history.filter((e) => e.field === "status" && e.to === "Acceptance");
      return [isMerged(card), card.status, evidenceState(card).verified, stages.length];
    },
    /** Someone merges it on GitHub as `kind` while its folder is locked, so the folder stays. */
    mergedKept: async (kind?: MergeKind) => {
      world.lockFolder();
      await world.mergedOnGithub(kind);
      await world.nextPoll();
      await world.checksIdle();
      expect([existsSync(w.tree), isMerged(world.onFeature()), world.onFeature().status]).toEqual([
        true,
        true,
        "Acceptance",
      ]);
    },
  };
}
