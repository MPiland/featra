/**
 * Stopping and resuming a story's agent (STORY-53, ADR 0026). Stop marks the story's card Stopped with a history
 * event and then interrupts the session's running turn (or drops a turn that waits for a slot); a story still queued,
 * never started, just leaves the queue. Resume checks everything first, clears the mark, then sends the session's next
 * turn in the same provider session; it also goes on in an In Progress session whose last turn did not finish. The card
 * is written first and the lane is not held across the interrupt, so a failure never leaves a running agent with no
 * Resume. But the user doesn't wait for a slow card: when it isn't marked within a second, or the project can't be read,
 * Stop ends the turn first, and says so when the card then can't be marked (BUG-115). Without the mark there is no
 * Resume, so such a session goes on with a message. The user's own action, with no confirmation, so it works from any
 * client.
 */
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  cardSessionEnded,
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
import { ApiError, ProjectUnread } from "./api-error.ts";
import { writeAtomic } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { plainError } from "./plain-error.ts";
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
  /** How long Stop waits for the card to be marked before it ends the turn without the mark (BUG-115, ADR 0026). */
  markMs?: number;
  /** Refuses the story's merge, messages and Resume until the function it returns is called (story-ending.ts). */
  stopping?: (dir: string, id: string) => () => void;
  /** Why the story takes no Resume now (STORY-12, STORY-58): it is merging or being abandoned, so its session is about to end. Null when it does. */
  busy?: (dir: string, id: string) => string | null;
}

/**
 * Why a story's session takes no message any more, by the story's card (STORY-101); null when it does. Cards that
 * can't be read refuse nothing: the user can still tell the agent, which may be what broke them.
 */
export const storyEndedIn =
  (scan: StoryStopDeps["scan"]) =>
  async (dir: string, id: string): Promise<string | null> => {
    const { card } = storyCardIn(await scan(dir).catch(() => null), id);
    return card ? cardSessionEnded(card) : null;
  };

/** What a card's write tells the Stop that asked for it. */
interface Marking {
  /** Throws once the Stop has given up: it was answered, so nothing it began may touch the story any more. */
  stillAsked: () => void;
  writing: () => void;
  written: () => void;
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
  markMs = 1000,
  busy = () => null,
  stopping = () => () => {},
}: StoryStopDeps) {
  const cardOf = async (dir: string, id: string) => storyCardIn(await read(dir), id);

  /** What the session's row says of its turn. */
  function turnOf(dir: string, chat: string | null): StoryTurn {
    const row = chat === null ? undefined : chats.list(dir).find((c) => c.id === chat);
    return { running: row?.running === true, queued: row?.queued === true, stalled: row?.stalled === true };
  }

  /**
   * Writes `change` of the card, read fresh, to its owner copy, in the lane. `writing` hears it just before, and may
   * refuse; `written` just after.
   */
  const mark = (dir: string, id: string, change: (card: Card) => Card, { writing, written }: Partial<Marking> = {}) =>
    lane.exclusive(async () => {
      const { card, file } = await cardOf(dir, id);
      if (!card || !file) throw new ApiError(STOP_MESSAGES.gone);
      await mkdir(dirname(file), { recursive: true });
      writing?.();
      await writeAtomic(file, serializeCard(change(card)));
      written?.();
      // The scan after the write pushes the new row to every watcher.
      await scanDir(dir);
    });

  /** The end of the turn of one Stop, made at most once. */
  function turnEnd(dir: string, id: string) {
    let ended: { left: boolean; done: Promise<void> } | null = null;
    let asked = false;
    /** Drops the turn of a story that waits for its first slot. False when it doesn't wait there. */
    function leave(chat: string): boolean {
      if (!chats.dropQueued(chat)) return false;
      ended = { left: true, done: Promise.resolve() };
      return true;
    }
    return {
      now: () => ended,
      leave,
      /** Ends the turn that runs or waits, if there is one. Only the first call does: a later turn is the user's next. */
      end() {
        if (asked) return;
        asked = true;
        const chat = chats.storySession(dir, id);
        const turn = turnOf(dir, chat);
        if (ended || chat === null || !(turn.running || turn.queued) || leave(chat)) return;
        const done = within(chats.stop(chat), interruptMs);
        // A failure is thrown once the card is dealt with.
        done.catch(() => {});
        ended = { left: false, done };
      },
    };
  }

  /** Marks the card for this Stop, on what the card says now: Stopped, or that the story left the queue. */
  async function markStopped(dir: string, id: string, turn: ReturnType<typeof turnEnd>, marking: Marking) {
    const { card, file, tone } = await cardOf(dir, id);
    const chat = chats.storySession(dir, id);
    const at = turnOf(dir, chat);
    // A story still waiting for a slot has no agent: it leaves the queue, and its card keeps its stage, unmarked.
    const waits = chat !== null && card?.type === "story" && card.agent === null && at.queued;
    if (waits) marking.stillAsked();
    if (waits && !turn.leave(chat)) throw new ApiError(STOP_MESSAGES.idle(id));
    const ended = turn.now();
    if (ended?.left) {
      // The card only gets its event where its owner copy is writable: a story queued under a started feature has its
      // card on the feature branch, which nobody has checked out, and nothing about the story changed.
      if (file) await mark(dir, id, (c) => leftQueue(c, "user", toIso(now())), marking);
      return;
    }
    // A stop asked again while the turn still runs only interrupts again.
    const again = card !== undefined && stoppedIn(card, tone) && (at.running || ended !== null);
    const refusal = again ? null : stopRefusal(card, tone);
    if (refusal !== null) throw new ApiError(refusal);
    if (ended === null && chat === null) throw new ApiError(CHAT_MESSAGES.noSession);
    if (ended === null && !at.running && !at.queued) throw new ApiError(STOP_MESSAGES.idle(id));
    if (!again) await mark(dir, id, (c) => stoppedStory(c, "user", toIso(now())), marking);
  }

  /**
   * The mark first, then the end of the turn: whatever fails after the mark leaves the story Stopped, with Resume to go
   * on from. A card not marked within `markMs` doesn't hold up the end of the turn any longer, and is marked after it.
   * From then on the mark has `interruptMs` to be made: a read that never returns must not keep the story from its user.
   * With no turn left to end by the limit there is nothing to mark either, so a card not read yet is given up at once.
   */
  async function stop(dir: string, id: string): Promise<null> {
    const turn = turnEnd(dir, id);
    let step: "reading" | "writing" | "written" | "given up" = "reading";
    let release: (() => void) | undefined;
    let giveUp: (() => void) | undefined;
    const tooLong = new Promise<void>((resolve, reject) => {
      giveUp = () => {
        if (step === "written") resolve();
        if (step !== "reading") return;
        step = "given up";
        release?.();
        reject(new ApiError(STOP_MESSAGES.noAnswer));
      };
    });
    /** Ends the turn before the mark: until the story has it, nothing may take the turn for a finished one. */
    const endUnmarked = () => {
      if (step !== "written") release ??= stopping(dir, id);
      turn.end();
    };
    const timers: NodeJS.Timeout[] = [];
    timers.push(
      setTimeout(() => {
        endUnmarked();
        if (turn.now()) timers.push(setTimeout(() => giveUp?.(), interruptMs));
        else giveUp?.();
      }, markMs),
    );
    const stillAsked = () => {
      if (step === "given up") throw new ApiError(STOP_MESSAGES.noAnswer);
    };
    const marking: Marking = {
      stillAsked,
      writing() {
        stillAsked();
        step = "writing";
      },
      written() {
        step = "written";
        release?.();
      },
    };
    try {
      await Promise.race([markStopped(dir, id, turn, marking), tooLong]);
      turn.end();
      await turn.now()?.done;
      return null;
    } catch (err) {
      // The project can't be read, so there is no card to mark: the turn is ended all the same.
      if (err instanceof ProjectUnread) endUnmarked();
      const ended = turn.now();
      if (ended === null) throw err;
      await ended.done;
      const { message, detail } = plainError(err);
      // Discarded meanwhile: there is no card to mark, and no session to go on in.
      if (message === STOP_MESSAGES.gone) throw err;
      const unmarked = ended.left ? STOP_MESSAGES.leftUnmarked(id) : STOP_MESSAGES.unmarked(id);
      throw new ApiError(`${unmarked} ${message}`, detail);
    } finally {
      for (const timer of timers) clearTimeout(timer);
      release?.();
    }
  }

  return {
    stop,
    async resume(dir: string, id: string): Promise<null> {
      const refuseBusy = () => {
        const ending = busy(dir, id);
        if (ending !== null) throw new ApiError(ending);
      };
      // Before the card too, which may not be marked yet while the story is being stopped.
      refuseBusy();
      const { card, tone } = await cardOf(dir, id);
      const chat = chats.storySession(dir, id);
      const refusal = resumeRefusal(card, tone, turnOf(dir, chat));
      if (refusal !== null) throw new ApiError(refusal);
      refuseBusy();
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
