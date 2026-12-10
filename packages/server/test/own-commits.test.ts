/**
 * BUG-61: after Featra commits a card onto a feature branch nobody has checked out, the next read of the project sees
 * that commit, though the file watcher never hears the ref move (as on macOS, late). Each writer onto such a branch
 * writes twice in a row: the second reads the card again, and is refused as "moved" or reads the old card if the read
 * reuses git's last answer. And git is read again only after Featra's own commits, not on every read.
 * The world of the UAT tests (uat-world.ts: real repository, scanner, watches, card lane and services; only the chat
 * manager is faked), with a file watcher that never fires and UAT off unless a test turns it on.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { changesOf, parseCard, summaryOf, type BugReport } from "@featra/work-format";
import { ownedIn } from "../src/card-actions.ts";
import { createBugFiling } from "../src/bug-filing.ts";
import { createFeatureChanges } from "../src/feature-changes.ts";
import { createFeatureSummary } from "../src/feature-summary.ts";
import { BRANCH, LEAD, LEAD_CHATS, uatWorld, type UatWorld } from "./uat-world.ts";
import { silentWatch } from "./watch-spy.ts";

const now = () => new Date("2026-12-08T10:00:00Z");
let w: UatWorld;
const dir = () => w.repo.main;

beforeEach(async () => {
  w = await uatWorld({ watchFolder: silentWatch });
  await w.start({ yaml: "" });
  w.others = LEAD_CHATS;
});

afterEach(async () => {
  await w.dispose();
});

const report = (title: string): BugReport => ({ title, description: `${title}, every time.`, cause: null });
/** Card `id` as the feature's branch has it. */
const onBranch = (path: string) => parseCard(w.repo.git(w.repo.main, "show", `${BRANCH}:${path}`) + "\n");

describe("bug filing onto the feature's branch", () => {
  it("lists the bug at once, and files a second one right after", async () => {
    const bugs = createBugFiling({ scan: w.watches.scan, now, lane: w.lane });
    const first = await bugs.file(dir(), report("Saves twice"), "feature:FEAT-1", "user");
    const shown = await w.watches.shown(dir());
    expect(ownedIn(shown, first.id)?.owned.owner).toEqual({ kind: "feature", branch: BRANCH });
    const second = await bugs.file(dir(), report("Loses the draft"), "feature:FEAT-1", "user");
    expect(second.id).not.toBe(first.id);
    const scan = await w.watches.scan(dir());
    const path = (id: string) => ownedIn(scan, id)?.owned.path ?? "";
    expect(onBranch(path(first.id)).title).toBe("Saves twice");
    expect(onBranch(path(second.id)).title).toBe("Loses the draft");
  });
});

describe("feature changes on the feature's branch", () => {
  it("dismisses the changes just asked", async () => {
    const changes = createFeatureChanges({ scan: w.watches.scan, now, lane: w.lane, chats: w.chats });
    expect(await changes.ask(dir(), "FEAT-1", "Rename Save to Keep.")).toEqual({ recorded: true });
    await changes.dismiss(dir(), "FEAT-1");
    const history = w.onBranch().history.map((e) => e.field);
    expect(history.slice(-2)).toEqual(["changes-asked", "changes-dismissed"]);
    expect(changesOf(w.onBranch())).toBeNull();
  });
});

describe("the Dev Lead's summary on the feature's branch", () => {
  it("is written again right after it was written", async () => {
    const summary = createFeatureSummary({ scan: w.watches.scan, now, lane: w.lane, chats: w.chats });
    await summary.write(dir(), { feature: "FEAT-1", summary: "Sign in works." }, LEAD);
    await summary.write(dir(), { feature: "FEAT-1", summary: "Sign in and out work." }, LEAD);
    expect(summaryOf(w.onBranch())?.text).toBe("Sign in and out work.");
  });
});

describe("reading git again", () => {
  it("happens after Featra's own commit, not on each read: asking whether UAT is on reads no git", async () => {
    const reads = w.gitReads;
    expect(await w.uat.on(dir())).toBe(false);
    expect(await w.uat.on(dir())).toBe(false);
    await w.watches.scan(dir());
    expect(w.gitReads).toBe(reads);
    const summary = createFeatureSummary({ scan: w.watches.scan, now, lane: w.lane, chats: w.chats });
    await summary.write(dir(), { feature: "FEAT-1", summary: "Sign in works." }, LEAD);
    expect(w.gitReads).toBe(reads + 1);
    await w.uat.on(dir());
    expect(w.gitReads).toBe(reads + 1);
  });
});
