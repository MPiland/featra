/**
 * Where Send puts a pane's annotations (STORY-76): the chat tied to what the pane previews, which the user can change to
 * any other chat in the project. Pure, over the Work list and the chat list the window already has.
 */
import { chatName, type ChatSummary } from "@featra/work-format/chat-list";
import { featureRowOf } from "@featra/work-format/feature-progress";
import type { WorkList } from "@featra/work-format/work-list";
import { storyRows } from "./work-list.ts";

/** The Send words: short and sentence case. */
export const SEND_COPY = {
  sendTo: "Send to",
  send: "Send",
  choose: "Choose a chat",
  /** The composer of a story session, which only takes a draft (its agent is otherwise only watched). */
  draft: "Draft",
  discard: "Discard",
  /** The annotations going with a message (in the composer) or sent with it (in the thread): a chip, and its card. */
  annotations: "Annotations",
  chip: (n: number) => `Annotations · ${n}`,
  clear: "Remove all annotations",
  edit: (n: number) => `Edit annotation ${n}`,
  remove: (n: number) => `Delete annotation ${n}`,
  comment: (n: number) => `Comment for annotation ${n}`,
  done: "Done",
  editShort: "Edit",
  deleteShort: "Delete",
  screenshots: "Screenshots",
  shot: (n: number) => `Screenshot of annotation ${n}`,
  noComment: "No comment",
  failed: "Couldn't send the annotations. Try again.",
  /** A draft with more annotations than one message takes. */
  tooMany: (limit: number) => `Send up to ${limit} annotations at once. Delete some to send.`,
} as const;

/** A chat Send can target, as the picker names it. */
export interface SendChoice {
  id: string;
  label: string;
}

/**
 * Every chat in the project a message can go to, by its name in the chat list; a story's session also names its story
 * where its name doesn't. A subagent is read-only, so it is left out.
 */
export function sendChoices(chats: readonly ChatSummary[]): SendChoice[] {
  return chats
    .filter((c) => !c.subagent)
    .map((c) => {
      const name = chatName(c);
      return { id: c.id, label: c.story && !name.startsWith(c.story.id) ? `${c.story.id} · ${name}` : name };
    });
}

/**
 * The chat tied to what the pane previews, when it is in the chat list: for a story its latest session; for a feature
 * its Dev Lead, the chat that drafted it or else one that started one of its stories (ADR 0027, ADR 0028). Null when
 * there is none yet: the user picks one.
 */
export function sendTarget(id: string, list: WorkList | undefined, chats: readonly ChatSummary[]): string | null {
  const listed = (chat: string | null | undefined) =>
    chat && chats.some((c) => c.id === chat && !c.subagent) ? chat : null;
  const story = list ? storyRows(list).find((s) => s.id === id) : undefined;
  if (story) return listed(story.session) ?? listed(chats.findLast((c) => c.story?.id === id)?.id);
  const feature = list ? featureRowOf(list, id) : null;
  if (feature) return listed(feature.draftedBy) ?? listed(chats.find((c) => c.story?.feature === id)?.story?.parent);
  return listed(chats.findLast((c) => c.story?.id === id)?.id);
}
