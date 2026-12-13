/**
 * STORY-100 review: a bug is checked as a story is, but has no screenshots of its own. A report moving one to review
 * starts no capture, so its move on to Acceptance is never refused as still capturing, while a story's is. The real
 * report service, scanner, card lane, rules and a real repository; only the capture of pages (the dev server and the
 * host's browser) is held open, as the platform it stands for.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DESIGN_REVIEW_ERRORS } from "@featra/work-format";
import { createCardReport } from "../src/card-report.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";

let repo: CardRepo;
const scanner = createScanner(createRepoGit());
const LEAD = { chat: "lead-1", story: null };
const AC = [{ text: "Focus stays", done: false, test: null }];

beforeAll(async () => {
  repo = await cardRepo();
  await writeFile(join(repo.main, ".featra", "config.yaml"), "version: 1\ndesignReview: true\n");
  await repo.write(repo.main, { ...card("FEAT-1", "feature", null, "approved"), extra: { "drafted-by": LEAD.chat } });
  await repo.write(repo.main, { ...card("BUG-1", "bug", "FEAT-1", "In Progress"), acs: AC });
  await repo.write(repo.main, { ...card("STORY-2", "story", "FEAT-1", "In Progress"), acs: AC });
  repo.commit(repo.main, "plan");
});
afterAll(async () => {
  await scanner.close();
  await repo.dispose();
});

/** The report service, with a capture held open until `release`; which cards it was asked to capture. */
function held() {
  const asked: string[] = [];
  const gate = { open: () => {} };
  const open = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
  const release = () => gate.open();
  const attach = async (_dir: string, id: string) => {
    asked.push(id);
    await open;
    return [];
  };
  const reports = createCardReport({ scan: (dir) => scanner.scan(dir), now: () => new Date(), proof: { attach } });
  const move = (id: string, stage: string) => reports.report(repo.main, LEAD, "Dev Lead", { card: id, stage });
  return { asked, release, move };
}

describe("a report moving a card to review, its screenshots still being captured", () => {
  it("holds a story's move on to Acceptance", async () => {
    const r = held();
    const toReview = r.move("STORY-2", "In Review");
    await expect(r.move("STORY-2", "Acceptance")).rejects.toThrow(DESIGN_REVIEW_ERRORS.capturing("STORY-2"));
    r.release();
    await toReview;
    expect(r.asked).toEqual(["STORY-2"]);
  });

  it("captures nothing for a bug, so its move on to Acceptance isn't refused", async () => {
    const r = held();
    const toReview = r.move("BUG-1", "In Review");
    await expect(r.move("BUG-1", "Acceptance")).resolves.toMatchObject({ card: "BUG-1" });
    r.release();
    await toReview;
    expect(r.asked).toEqual([]);
  });
});
