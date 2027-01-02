/** The session manager's interface and its dependencies (ADR 0018); `chat-manager.ts` builds it. */
import type { SentAnnotation } from "@featra/work-format/annotations";
import type {
  ActionOutcome,
  Answers,
  ApprovalAnswer,
  AttachmentRules,
  ChatControlState,
  ChatEvent,
  ChatSummary,
  Inbox,
  InboxItem,
  LineComment,
  ModeInfo,
  Notice,
  ProviderInfo,
  Question,
  SettingsChange,
  TitleBy,
} from "@featra/work-format";
import type { SentFile } from "./chat-files.ts";
import type { StoryStartOpts } from "./chat-stories.ts";
import type { ChatStore } from "./chat-store.ts";
import type { Timers } from "./inbox.ts";
import type { ApprovalHandler, ImageAttachment, ImageLimits, McpServerSpec, ProviderAdapter } from "./provider.ts";
import type { RoleRegistry } from "./role-registry.ts";

/** What gives a chat's agent the Featra MCP, and takes it back when the agent ends (STORY-47). */
export interface McpAttach {
  /** The MCP for the chat's agent, or null when its project turned it off. */
  attach: (chat: { id: string; dir: string }) => Promise<McpServerSpec | null>;
  release: (chat: string) => void;
}

/**
 * A request the app asks the user for an agent: the row it shows as, and what it is about: the `story` to merge, or
 * the `subject` of anything else, such as the bug reported (STORY-13). Either keeps it open past the turn that asked.
 */
/** A question the app asks the user itself (STORY-25): the row it shows as, and what it is about. */
export type AppQuestion = { id: string; name: string; questions: Question[]; subject: string };

export type AppApproval = { id: string; name: string; input: Record<string, unknown> } & (
  | { story: string; subject?: never }
  | { subject: string; story?: never }
);

/** How an app request with choices ended: the input the user allowed, or that they denied it, or it was cancelled. */
export type ChoiceAnswer = Record<string, unknown> | "denied" | "cancelled";

export interface ChatManager {
  /**
   * Starts a story's agent as a chat in its worktree (STORY-9, ADR 0025), now or Queued when the project is at its
   * limit. Refused for a role whose provider has no runner for story sessions.
   */
  startStory: (opts: StoryStartOpts) => Promise<{ chat: string; queued: boolean }>;
  /** The chat of the story's newest session in the project, or null when it has none (STORY-53). */
  storySession: (dir: string, story: string) => string | null;
  /**
   * Goes on in a stopped story session (STORY-53): the same provider session takes its next turn, which takes a story
   * slot or waits Queued. Every check comes first (the provider resumes, the session has an agent and a saved session,
   * nothing is running), then `before`, then the message is sent: a failing `before` sends nothing.
   */
  resume: (id: string, before?: () => Promise<void>) => Promise<void>;
  /**
   * Ends a merged story's session for good (STORY-12): a running turn is stopped and its agent ends, so nothing holds
   * its worktree. The chat stays, and opens as its transcript.
   */
  retire: (id: string) => Promise<void>;
  /**
   * Asks the user, in chat `id` and the Inbox, to approve a step the app takes for the chat's agent (STORY-12's
   * request_merge). It outlives the turn that asked. True when the user allows it; false when they deny it, or the
   * chat's agent ends first.
   */
  askApproval: (id: string, request: AppApproval) => Promise<boolean>;
  /**
   * As `askApproval`, for a request that offers `choices` (STORY-13's `report_bug`): the input the user allowed, with
   * the `option` they picked when they picked one; "denied" when they deny it; "cancelled" when the chat's agent ends
   * first, so the user never answered.
   */
  askChoice: (id: string, request: AppApproval) => Promise<ChoiceAnswer>;
  /**
   * Asks the user, in chat id and the Inbox, to do something for its agent (STORY-68's request_action), and waits for
   * Done or Can't do it. Null when the request ended unanswered: `signal` (the call dropped), or the chat's agent ending.
   */
  askAction: (id: string, request: AppApproval, signal: AbortSignal) => Promise<ActionOutcome | null>;
  /**
   * Asks the user the app's own question in chat `id` (STORY-25's proof question), on the question card agents use. It
   * outlives the turn. The answers; null when the chat's agent ends first, or `signal` (the call that asked) ends it.
   */
  askQuestion: (id: string, request: AppQuestion, signal?: AbortSignal) => Promise<Answers | null>;
  /** Puts a notice in the Dev Lead's chat `id`, as story sessions' notices are (STORY-12: how a merge it asked for went). */
  notify: (id: string, notice: Notice) => void;
  /** Puts a notice of the story session `id` in its Dev Lead's chat, after its turn's own when the turn is on (STORY-73). */
  notifyFrom: (id: string, notice: Notice) => void;
  /** The Dev Lead chat story session `id`'s notices go to, or null when none can be told: gone, closed or can't run. */
  storyLead: (id: string) => string | null;
  /** Takes a story session that is queued and has never started out of the queue, and forgets it. False if it isn't one. */
  dropQueued: (id: string) => boolean;
  /** Whether a session for the story is waiting for a free slot. */
  queuedStory: (dir: string, story: string) => boolean;
  /** Starts a chat from a role in the project folder, on a card when it is for one; its agent starts with the first message. */
  start: (dir: string, roleId: string, card?: string) => Promise<string>;
  /** Readies a chat to watch and send to: a restored chat reads its transcript from its provider, running no agent. */
  open: (id: string) => Promise<void>;
  /**
   * The chat's log so far, the mode and note its role gave it (null before its agent is made), and every later event to
   * `listener` until `stop`.
   */
  watch: (
    id: string,
    listener: (event: ChatEvent) => void,
  ) => { events: ChatEvent[]; mode: ModeInfo | null; note: string | null; stop: () => void };
  /** The chat's composer controls under its provider's own names, and the settings it runs with (STORY-22). */
  controls: (id: string) => Promise<ChatControlState>;
  /**
   * Changes the chat's role, model, effort or permission mode from its next turn: a turn that is running goes on as it
   * was. A new role brings its own model, effort and mode, and the rest of the change is applied over them. Refused
   * for a value the chat's provider doesn't offer.
   */
  configure: (id: string, change: SettingsChange) => Promise<ChatControlState>;
  /**
   * Renames a chat (STORY-49). A draft renames its chat to the feature's title, never over a name the user set; the
   * user's own name replaces anything. Pushes the list and saves.
   */
  retitle: (id: string, title: string, by: TitleBy) => void;
  /**
   * Sends the user's message, with the annotations sent with it (STORY-76) and their screenshots as read, in order:
   * those the agent can't take are named by path in the details block.
   */
  send: (
    id: string,
    text: string,
    images?: readonly ImageAttachment[],
    annotations?: readonly SentAnnotation[],
    files?: readonly SentFile[],
    comments?: readonly LineComment[],
  ) => void;
  /** Interrupts the running turn, if any. */
  stop: (id: string) => Promise<void>;
  /** Removes an ended subagent from its session's nest (STORY-55); refused for any other chat, or one still running. */
  archive: (id: string) => void;
  /** The user's answer to a tool request the chat waits on (STORY-45); refused when it isn't waiting. */
  approve: (id: string, tool: string, answer: ApprovalAnswer) => void;
  /** The user's answers to a question the chat waits on (STORY-46); refused when it isn't waiting or isn't answered. */
  answer: (id: string, tool: string, answers: Answers) => void;
  /** The images a message to the chat may carry to its agent (STORY-76); undefined when it takes none, or has none. */
  imageLimits: (id: string) => ImageLimits | undefined;
  /** What the chat's provider takes as attached files (STORY-84); undefined when it takes none, or there is no chat. */
  attachmentRules: (id: string) => AttachmentRules | undefined;
  /** The chat's project folder, or null when there is no such chat. */
  dirOf: (id: string) => string | null;
  /** An open chat's working folder and how its entries name it as their session, or null when it isn't open. */
  info: (id: string) => {
    dir: string;
    /** The folder its agent works in: its worktree for a story session, else `dir`. */
    cwd?: string;
    session: string;
    /** Its role's id: `DEV_LEAD_ROLE` for the Dev Lead's chat. */
    role?: string;
    /** A turn is running (STORY-83: the agent bar lasts it). */
    running?: boolean;
    story?: boolean;
    storyId?: string;
    /** A story session's Dev Lead: the chat it nests under. */
    lead?: string | null;
  } | null;
  /** Adds an event the chat's server-side tools produced (STORY-47) to an open chat's log; nothing for any other. */
  report: (id: string, event: ChatEvent) => void;
  /** The project's chats as the list shows them, oldest first. */
  list: (dir: string) => ChatSummary[];
  /**
   * The project's chats now, and the whole list again to `listener` each time a row changes or a chat comes or goes,
   * until `stop`. A streamed reply doesn't change a row, so it doesn't call it.
   */
  watchList: (dir: string, listener: (chats: ChatSummary[]) => void) => { chats: ChatSummary[]; stop: () => void };
  /**
   * How many agents are working across every open project, by the chat list's rule (`isWorking`), and each new count
   * to `listener` until `stop` (STORY-91: Restart to update warns about them and can wait for them).
   */
  watchWorking: (listener: (count: number) => void) => { count: number; stop: () => void };
  /**
   * The project's approvals and questions that have waited at least `wait` ms on the server's clock (STORY-7), and the
   * whole Inbox again to `listener` each time that changes, until `stop`.
   */
  watchInbox: (
    dir: string | null,
    wait: number,
    listener: (inbox: Inbox) => void,
  ) => { inbox: Inbox; stop: () => void };
  /** Calls `listener` with each request a chat of the project asks, as it is asked, whatever the wait; returns the stop. */
  watchAsked: (dir: string | null, listener: (item: InboxItem) => void) => () => void;
  /**
   * Calls `listener` with a chat's id each time its turn ends (a turn-end is recorded: done, stopped or failed) and
   * when its session ends (STORY-83), until the returned stop. A chat whose session ends between turns is told too.
   */
  onTurnEnd: (listener: (id: string) => void) => () => void;
  /** Every provider the manager runs, and whether its agent is installed. */
  providers: () => Promise<ProviderInfo[]>;
  /**
   * Ends the chats of every project `keep` turns down (a project the user closed): no more events, no more turns.
   * They stay saved, and come back when `keep` takes their project again.
   */
  closeProjects: (keep: (dir: string) => boolean) => void;
  close: () => void;
  /** Resolves once every change so far is saved. */
  flush: () => Promise<void>;
  /** Resolves once the saved chats are read, so a list holds them. */
  ready: () => Promise<void>;
}

export interface ChatManagerDeps {
  providers: readonly ProviderAdapter[];
  roles: RoleRegistry;
  /** Decides each tool call that needs approval; by default the user, in the chat (the approval desk). */
  approve?: ApprovalHandler;
  newId?: () => string;
  /** The clock a chat's start is stamped with. */
  now?: () => Date;
  log?: (message: string) => void;
  /** Gives each agent the Featra MCP (STORY-47); none by default. */
  mcp?: McpAttach;
  /** Where chats are saved; nowhere by default. */
  store?: ChatStore;
  /** The timers the Inbox waits on; the real ones by default. */
  timers?: Timers;
  /** The most story sessions a project runs at once (STORY-9); 3 by default. */
  storyLimit?: (dir: string) => Promise<number>;
  /** Whose rule project folders compare by (`projectKey`); this machine's by default. */
  platform?: string;
  /** Folders outside the project every agent reads without asking, never changing them (STORY-84): the attachments folder. None by default. */
  readable?: readonly string[];
}
