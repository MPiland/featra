/**
 * The Dev Lead's `request_merge` (STORY-12, ADR 0034): it asks, the user decides. Only the chat that started the story
 * may ask, and only for a story that could merge now. The ask is an approval card in the Dev Lead's chat and the
 * Inbox; the call answers at once, and how it ends (declined, merged, or not merged and why) reaches the Dev Lead as a
 * notice, so it never waits on the user.
 */
import {
  MERGE_MESSAGES,
  REQUEST_MERGE_MESSAGES,
  REQUEST_MERGE_TOOL,
  type Notice,
  type RequestMergeInput,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { ownedIn } from "./card-actions.ts";
import type { ChatManager } from "./chat-manager.ts";
import { agentWords, forAgent, inAgentWords } from "./folder-missing.ts";
import { featureBranchOf, toldAgent } from "./merge-settle.ts";
import { plainError } from "./plain-error.ts";
import { keyOf } from "./story-prs-seen.ts";
import type { StoryMerge } from "./story-merge.ts";
import { storyMergeRefusal, unfinishedRefusal } from "./story-unfinished.ts";
import type { Scan } from "./work-scan.ts";

export interface MergeRequestDeps {
  scan: (dir: string) => Promise<Scan | null>;
  chats: Pick<ChatManager, "storySession" | "list" | "askApproval" | "notify">;
  merge: StoryMerge["merge"];
  log: (message: string) => void;
}

/** Tells the Dev Lead's chat `lead` how a story's merge went; one that can't be told is logged (STORY-12, STORY-59). */
export function tellLead(
  chats: Pick<ChatManager, "notify">,
  log: (message: string) => void,
  lead: string,
  notice: Notice,
): void {
  try {
    chats.notify(lead, { ...notice, summary: forAgent(notice.summary) });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    log(`The Dev Lead couldn't be told how ${notice.story}'s merge went: ${why}`);
  }
}

export function createMergeRequest({ scan: scanDir, chats, merge, log }: MergeRequestDeps) {
  const waiting = new Set<string>();
  let asks = 0;

  /** The user's answer, then the merge it allows, told to the Dev Lead as a notice. */
  async function decide(dir: string, story: string, into: string, lead: string) {
    const ask = { id: `merge-${++asks}-${Date.now()}`, name: REQUEST_MERGE_TOOL, input: { story, into }, story };
    let notice: Notice;
    try {
      if (!(await chats.askApproval(lead, ask))) {
        notice = { story, outcome: "merge declined", summary: "" };
      } else {
        const left = toldAgent(await merge(dir, story));
        notice = { story, outcome: "merged", summary: [`${into}.`, ...left].join(" ") };
      }
    } catch (err) {
      const { message, detail } = plainError(err);
      if (detail) log(`${story} didn't merge: ${detail}`);
      notice = { story, outcome: "not merged", summary: agentWords(err) ?? message };
    } finally {
      waiting.delete(keyOf(dir, story));
    }
    tellLead(chats, log, lead, notice);
  }

  return {
    /** Asks the user to merge `input.story`, on behalf of the chat `lead`; answers once the user has been asked. */
    async request(dir: string, input: RequestMergeInput, lead: string): Promise<{ story: string }> {
      const { story } = input;
      const scan = await scanDir(dir).catch(inAgentWords);
      const found = ownedIn(scan, story);
      if (!scan) throw new ApiError(MERGE_MESSAGES.gone);
      const refusal = await storyMergeRefusal(scan, story);
      if (refusal !== null) inAgentWords(refusal);
      const unfinished = found?.root ? await unfinishedRefusal(story, found.root) : null;
      if (unfinished !== null) throw new ApiError(unfinished);
      const session = chats.storySession(dir, story);
      const row = session === null ? undefined : chats.list(dir).find((c) => c.id === session);
      if (!row || row.story?.parent !== lead) throw new ApiError(REQUEST_MERGE_MESSAGES.notLead(story));
      const into = featureBranchOf(scan, found?.owned.card);
      if (!into) throw new ApiError(MERGE_MESSAGES.noFeature(story));
      const key = keyOf(dir, story);
      if (waiting.has(key)) throw new ApiError(REQUEST_MERGE_MESSAGES.waiting(story));
      waiting.add(key);
      void decide(dir, story, into, lead);
      return { story };
    },
  };
}

export type MergeRequest = ReturnType<typeof createMergeRequest>;
