/**
 * A story merged on GitHub in Acceptance while its folder stays (BUG-136, BUG-149), and the Inbox's real review of the
 * knowledge its card brings.
 */
import { expect } from "vitest";
import {
  changeId,
  isMerged,
  nextHandIn,
  handInOf,
  withHandIn,
  type HandInState,
  type KnowledgeChange,
} from "@featra/work-format";
import { createKnowledgeInbox, type KnowledgeInboxDeps } from "../src/knowledge-inbox.ts";
import { acceptedWorld } from "./accepted-world.ts";
import type { MergeWorld } from "./story-merge-world.ts";

export function keptFolderWorld(m: MergeWorld) {
  const { w } = m;
  const world = acceptedWorld(m);
  return {
    ...world,
    /** STORY-1 in Acceptance with `checks`, merged on GitHub while its folder stays. `before` runs first. */
    kept: async (checks: unknown[], before: () => unknown = () => {}) => {
      await world.inAcceptance(checks);
      await before();
      world.lockFolder();
      await world.mergedOnGithub();
      await world.nextPoll();
      expect(m.treeExists()).toBe(true);
      expect(isMerged(world.onFeature())).toBe(true);
    },
    /** STORY-1's session hands in `changes`, which wait for the user as `state`: those that waited before are replaced. */
    handsIn: async (state: HandInState, changes: readonly KnowledgeChange[]) => {
      const pending = changes.map((change) => ({ id: changeId(change), change, markers: [], removed: [] }));
      const card = await w.read();
      await w.repo.write(w.tree, withHandIn(card, nextHandIn(handInOf(card), state, pending)));
      await w.settle();
    },
    inbox: (write?: KnowledgeInboxDeps["write"]) =>
      createKnowledgeInbox({
        scan: w.watches.scan,
        read: w.watches.read,
        observe: w.watches.observe,
        allowed: { dirs: () => [], has: () => false, onChange: () => () => {} },
        now: w.clock.now,
        log: (line) => void m.logs.push(line),
        lane: m.lane,
        ...(write ? { write } : {}),
      }),
  };
}
