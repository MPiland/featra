/**
 * What the user sees of a card whose worktree has lost its files, and can do with it (BUG-157): it comes from the last
 * commit, says what is wrong, offers nothing that writes, and its evidence still opens.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { WorkList } from "@featra/work-format";
import { cardViewIn } from "../src/card-actions.ts";
import { createCopyActions } from "../src/copy-actions.ts";
import { createEvidenceFiles } from "../src/evidence-files.ts";
import { filesMissing, folderMissing } from "../src/folder-missing.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { card, cardPath } from "./card-repo.ts";
import { lostWorktree, offered } from "./lost-worktree.ts";

const w = lostWorktree();
const EVIDENCE = ".featra/evidence/FEAT-1/STORY-2/notes.txt";
const view = async (id: string) => cardViewIn(await w.scanner.scan(w.repo.main), id);
const rowOf = (list: WorkList | undefined) => list?.epics[0]?.features[0];

beforeEach(async () => {
  // Approved on its branch, as main has it too, so its card offers Start; STORY-2 is on the branch alone.
  const acs = [{ text: "It says why", done: true, test: null, evidence: EVIDENCE }];
  await w.repo.write(w.side, card("FEAT-1", "feature", null, "approved", { title: "On its branch" }));
  await w.repo.write(w.side, card("STORY-2", "story", "FEAT-1", "Ready", { title: "New there", acs }));
  await mkdir(join(w.side, EVIDENCE, ".."), { recursive: true });
  await writeFile(join(w.side, EVIDENCE), "All green.\n");
  w.repo.commit(w.side, "add STORY-2");
});

describe.each<[string, () => Promise<void>]>([
  ["whose folder is missing", w.loseFolder],
  ["whose files are gone", w.loseFiles],
])("the cards of a worktree %s", (_how, lose) => {
  it("offer nothing that writes, in the card or in the list, though they did before", async () => {
    const before = await w.scanner.scan(w.repo.main);
    expect(offered(cardViewIn(before, "FEAT-1"))).toContain("startable");
    expect(offered(cardViewIn(before, "STORY-2"))).toContain("abandonable");
    expect(rowOf(before?.list)).not.toHaveProperty("unread");

    await lose();
    const scan = await w.scanner.scan(w.repo.main);
    for (const id of ["FEAT-1", "STORY-1", "STORY-2"]) {
      const shown = cardViewIn(scan, id);
      expect(shown).toMatchObject({ id, unread: true, parentOptions: [] });
      expect(offered(shown)).toEqual([]);
      expect(shown?.statusOptions.map((o) => o.value)).toEqual([shown?.status]);
      expect(shown?.gaps.filter((g) => g.action !== null)).toEqual([]);
    }
    const row = rowOf(scan?.list);
    expect(row?.unread).toBeDefined();
    expect(row?.stories.map((s) => [s.id, s.unread])).toEqual([
      ["STORY-1", true],
      ["STORY-2", true],
    ]);
  });

  it("come from the branch's last commit, also those no other copy has", async () => {
    await lose();
    expect(await view("FEAT-1")).toMatchObject({ title: "On its branch", status: "approved" });
    expect(await view("STORY-2")).toMatchObject({ title: "New there", status: "Ready" });
  });

  it("have their evidence read from that commit", async () => {
    await lose();
    const files = createEvidenceFiles({ scan: w.scanner.scan, dataDir: w.repo.root, log: () => {} });
    expect(await files.read(w.repo.main, "STORY-2", EVIDENCE)).toMatchObject({ ok: true, name: "notes.txt" });
  });

  it("aren't written with an edit made in another copy", async () => {
    await w.repo.write(w.repo.main, card("STORY-1", "story", "FEAT-1", "Ready", { title: "Edited in main" }));
    await lose();
    const { stale } = (await w.scanner.scan(w.repo.main))?.list ?? { stale: [] };
    expect(stale).toMatchObject([{ cardId: "STORY-1", unread: true }]);
    const actions = createCopyActions({ git: createRepoGit(), scan: w.scanner.scan, now: () => new Date(0) });
    expect(await actions.apply(w.repo.main, `main|${cardPath("STORY-1")}`)).toMatchObject({ ok: false });
  });
});

describe("what is said of a worktree that lost its files", () => {
  it("names the missing folder and the two ways on in the card, and is short in the list", async () => {
    await w.loseFolder();
    const scan = await w.scanner.scan(w.repo.main);
    for (const id of ["FEAT-1", "STORY-2"])
      expect(cardViewIn(scan, id)?.readOnly).toBe(folderMissing(w.side, w.repo.main));
    expect(rowOf(scan?.list)?.unread).toBe("folder");
    expect(scan?.list.problems).toEqual([]);
  });

  it("names the folder and how to get its files back while it is there, and is short in the list", async () => {
    await w.loseFiles();
    const scan = await w.scanner.scan(w.repo.main);
    for (const id of ["FEAT-1", "STORY-2"])
      expect(cardViewIn(scan, id)?.readOnly).toBe(filesMissing(w.side, cardPath(id)).message);
    expect(rowOf(scan?.list)?.unread).toBe("files");
  });
});
