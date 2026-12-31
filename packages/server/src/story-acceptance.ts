/**
 * What the user does to a story waiting in Acceptance (STORY-23): Accept, and Send back, which also works on a story
 * waiting in review for its design review (STORY-73). Both are the user's own
 * action, with no confirmation, so they work from any client, and both write the card's owner copy in the card lane.
 * Accept records Accepted and moves the story to Done when its evidence allows. Send back puts the reason in the
 * story's session as a message first and only then writes the history, the stage and the optional criterion, as for a
 * draft (send-then-record.ts). A bug takes Accept too (STORY-98). Accept first writes the knowledge changes its hand-in
 * left waiting that the user's review keeps (knowledge-accept.ts), so a change that no longer fits leaves it unaccepted.
 * A bug whose feature's branch no checkout has is accepted by one commit on that branch, with its knowledge; so is a
 * story merged on GitHub before the user accepted it (BUG-135), whose Verified is for what was merged and stands. A bug's
 * Verified is for its own commit (STORY-100, ADR 0068): knowledge its Accept commits withdraws it, as a story's. A merged
 * story whose folder is still there is accepted by one such commit too, and then in that folder (BUG-136, kept-folder.ts).
 */
import {
  acceptanceRefusal,
  acceptedWithKnowledge,
  acceptsOnBranch,
  sendBackRefusal,
  ACCEPT_MESSAGES,
  SEND_BACK_MAX,
  sendBackMessage,
  sentBackStory,
  settleDone,
  toIso,
  verifiedBehind,
  type Card,
  type ProjectConfig,
} from "@featra/work-format";
import { ApiError, havingDone } from "./api-error.ts";
import { ownedIn, writeAtomic } from "./card-actions.ts";
import { createCardMark } from "./card-mark.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { keptAfterMerge, writeKept } from "./kept-folder.ts";
import { createKnowledgeAccept, type KnowledgeAcceptDeps } from "./knowledge-accept.ts";
import { sendThenRecord, type SendBackResult } from "./send-then-record.ts";
import type { Scan } from "./work-scan.ts";

type Found = NonNullable<ReturnType<typeof ownedIn>>;

export interface StoryAcceptanceDeps extends Pick<KnowledgeAcceptDeps, "newId" | "gitCommand" | "gitRun"> {
  scan: (dir: string) => Promise<Scan | null>;
  /** The scan an action decides on, which throws why the project can't be read (BUG-115); `scan` by default. */
  read?: (dir: string) => Promise<Scan | null>;
  now: () => Date;
  /** The lane every card write goes through; the server shares one. */
  lane?: CardLane;
  chats: Pick<ChatManager, "storySession" | "open" | "send">;
  /** How a card reaches disk. Default: atomically. */
  write?: (file: string, text: string) => Promise<void>;
  /** Why the story takes no Send back now (STORY-12, STORY-58): it is merging or being abandoned, so its session is about to end. Null when it does. */
  busy?: (dir: string, id: string) => string | null;
  /** A story's branch took the accepted knowledge's commit: pushed to its PR, when it has one (STORY-98). */
  pushAgain?: (dir: string, id: string) => Promise<void>;
  /** The head commit a story's PR had when last read, null when unknown: what its CI verdict is for. */
  prHead?: (dir: string, id: string, url: string) => string | null;
}

export function createStoryAcceptance({
  scan: scanDir,
  read = scanDir,
  now,
  lane = createCardLane(),
  chats,
  write = writeAtomic,
  busy = () => null,
  pushAgain = async () => undefined,
  prHead = () => null,
  ...gitDeps
}: StoryAcceptanceDeps) {
  const marks = createCardMark({ scan: scanDir, read, write });
  const knowledge = createKnowledgeAccept({ now, ...gitDeps });
  const MESSAGES = { gone: ACCEPT_MESSAGES.gone, readOnly: ACCEPT_MESSAGES.readOnly };

  /** The story as its owner has it now, where to write it, and why Accept and Send back can't be used on it. */
  const fresh = (dir: string, id: string, refusalOf = acceptanceRefusal) =>
    marks.fresh(dir, id, (card, config) => refusalOf(card, id, config), MESSAGES);

  /** Writes `change` of the story, read fresh, to its owner copy. The scan after pushes the new rows to the watchers. */
  const mark = (
    dir: string,
    id: string,
    change: (card: Card, config: ProjectConfig) => Card,
    refusalOf = acceptanceRefusal,
  ) => marks.mark(dir, id, (card, config) => refusalOf(card, id, config), MESSAGES, change);

  /**
   * Accepts a bug or merged story whose feature's branch no checkout has (STORY-98, BUG-135): the Accept and the knowledge kept are one commit on
   * the branch, made from its card there, which the same refusals as any Accept are checked on. One whose folder outlived
   * the merge is accepted there as that folder has it, which then gets the same card (BUG-136).
   */
  async function acceptOnBranch(dir: string, scan: Scan, found: Found, review: unknown) {
    const { id } = found.owned.card;
    const kept = keptAfterMerge(found);
    const { config } = scan.collected;
    const at = toIso(now());
    // A bug's Verified for a commit before its own is already behind; knowledge written with the Accept moves its own
    // commit. A merged story's is for what was merged.
    const bug = found.owned.card.type === "bug";
    const tip = bug ? await knowledge.ownCommit(scan, found.owned) : null;
    const text = await knowledge.acceptOnBranch(
      scan,
      kept?.landed ?? found.owned,
      review,
      (card) => acceptanceRefusal(card, id, config),
      (card, stored, writes) => {
        const behind = verifiedBehind(card, { tip, pushed: null }) ? "already" : bug && writes ? "moved" : "no";
        return acceptedWithKnowledge(card, config, stored, behind, at);
      },
      kept
        ? {
            card: found.owned.card,
            file: kept.file,
            write,
            settled: (card) => settleDone(card, config, "user", at),
          }
        : undefined,
    );
    if (kept) await writeKept(kept.file, text, ACCEPT_MESSAGES.savedInFeature(id), write);
    await scanDir(dir);
  }

  return {
    /**
     * Records the user's Accept on story or bug `id`, and moves it to Done when it is also Verified (or needs Accept
     * only). The knowledge changes waiting on it are written first, as `review` keeps them; one is needed while any wait.
     */
    async accept(dir: string, id: string, review?: unknown): Promise<null> {
      const unpushed = await lane.exclusive(async () => {
        const first = await read(dir);
        const onBranch = ownedIn(first, id);
        if (first && onBranch && !onBranch.root && acceptsOnBranch(onBranch.owned)) {
          await acceptOnBranch(dir, first, onBranch, review);
          return false;
        }
        await fresh(dir, id);
        const scan = await read(dir);
        const found = ownedIn(scan, id);
        if (!scan || !found) throw new ApiError(ACCEPT_MESSAGES.gone);
        if (keptAfterMerge(found)) {
          await acceptOnBranch(dir, scan, found, review);
          return false;
        }
        // A story's own branch is verified at its tip; a bug at its own commit on its branch (ADR 0068), which its
        // knowledge commit moves. What is decided from the branch as it is, so a retry after a failed card write still
        // sees the commit.
        const own = found.owned.owner.kind === "worktree";
        const bug = found.owned.card.type === "bug";
        const branchNow = async () => {
          if (bug) return { tip: await knowledge.ownCommit(scan, found.owned), pushed: null };
          if (!own) return { tip: null, pushed: null };
          // What CI verified is the PR's head. The branch's upstream isn't asked: it may be the feature's branch (BUG-121).
          const { pr } = found.owned.card;
          return { tip: await knowledge.tip(scan, found.owned), pushed: pr === null ? null : prHead(dir, id, pr) };
        };
        // Behind before this Accept: accepted while its checks re-run, not Verified lost by accepting (ADR 0067).
        const already = verifiedBehind(found.owned.card, await branchNow());
        const landed = await knowledge.land(scan, found.owned, review);
        const branch = await branchNow();
        const moved = (own && landed?.moved === true) || verifiedBehind(found.owned.card, branch);
        const behind = already ? "already" : moved ? "moved" : "no";
        const at = toIso(now());
        await havingDone(landed?.moved ? ACCEPT_MESSAGES.knowledgeSaved(id) : null, () =>
          mark(dir, id, (card, config) => acceptedWithKnowledge(card, config, landed?.stored ?? null, behind, at)),
        );
        return found.owned.card.pr !== null && branch.tip !== null && branch.tip !== branch.pushed;
      });
      // In the background, outside the lane: pushing reads the PR and may write the card's evidence through the lane,
      // and the Accept is done whatever the network does. A push that fails is tried again by the PR poller.
      if (unpushed) void pushAgain(dir, id).catch(() => undefined);
      return null;
    },

    /** Sends `reason` to the session of story `id`, then records the send-back: In Progress, history, the criterion. */
    async sendBack(dir: string, id: string, reason: string, addCriterion: boolean): Promise<SendBackResult> {
      const length = reason.trim().length;
      if (!length) throw new ApiError(ACCEPT_MESSAGES.noReason);
      if (length > SEND_BACK_MAX) throw new ApiError(ACCEPT_MESSAGES.tooLong);
      await fresh(dir, id, sendBackRefusal);
      const session = () => {
        const chat = chats.storySession(dir, id);
        if (chat === null) throw new ApiError(ACCEPT_MESSAGES.noSession(id));
        return chat;
      };
      return sendThenRecord({
        lane,
        open: async () => chats.open(session()),
        send: async () => {
          await fresh(dir, id, sendBackRefusal);
          const ending = busy(dir, id);
          if (ending !== null) throw new ApiError(ending);
          chats.send(session(), sendBackMessage(id, reason));
        },
        record: async () => {
          await mark(
            dir,
            id,
            (card, config) => sentBackStory(card, config, reason, addCriterion, "user", toIso(now())),
            sendBackRefusal,
          );
          return true;
        },
      });
    },
  };
}

export type StoryAcceptance = ReturnType<typeof createStoryAcceptance>;
