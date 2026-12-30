/**
 * BUG-140: a story in review whose tests prove every criterion shows Verified empty on its card and its Work row for as
 * long as the card says "Not verified". As the local API sends both, over a real repository, watches, checks and PR
 * reads; GitHub, the remote and the clock are faked.
 */
import { afterEach, describe, expect, it } from "vitest";
import { CHECKS_COPY, provenEvent, recordEvidence, type CardView, type WorkList } from "@featra/work-format";
import { GAP_COPY, type EvidenceLadder } from "@featra/work-format/evidence-ladder";
import type { Connection } from "../src/api.ts";
import { createWatchApi } from "../src/api-watch.ts";
import { createWorkApi } from "../src/api-work.ts";
import type { CopyActions } from "../src/copy-actions.ts";
import { createWorkChecks, type WorkChecks } from "../src/work-checks.ts";
import { checkRun, FAKE_GH_TIMEOUT_MS } from "./fake-gh.ts";
import { MINUTE } from "./manual-clock.ts";
import { prWorld, STORY_BRANCH, storyCard } from "./story-prs-world.ts";

const w = prWorld();
const ID = "STORY-1";
const URL = "https://github.com/acme/app/pull/14";
const dir = () => w.repo.main;

let checks: WorkChecks | undefined;
const stops: (() => void)[] = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) stop();
  await checks?.idle();
  checks?.close();
  checks = undefined;
});
const connection = {
  push: () => {},
  keep: (_: number, stop: () => void) => void stops.push(stop),
  unwatch: () => false,
} as Connection;

/** The story in review with its one criterion proven and its PR's check at `conclusion`, read by a Featra that runs. */
async function inReview(where: "ci" | "local", conclusion: string | null) {
  const pr = { number: 14, url: URL, head: STORY_BRANCH, state: "OPEN" as const, checks: [checkRun(conclusion)] };
  await w.start({ yaml: `checksWhere: ${where}\n`, status: "In Review", gh: { prs: [pr], next: 15 } });
  checks = createWorkChecks({
    scan: w.watches.scan,
    read: w.watches.read,
    observe: w.watches.observe,
    allowed: w.allowed,
    settings: w.settings,
    now: w.clock.now,
    timers: w.clock.timers,
    log: (line) => void w.logs.push(line),
    ghCommand: w.gh.command,
    ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
  });
  const acs = [{ text: "It opens", done: true, test: "test/opens.test.ts" }];
  const at = w.clock.now().toISOString();
  const { history } = recordEvidence(storyCard("In Review", { acs }), provenEvent(1), "system", at);
  await w.move("In Review", { pr: URL, acs, history });
  await later();
}

/** The next read of the PR, and what it writes. */
async function later() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await checks?.idle();
  await w.settle();
}
const checkBecomes = async (conclusion: string | null) => {
  await w.gh.change((s) => {
    for (const pr of s.prs) pr.checks = [checkRun(conclusion)];
  });
  await later();
};

const held = (ladder: EvidenceLadder | undefined) => ladder?.steps.filter((s) => s.held).map((s) => s.step);

/** The steps the story's card and its Work row show as reached, and what the card says is missing for Verified. */
async function shown() {
  const deps = { watches: w.watches, allowed: w.allowed, checks: checks!, prs: w.prs };
  const work = createWorkApi({ ...deps, copies: {} as CopyActions, allow: (d) => d, project: dir });
  const watch = createWatchApi({ ...deps, card: () => [dir(), ID] });
  const list = (await work("work.watch", { dir: dir() }, 1, connection)) as WorkList;
  const view = (await watch("card.watch", { dir: dir(), id: ID }, 2, connection)) as CardView | null;
  const row = list.epics.flatMap((e) => e.features.flatMap((f) => f.stories)).find((s) => s.id === ID);
  return {
    card: held(view?.ladder),
    row: held(row?.ladder),
    says: view?.gaps.find((g) => g.step === "verified")?.text,
  };
}
const EMPTY = ["reported", "proven"];
const REACHED = ["reported", "verified", "proven"];

describe("BUG-140: Verified on a proven story in review", () => {
  it("is empty on the card and the Work row once the PR's checks failed, until they pass", async () => {
    await inReview("ci", "FAILURE");
    expect(await shown()).toEqual({ card: EMPTY, row: EMPTY, says: GAP_COPY.prFailing });
    await checkBecomes("SUCCESS");
    expect(await shown()).toEqual({ card: REACHED, row: REACHED, says: undefined });
    await checkBecomes("FAILURE");
    expect(await shown()).toEqual({ card: EMPTY, row: EMPTY, says: GAP_COPY.prFailing });
  });

  it("is empty while the PR's checks run", async () => {
    await inReview("ci", null);
    expect(await shown()).toEqual({ card: EMPTY, row: EMPTY, says: GAP_COPY.prPending });
    await checkBecomes("SUCCESS");
    expect(await shown()).toEqual({ card: REACHED, row: REACHED, says: undefined });
  });

  it("is empty where the checks run on this computer and none has passed, whatever the PR's say", async () => {
    await inReview("local", "SUCCESS");
    // Nothing runs, as no check command is set, which its card then says.
    await checks!.rerun(dir(), ID);
    await later();
    expect(await shown()).toEqual({ card: EMPTY, row: EMPTY, says: GAP_COPY.checksIdle(CHECKS_COPY.noCommand) });
    expect(w.prs.prState(dir(), ID)?.status?.checks).toBe("passing");
  });
});
