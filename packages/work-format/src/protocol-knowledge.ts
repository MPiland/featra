/** The local server's Inbox methods beside the watch (part of `ServerMethods`, protocol.ts; STORY-99, BUG-94). */
import type { ReviewedChange } from "./knowledge-review-types.ts";

/** The review Accept (protocol.ts) and the Inbox's Approve take. */
export type { ReviewedChange };

/** What the Inbox's Approve did: changes written, those that didn't fit and wait on, and how far ahead of GitHub. */
export interface KnowledgeApproveResult {
  written: number;
  unfit: number;
  /** The branch has commits GitHub doesn't have yet, said as Merge says it; absent when it hasn't, or has no remote. */
  note?: string;
}

export interface KnowledgeInboxMethods {
  /**
   * The Inbox's Approve of a merged story's knowledge: the changes `review` keeps, as reworded, written onto the branch
   * its card is on; those that no longer fit wait on, with why.
   */
  "knowledge.approve": {
    params: { dir: string; id: string; review: ReviewedChange[] };
    result: KnowledgeApproveResult;
  };
  /** The Inbox's Dismiss of a merged story's knowledge: every waiting change dropped. */
  "knowledge.dismiss": { params: { dir: string; id: string }; result: null };
  /** The Inbox's Dismiss of what a merge of story `id` outside Featra left to say. */
  "outside.dismiss": { params: { dir: string; id: string }; result: null };
}
