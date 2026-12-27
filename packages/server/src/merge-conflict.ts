/**
 * What a merge that conflicted leaves (STORY-12): the story goes back to its first active stage and its session gets the
 * files, sent before the card records it (send-then-record.ts). When the session can't be told, or the card can't be
 * written, the refusal says so (BUG-103).
 */
import { conflictedStory, conflictMessage, MERGE_MESSAGES, serializeCard, toIso } from "@featra/work-format";
import { fileIn, ownedIn } from "./card-actions.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { plainError } from "./plain-error.ts";
import { sendThenRecord } from "./send-then-record.ts";
import type { Scan } from "./work-scan.ts";

export interface MergeConflictDeps {
  scan: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  lane: CardLane;
  log: (message: string) => void;
  chats: Pick<ChatManager, "storySession" | "open" | "send">;
  write: (file: string, text: string) => Promise<void>;
}

/** What the user is told of a conflict, and what of it a card's history gets: never why, which can name a path. */
export interface ConflictWords {
  message: string;
  reason: string;
}

export function createMergeConflict({ scan: scanDir, now, lane, log, chats, write }: MergeConflictDeps) {
  /** Story `id` told that its merge into `into` conflicts in `files`, and put back in its first active stage by system. */
  return async function conflicted(dir: string, id: string, into: string, files: string[]): Promise<ConflictWords> {
    let stage = "";
    let unwritten: unknown = new Error(MERGE_MESSAGES.cardGone);
    const move = async () => {
      const scan = await scanDir(dir);
      const found = ownedIn(scan, id);
      const config = scan?.collected.config;
      if (!found?.root || !config) return false;
      const next = conflictedStory(found.owned.card, config, "system", toIso(now()));
      stage = next.status;
      await write(fileIn(found.root, found.owned.path), serializeCard(next));
      await scanDir(dir);
      return true;
    };
    const record = () =>
      move().catch((err: unknown) => {
        unwritten = err;
        throw err;
      });
    const session = chats.storySession(dir, id);
    let told = true;
    let moved: boolean;
    try {
      if (session === null) throw new Error("The story has no session.");
      const open = () => chats.open(session);
      const send = () => chats.send(session, conflictMessage(id, into, files));
      moved = (await sendThenRecord({ lane, open, send, record })).recorded;
    } catch (err) {
      told = false;
      log(`${id}'s session couldn't be told its merge conflicted: ${err instanceof Error ? err.message : String(err)}`);
      moved = await lane.exclusive(record).catch(() => false);
    }
    if (moved) {
      const message = MERGE_MESSAGES.conflict(id, files, stage, told);
      return { message, reason: message };
    }
    const why = plainError(unwritten);
    log(`${id}'s card couldn't be moved back after its merge conflicted: ${why.detail ?? why.message}`);
    const reason = MERGE_MESSAGES.conflictNotMoved(id, files, told);
    return { message: `${reason} ${why.message}`, reason };
  };
}
