import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { indexFile } from "../src/card-index.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner } from "../src/work-scan.ts";
import { card, cardRepo, type CardRepo } from "./card-repo.ts";

/**
 * BUG-46: the index is written synchronously, so while a write waits on the file the whole server waits, every answer
 * with it. On the Windows runner each write waited up to 2 s ("The server was blocked for 2076 ms" during a scan that
 * ran no git). A scan writes only what changed, and a reader holding the file never holds a write up.
 */
let repo: CardRepo;
const scanner = createScanner(createRepoGit());
const file = () => indexFile(join(repo.main, ".git"));

beforeAll(async () => {
  repo = await cardRepo();
  await repo.write(repo.main, card("FEAT-1", "feature", null, "approved"));
  await repo.write(repo.main, card("STORY-1", "story", "FEAT-1", "Ready"));
  repo.commit(repo.main, "plan");
  await scanner.scan(repo.main);
});

afterAll(async () => {
  await scanner.close();
  await repo.dispose();
});

/** Another connection to the index, as another program reading the file has. */
function reader() {
  const db = new DatabaseSync(file());
  const version = () => Number(db.prepare("PRAGMA data_version").get()?.data_version);
  return { db, version };
}

describe("the index's writes (BUG-46)", () => {
  it("a scan that finds the same cards as the last writes nothing", async () => {
    const other = reader();
    try {
      const before = other.version();
      await scanner.scan(repo.main);
      await scanner.scan(repo.main);
      expect(other.version()).toBe(before);
    } finally {
      other.db.close();
    }
  });

  it("a scan that changes the cards writes them while another program holds the file open for reading", async () => {
    const other = reader();
    try {
      other.db.exec("BEGIN");
      other.db.prepare("SELECT count(*) FROM owners").get();
      await repo.write(repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
      const scan = await scanner.scan(repo.main);
      expect(scan?.resolution.cards.map((c) => c.card.id)).toContain("STORY-2");
      other.db.exec("COMMIT");
      const owners = other.db.prepare("SELECT card_id FROM owners ORDER BY card_id").all();
      expect(owners.map((o) => o.card_id)).toEqual(["FEAT-1", "STORY-1", "STORY-2"]);
    } finally {
      other.db.close();
    }
  });
});
