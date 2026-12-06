/**
 * The SQLite index (ADR 0012, ADR 0016) at `<git common dir>/featra/index.sqlite`, shared by every worktree of a
 * repository. It holds only what files and git reproduce: card-file texts by git blob SHA (a blob never changes) and
 * the owner of every card as last resolved. Missing or unreadable, it is rebuilt from scratch; deleting it loses
 * nothing.
 */
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const INDEX_SCHEMA_VERSION = 1;

/** One card as the last scan resolved it. */
export interface OwnerRow {
  cardId: string;
  type: string;
  parent: string | null;
  status: string;
  /** `main`, `feature:<branch>` or `worktree:<path>`. */
  owner: string;
  /** The repository path of the copy shown. */
  path: string;
}

export interface CardIndex {
  /** The texts of these blobs: from the index, and from `load` for any it doesn't have yet (then kept). */
  blobs: (
    shas: readonly string[],
    load: (missing: string[]) => Promise<Map<string, string>>,
  ) => Promise<Map<string, string>>;
  setOwners: (rows: readonly OwnerRow[]) => void;
  owners: () => OwnerRow[];
  close: () => void;
}

export const indexFile = (commonDir: string) => join(commonDir, "featra", "index.sqlite");

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS blobs (sha TEXT PRIMARY KEY, text TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS owners (
    card_id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    parent TEXT,
    status TEXT NOT NULL,
    owner TEXT NOT NULL,
    path TEXT NOT NULL
  );
`;

/** A file that opened but isn't a usable index: it failed its check or is from another schema version. */
class Unusable extends Error {}

/** SQLITE_CORRUPT and SQLITE_NOTADB, as primary result codes. */
const BROKEN = new Set([11, 26]);

/**
 * Whether the file is broken, so rebuilding it loses nothing. Anything else, a lock another program holds above all
 * (SQLITE_BUSY, SQLITE_LOCKED), is passed on: deleting a locked file would lose that program's writes.
 */
const broken = (err: unknown): boolean =>
  err instanceof Unusable ||
  (err instanceof Error && "errcode" in err && typeof err.errcode === "number" && BROKEN.has(err.errcode & 0xff));

function open(file: string, log: (message: string) => void): DatabaseSync {
  const db = new DatabaseSync(file, { timeout: 2000 });
  try {
    // Before the first write, so a new index makes no rollback journal (BUG-56).
    setJournal(db, log);
    const check = db.prepare("PRAGMA quick_check").get();
    if (check?.quick_check !== "ok") throw new Unusable("The index failed its check.");
    db.exec(SCHEMA);
    const row = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get();
    if (!row) db.prepare("INSERT INTO meta (key, value) VALUES ('schema', ?)").run(String(INDEX_SCHEMA_VERSION));
    else if (row.value !== String(INDEX_SCHEMA_VERSION)) throw new Unusable("The index is from another version.");
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

/**
 * Write-ahead logging (BUG-46): a write appends to a log that stays, so a reader holding the file never holds it up and
 * no journal file is made and deleted per write, which a virus scanner on Windows held for up to 2 s while the server,
 * its event loop blocked, answered nothing. NORMAL skips the sync per write: it may lose the last writes on power loss;
 * the index is rebuilt from files. A file system without shared memory (a network share, \\wsl.localhost) refuses
 * the log, answering with the mode it keeps: the index then uses a rollback journal, synced per write.
 *
 * A new file starts in rollback-journal mode, and switching it to the log is itself a write: it goes through an
 * in-memory journal first, so making a new index writes no journal file a virus scanner could hold (BUG-56).
 */
function setJournal(db: DatabaseSync, log: (message: string) => void) {
  const isNew = Number(db.prepare("PRAGMA page_count").get()?.page_count) === 0;
  if (isNew) db.prepare("PRAGMA journal_mode = MEMORY").get();
  if (db.prepare("PRAGMA journal_mode = WAL").get()?.journal_mode === "wal") {
    db.exec("PRAGMA synchronous = NORMAL");
    return;
  }
  const mode = db.prepare("PRAGMA journal_mode = DELETE").get()?.journal_mode;
  log(`The index can't use write-ahead logging on this file system; it uses ${String(mode)}.`);
}

/** Owner rows as one string, in card order, so the same rows in another order compare equal. */
const ownersKey = (rows: readonly OwnerRow[]): string =>
  JSON.stringify(
    rows
      .map((r) => [r.cardId, r.type, r.parent, r.status, r.owner, r.path])
      .toSorted(([a], [b]) => (a === b ? 0 : (a ?? "") < (b ?? "") ? -1 : 1)),
  );

/**
 * Opens the index, rebuilding it when it is corrupt or from another schema version. A file another program holds
 * locked fails the open, deleting nothing; the next scan opens it again.
 */
export function openCardIndex(file: string, log: (message: string) => void = () => {}): CardIndex {
  mkdirSync(dirname(file), { recursive: true });
  let db: DatabaseSync;
  try {
    db = open(file, log);
  } catch (err) {
    if (!broken(err)) throw err;
    // The logs go first: a log left beside a new main file would be replayed into it.
    for (const f of [`${file}-wal`, `${file}-shm`, `${file}-journal`, file]) rmSync(f, { force: true });
    db = open(file, log);
  }
  const getBlob = db.prepare("SELECT text FROM blobs WHERE sha = ?");
  const putBlob = db.prepare("INSERT OR REPLACE INTO blobs (sha, text) VALUES (?, ?)");
  const putOwner = db.prepare(
    "INSERT INTO owners (card_id, type, parent, status, owner, path) VALUES (?, ?, ?, ?, ?, ?)",
  );

  const owners = (): OwnerRow[] =>
    db
      .prepare("SELECT card_id, type, parent, status, owner, path FROM owners ORDER BY card_id")
      .all()
      .map((r) => ({
        cardId: String(r.card_id),
        type: String(r.type),
        parent: typeof r.parent === "string" ? r.parent : null,
        status: String(r.status),
        owner: String(r.owner),
        path: String(r.path),
      }));
  /** Changes when another connection commits to the file; this connection's own commits leave it as it was. */
  const version = () => Number(db.prepare("PRAGMA data_version").get()?.data_version);
  /** The owners as this connection last read or wrote them, and the file's version then. */
  let known = { key: ownersKey(owners()), version: version() };
  /** The owners the file holds, as `ownersKey` says them: read again once another connection has written. */
  const held = () => {
    const now = version();
    if (now !== known.version) known = { key: ownersKey(owners()), version: now };
    return known.key;
  };

  const inTransaction = (work: () => void) => {
    db.exec("BEGIN");
    try {
      work();
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  return {
    async blobs(shas, load) {
      const texts = new Map<string, string>();
      const missing: string[] = [];
      for (const sha of new Set(shas)) {
        const row = getBlob.get(sha);
        if (typeof row?.text === "string") texts.set(sha, row.text);
        else missing.push(sha);
      }
      if (!missing.length) return texts;
      const loaded = await load(missing);
      inTransaction(() => {
        for (const [sha, text] of loaded) putBlob.run(sha, text);
      });
      for (const [sha, text] of loaded) texts.set(sha, text);
      return texts;
    },
    setOwners(rows) {
      // A scan that resolved the same owners as the file holds writes nothing (BUG-46).
      const next = ownersKey(rows);
      if (next === held()) return;
      let at = 0;
      inTransaction(() => {
        db.exec("DELETE FROM owners");
        for (const r of rows) putOwner.run(r.cardId, r.type, r.parent, r.status, r.owner, r.path);
        at = version(); // read while this write holds the file, so no other commit falls between
      });
      known = { key: next, version: at };
    },
    owners,
    close: () => db.close(),
  };
}
