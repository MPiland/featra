/**
 * Stopping and resuming a story's agent (STORY-53, ADR 0026). Stop marks the story's card Stopped with a history
 * event and then interrupts the session's running turn (or drops a turn that waits for a slot); a story still queued,
 * never started, just leaves the queue. Resume checks everything first, clears the mark, then sends the session's next
 * turn in the same provider session; it also goes on in an In Progress session whose last turn did not finish. The card
 * is written first and the lane is not held across the interrupt, so a failure never leaves a running agent with no
 * Resume. When the project can't be read, so there is no card to mark, Stop still ends the turn and says both (BUG-115):
 * without the mark there is no Resume, so such a session goes on with a message. The user's own action, with no
 * confirmation, so it works from any client.
 */
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  CHAT_MESSAGES,
  leftQueue,
  resumedStory,
  resumeRefusal,
  serializeCard,
  STOP_MESSAGES,
  stopRefusal,
  stoppedIn,
  stoppedStory,
  toIso,
  type Card,
  type StoryTurn,
} from "@featra/work-format";
import { ApiError, havingDone, ProjectUnread } from "./api-error.ts";
import { writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { storyCardIn } from "./story-card.ts";
import type { Scan } from "./work-scan.ts";

export interface StoryStopDeps {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  lane?: CardLane;
  chats: Pick<ChatManager, "storySession" | "list" | "stop" | "resume" | "dropQueued">;
  /** How long Stop waits for the provider to end the turn before it answers; the turn ends on its own after that. */
  interruptMs?: number;
  /** Why the story takes no Resume now (STORY-12, STORY-58): it is merging or being abandoned, so its session is about to end. Null when it does. */
  busy?: (dir: string, id: string) => string | null;
}

/** `work` settled, or `ms` passed. A failure of `work` before then is thrown; one after is left unheard. */
async function within(work: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  work.catch(() => {});
  try {
    await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function createStoryStop({
  scan: scanDir,
  read = scanDir,
  now,
  lane = createCardLane(),
  chats,
  interruptMs = 10_000,
  busy = () => null,
}: StoryStopDeps) {
  const cardOf = async (dir: string, id: string) => storyCardIn(await read(dir), id);

  /** What the session's row says of its turn. */
  function turnOf(dir: string, chat: string | null): StoryTurn {
    const row = chat === null ? undefined : chats.list(dir).find((c) => c.id === chat);
    return { running: row?.running === true, queued: row?.queued === true, stalled: row?.stalled === true };
  }

  /** Writes `change` of the card, read fresh, to its owner copy, in the lane. */
  const mark = (dir: string, id: string, change: (card: Card) => Card) =>
    lane.exclusive(async () => {
      const { card, file } = await cardOf(dir, id);
      if (!card || !file) throw new ApiError(STOP_MESSAGES.gone);
      await mkdir(dirname(file), { recursive: true });
      await writeAtomic(file, serializeCard(change(card)));
      // The scan after the write pushes the new row to every watcher.
      await scanDir(dir);
    });

  /** Stop when `err` says the project can't be read: the turn that runs or waits is ended all the same, then `err`. */
  async function stopUnmarked(dir: string, id: string, err: unknown): Promise<never> {
    const chat = chats.storySession(dir, id);
    const turn = turnOf(dir, chat);
    if (!(err instanceof ProjectUnread) || chat === null || !(turn.running || turn.queued)) throw err;
    if (!chats.dropQueued(chat)) await within(chats.stop(chat), interruptMs);
    throw err.after(STOP_MESSAGES.unmarked(id));
  }

  /** Marks the story Stopped, then ends its turn. */
  async function stopMarked(dir: string, id: string): Promise<null> {
    const { card, file, tone } = await cardOf(dir, id);
    const chat = chats.storySession(dir, id);
    const turn = turnOf(dir, chat);
    // A story still waiting for a slot has no agent: it leaves the queue, and its card keeps its stage, unmarked.
    if (chat !== null && card?.type === "story" && card.agent === null && turn.queued) {
      if (!chats.dropQueued(chat)) throw new ApiError(STOP_MESSAGES.idle(id));
      // The card only gets its event where its owner copy is writable: a story queued under a started feature has its
      // card on the feature branch, which nobody has checked out, and nothing about the story changed.
      const left = () => mark(dir, id, (c) => leftQueue(c, "user", toIso(now())));
      if (file) await havingDone(STOP_MESSAGES.unmarked(id), left);
      return null;
    }
    // A stop asked again while the turn still runs only interrupts again.
    const again = card !== undefined && stoppedIn(card, tone) && turn.running;
    const refusal = again ? null : stopRefusal(card, tone);
    if (refusal !== null) throw new ApiError(refusal);
    if (chat === null) throw new ApiError(CHAT_MESSAGES.noSession);
    if (!turn.running && !turn.queued) throw new ApiError(STOP_MESSAGES.idle(id));
    // The mark first: whatever fails after it leaves the story Stopped, with Resume to go on from.
    if (!again) await mark(dir, id, (c) => stoppedStory(c, "user", toIso(now())));
    await within(chats.stop(chat), interruptMs);
    return null;
  }

  return {
    stop: (dir: string, id: string): Promise<null> =>
      stopMarked(dir, id).catch((err: unknown) => stopUnmarked(dir, id, err)),
    async resume(dir: string, id: string): Promise<null> {
      const { card, tone } = await cardOf(dir, id);
      const chat = chats.storySession(dir, id);
      const refusal = resumeRefusal(card, tone, turnOf(dir, chat));
      if (refusal !== null) throw new ApiError(refusal);
      const ending = busy(dir, id);
      if (ending !== null) throw new ApiError(ending);
      if (chat === null) throw new ApiError(CHAT_MESSAGES.noSession);
      const stopped = card !== undefined && stoppedIn(card, tone);
      // The session's own checks come first; then the mark is cleared; then the turn is sent.
      await chats.resume(chat, async () => {
        if (stopped) await mark(dir, id, (c) => resumedStory(c, "user", toIso(now())));
      });
      return null;
    },
  };
}

export type StoryStop = ReturnType<typeof createStoryStop>;
