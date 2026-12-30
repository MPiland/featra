/**
 * What the base branch reverted of each feature that isn't Done (BUG-124, ADR 0037): the merge, and the feature's last
 * commit in it. The revert can get into the feature's own branch, which takes its card back too, so nothing on the
 * branch may be asked for it. Kept beside the card index, in the repository's git directory (`featra/reverted.json`),
 * so every checkout of the project shares it and nothing is committed. Dropped once the feature is Done or Cancelled.
 */
import { join } from "node:path";
import { errorMessage, isRecord } from "@featra/work-format";
import { createJsonStore, type JsonStore } from "./json-store.ts";
import type { Reverted } from "./revert-judge.ts";

export interface RevertRecord extends Reverted {
  /** The feature's branch then: another branch of the same feature starts anew. */
  branch: string;
  /** Its Dev Lead was told. */
  told?: true;
  /** The commit that brought the work back on the branch, once the PR with it opened: from there, it waits no more. */
  back?: string;
}

type Records = Record<string, RevertRecord>;

function recordOf(raw: unknown): RevertRecord | null {
  if (!isRecord(raw)) return null;
  const { branch, merge, head, seems, told, back } = raw;
  if (typeof branch !== "string" || typeof merge !== "string" || typeof head !== "string") return null;
  const kept: RevertRecord = { branch, merge, head, seems: seems === true };
  if (told === true) kept.told = true;
  if (typeof back === "string") kept.back = back;
  return kept;
}

const normalize = (raw: unknown): Records =>
  Object.fromEntries(
    Object.entries(isRecord(raw) ? raw : {}).flatMap(([id, value]) => {
      const record = recordOf(value);
      return record ? [[id, record]] : [];
    }),
  );

export function createRevertRecords(log: (message: string) => void) {
  /** Each repository's records, by its git directory, as last read or written. */
  const known = new Map<string, Promise<{ store: JsonStore<Records>; records: Records }>>();

  const bad = (kept: string) => log(`What was reverted couldn't be read. The file is kept as ${kept}.`);

  async function open(common: string) {
    const store = createJsonStore(join(common, "featra"), "reverted.json", normalize, { bad });
    return { store, records: await store.read() };
  }
  /** The records of the repository at `common`, read once; read again after a read that failed, which rejects. */
  function of(common: string) {
    const opened = known.get(common) ?? open(common);
    known.set(common, opened);
    opened.catch(() => known.delete(common));
    return opened;
  }

  return {
    /** What was reverted of feature `id` with its work on `branch`; null when nothing is known to be. */
    async get(common: string, id: string, branch: string): Promise<RevertRecord | null> {
      const record = (await of(common)).records[id];
      return record?.branch === branch ? record : null;
    },

    /**
     * Keeps what `to` makes of what was reverted of feature `id`, null for nothing; a failed write is logged. Whether
     * nothing of it waits any more: it was dropped, or brought back.
     */
    async change(common: string, id: string, to: (was: RevertRecord | null) => RevertRecord | null): Promise<boolean> {
      const { store, records } = await of(common);
      const was = records[id] ?? null;
      const next = to(was);
      if (JSON.stringify(was) === JSON.stringify(next)) return false;
      if (next) records[id] = next;
      else delete records[id];
      await store
        .save(records)
        .catch((err: unknown) => log(`What was reverted couldn't be saved: ${errorMessage(err)}`));
      return next === null || next.back !== undefined;
    },
  };
}
