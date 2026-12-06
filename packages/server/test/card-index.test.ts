import { existsSync, watch } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openCardIndex, type CardIndex, type OwnerRow } from "../src/card-index.ts";

/**
 * How the index opens (BUG-46 review): another program holding the file never costs its data, a corrupt file is still
 * rebuilt, and a file system without write-ahead logging keeps a rollback journal.
 */
let dir: string;
let file: string;
const open: { close: () => void }[] = [];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "featra-index-"));
  file = join(dir, "featra", "index.sqlite");
  await mkdir(dirname(file));
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const db of open.splice(0)) db.close();
  await rm(dir, { recursive: true, force: true });
});

const index = (log: (message: string) => void = () => {}): CardIndex => {
  const opened = openCardIndex(file, log);
  open.push(opened);
  return opened;
};

/** Another program's connection to the index file. */
const connect = () => {
  const db = new DatabaseSync(file);
  open.push(db);
  return db;
};

/**
 * The names of the files the index's folder sees made, changed or deleted from now on, as the file system reports
 * them. The answer waits for the write-ahead log, which a write makes after any journal would have been made: on
 * Windows a virus scanner holding each new journal blocked the server for about 2 s per write (BUG-56).
 */
const filesMade = () => {
  const names = new Set<string>();
  let logMade: (() => void) | undefined;
  const log = new Promise<void>((resolve) => (logMade = resolve));
  const watcher = watch(dirname(file), (_, name) => {
    if (!name) return;
    names.add(name);
    if (name === "index.sqlite-wal") logMade?.();
  });
  open.push(watcher);
  return async () => {
    await log;
    return [...names];
  };
};

const row = (cardId: string): OwnerRow => ({
  cardId,
  type: "story",
  parent: null,
  status: "Ready",
  owner: "main",
  path: `.featra/cards/${cardId}.md`,
});

describe("opening the index", () => {
  it.each([
    ["writing to", "BEGIN EXCLUSIVE; INSERT INTO kept VALUES (1)", 2],
    ["reading from", "BEGIN; SELECT * FROM kept", 1],
  ])("while another program is %s the file, it fails as locked and deletes nothing", (_, hold, rows) => {
    const other = connect();
    other.exec("CREATE TABLE kept (x INTEGER); INSERT INTO kept VALUES (0)");
    other.exec(hold);
    expect(() => openCardIndex(file)).toThrow(/database is locked/);
    other.exec("COMMIT");
    expect(existsSync(file)).toBe(true);
    expect(connect().prepare("SELECT count(*) AS n FROM kept").get()?.n).toBe(rows);
  });

  it("makes a new index without a rollback journal", async () => {
    const made = filesMade();
    const opened = index();
    opened.setOwners([row("STORY-1")]);
    expect(await made()).not.toContain("index.sqlite-journal");
    expect(opened.owners()).toEqual([row("STORY-1")]);
    expect(connect().prepare("PRAGMA journal_mode").get()?.journal_mode).toBe("wal");
  });

  it("is rebuilt when the file is not a database", async () => {
    index().setOwners([row("STORY-1")]);
    for (const db of open.splice(0)) db.close();
    await writeFile(file, "this is not a database");
    expect(index().owners()).toEqual([]);
  });

  it("rebuilds a broken index without a rollback journal", async () => {
    index().setOwners([row("STORY-1")]);
    for (const db of open.splice(0)) db.close();
    await writeFile(file, "this is not a database");
    const made = filesMade();
    const opened = index();
    opened.setOwners([row("STORY-2")]);
    expect(await made()).not.toContain("index.sqlite-journal");
    expect(opened.owners()).toEqual([row("STORY-2")]);
  });

  it("is rebuilt when it is from another schema version", () => {
    index().setOwners([row("STORY-1")]);
    connect().exec("UPDATE meta SET value = '0' WHERE key = 'schema'");
    for (const db of open.splice(0)) db.close();
    expect(index().owners()).toEqual([]);
  });

  it("keeps a rollback journal, and says so, where the file system refuses write-ahead logging", () => {
    const prepare: (this: DatabaseSync, sql: string) => StatementSync = Reflect.get(DatabaseSync.prototype, "prepare");
    // A file system without shared memory (a network share, \\wsl.localhost) answers the switch with the mode it keeps.
    vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (this: DatabaseSync, sql: string) {
      return prepare.call(this, sql.replace("journal_mode = WAL", "journal_mode"));
    });
    const log = vi.fn<(message: string) => void>();
    const opened = index(log);
    opened.setOwners([row("STORY-1")]);
    expect(log).toHaveBeenCalledWith("The index can't use write-ahead logging on this file system; it uses delete.");
    vi.restoreAllMocks();
    expect(connect().prepare("PRAGMA journal_mode").get()?.journal_mode).toBe("delete");
    expect(opened.owners()).toEqual([row("STORY-1")]);
  });
});

describe("the owners each connection writes", () => {
  it("are written again after another connection changed them", () => {
    const a = index();
    const b = index();
    a.setOwners([row("STORY-1")]);
    b.setOwners([row("STORY-2")]);
    a.setOwners([row("STORY-1")]);
    expect(b.owners()).toEqual([row("STORY-1")]);
  });
});
