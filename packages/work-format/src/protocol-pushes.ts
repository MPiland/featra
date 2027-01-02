/** The frames the local server sends unasked (ADR 0015), part of protocol.ts's surface. */
import type { CardView } from "./card-view-types.ts";
import type { ChatEvent } from "./chat-events.ts";
import type { ChatList, WorkingAgents } from "./chat-list.ts";
import type { Inbox, InboxItem } from "./inbox.ts";
import type { NeedsList } from "./project-needs.ts";
import type { FolderChanges } from "./folder-changes.ts";
import type { FeatureReview } from "./review-types.ts";
import type { RoleList } from "./role-edit.ts";
import type { WorkList } from "./work-list-types.ts";

/** Frames the server sends unasked, and the data each carries. */
export interface ServerPushes {
  /** The Work list changed: the whole new list, for the watch the frame names. */
  "work.list": WorkList;
  /** The watched card changed: the whole new view, or null when the card is gone. */
  "card.view": CardView | null;
  /** The watched feature's review screen changed: the whole new review, or null when the feature is gone. */
  "review.view": FeatureReview | null;
  /** What the watched chat's folder changed is different now: the whole new list (STORY-26). */
  "changes.view": FolderChanges;
  /** A watched chat has a new event. */
  "chat.event": ChatEvent;
  /** A role file or a provider's agent file or settings changed: the whole new list. */
  "roles.list": RoleList;
  /** A row of the watched chat list changed, or a chat came or went: the whole new list. */
  "chat.list": ChatList;
  /** The count of working agents changed (STORY-91): the new count. */
  "chat.working": WorkingAgents;
  /** The Inbox changed: the whole new Inbox, for the watch the frame names. */
  "inbox.list": Inbox;
  /** A chat asked for an approval or an answer just now. */
  "inbox.asked": InboxItem;
  /** What a project needs from the user changed: the whole new list, for the watch the frame names. */
  "needs.list": NeedsList;
}
