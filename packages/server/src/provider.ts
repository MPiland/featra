/**
 * The provider adapter seam (ADR 0018): how the session manager runs an agent without knowing which one. The Claude
 * adapter is the only one in M1; Codex and ACP agents (M2) implement the same interface.
 */
import type {
  Answers,
  AttachmentRules,
  ChatControls,
  ChatEvent,
  ChatSettings,
  ProviderId,
  Question,
  Role,
  TurnOutcome,
} from "@featra/work-format";
import type { ImageMime } from "@featra/work-format/attachment-files";

/**
 * A rule the provider suggests for Allow for this chat (ADR 0018): an optional adapter capability. The provider applies
 * `rule` for the rest of its session and matches later calls itself; Featra passes it back untouched and only shows
 * `covers`. Without one, Featra's own rule (`chatRule`) applies.
 */
export interface SuggestedRule {
  rule: unknown;
  covers: string;
}

/** A tool call the agent wants to make, as the approval handler sees it. */
export interface ToolRequest {
  /** The chat it came from. */
  chat: string;
  /** The chat's working folder, for rules on paths. */
  cwd: string;
  /** The provider's id for this call: the tool row it belongs to. */
  id: string;
  name: string;
  input: Record<string, unknown>;
  /** False when the agent says the call may only be allowed once: no Allow for this chat covers or comes from it. */
  forChat?: boolean;
  /** The provider's own rule for Allow for this chat on this call, when it has one. */
  suggested?: SuggestedRule;
  /** The label of the subagent the call is from, when the session's own subagent asks (STORY-55). */
  subagent?: string;
  /**
   * The story a request is about when the app asks it for the agent (STORY-12's request_merge): it outlives the turn
   * that asked, as a story session's request shown in its Dev Lead's chat does.
   */
  story?: string;
  /** What an app request that isn't about a story is about (STORY-13's report_bug: the bug); it outlives the turn too. */
  subject?: string;
  /** Set on a request the app asks itself (request_merge, report_bug): only these take a chosen `option` (STORY-13). */
  app?: boolean;
}

/** A request the agent is told no to. `interrupt` tells it to stop its turn rather than try another step (Stop, the chat ending). */
export interface Refusal {
  allow: false;
  message: string;
  interrupt?: boolean;
  /** The user's own reason, when they denied it with one (STORY-68's Can't do it). */
  reason?: string;
}

/** `rule` on an allow is the provider's suggested rule the user chose Allow for this chat for: the provider applies it. */
export type ToolDecision = { allow: true; input: Record<string, unknown>; rule?: unknown } | Refusal;

/** Questions the agent asks the user to choose from (STORY-46), as the question handler sees them. */
export interface QuestionRequest {
  /** The chat it came from. */
  chat: string;
  /** The provider's id for this call: the row it belongs to. */
  id: string;
  name: string;
  questions: Question[];
  /** The label of the subagent that asks, when the session's own subagent does (STORY-55). */
  subagent?: string;
  /** What an app-asked question is about (STORY-25): it outlives the turn it shows in. */
  subject?: string;
}

/** The user's answers, each question answered as it asks; or why the agent is told no (Stop, the chat ending). */
export type QuestionDecision = { allow: true; answers: Answers } | Refusal;

/**
 * Asks the user the agent's questions: by default the approval desk shows them in the chat and holds them until
 * answered. `signal` aborts as for an `ApprovalHandler`.
 */
export type QuestionHandler = (request: QuestionRequest, signal: AbortSignal) => Promise<QuestionDecision>;

/**
 * Decides a tool call that needs approval: by default the approval desk asks the user in the chat (STORY-45). `signal`
 * aborts when the turn is stopped or the chat's agent ends, and the request ends unanswered.
 */
export type ApprovalHandler = (request: ToolRequest, signal: AbortSignal) => Promise<ToolDecision>;

/**
 * A local stdio MCP server the agent is given for its session (STORY-47): Featra's own. Provider neutral: each
 * adapter attaches it its own way (Claude's `mcpServers`), so Codex later takes the same description.
 */
export interface McpServerSpec {
  /** The server's name, which an agent sees in its tools' names (Claude: `mcp__featra__log_decision`). */
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

/**
 * What a session reports of the subagents it spawns for itself (STORY-55), under an id of the provider's that is
 * stable for the subagent's life. Provider neutral: each adapter turns its own stream into these, and the session manager
 * shows each subagent as a read-only transcript nested under the session.
 */
export type SubagentEvent =
  /** A subagent started, or one that ended started again (a resumed task). `stoppable` says `stopSubagent` can end it alone now. */
  | { type: "started"; id: string; label: string; kind: string | null; stoppable: boolean }
  /** `stoppable` changed (a foreground subagent moved to the background), or its announcement came after its messages and says what it is. */
  | { type: "updated"; id: string; stoppable: boolean; label?: string; kind?: string | null }
  /** One event of the subagent's own transcript. */
  | { type: "event"; id: string; event: ChatEvent }
  /** The subagent ended on its own, was stopped, or its agent went away with it. */
  | { type: "ended"; id: string; outcome: TurnOutcome };

export interface SessionOptions {
  chat: string;
  /** The project folder: the agent's working directory. */
  cwd: string;
  role: Role;
  /** Asked before each tool that needs approval. */
  approve: (request: Omit<ToolRequest, "chat" | "cwd">, signal: AbortSignal) => Promise<ToolDecision>;
  /** Asked when the agent asks the user to choose (STORY-46). */
  ask: (request: Omit<QuestionRequest, "chat">, signal: AbortSignal) => Promise<QuestionDecision>;
  /** Hears each event of the agent's stream, in order. */
  emit: (event: ChatEvent) => void;
  /** Hears the subagents the agent spawns for itself (STORY-55); an adapter without subagents never calls it. */
  subagent?: (event: SubagentEvent) => void;
  /**
   * The Featra MCP for this session, asked for when the agent starts; null when the project turned it off. The adapter
   * attaches it, and lets the agent call its tools without asking: they only log (ADR 0019).
   */
  mcp?: () => Promise<McpServerSpec | null>;
  /** The provider's session to go on with (a restored chat, STORY-44); a new conversation without it. */
  resume?: string | null;
  /**
   * The allow rules a Dev Lead chat had when it started this story session (STORY-9, ADR 0025): the provider's own
   * rules, as `ToolDecision.rule` gave them, applied for the whole session so it doesn't ask again for what the
   * parent was already allowed.
   */
  inherited?: readonly unknown[];
  /**
   * Folders outside the project the agent reads without asking and never changes (STORY-84, ADR 0058): the app's
   * attachments folder, where the files a message names by path are. An adapter that can't keep them read-only for its
   * agent leaves it to ask.
   */
  readable?: readonly string[];
}

/**
 * Where a provider keeps the worktrees of its story sessions (STORY-9, ADR 0025): an optional adapter capability. An
 * adapter without it has no runner for stories, and a spawn on its roles is refused.
 */
export interface WorktreeSpot {
  /** The folder of the worktree named `name` for the repository at `repo`. */
  folder: (repo: string, name: string) => string;
  /** The pattern the repository's `.git/info/exclude` gets so the folder isn't seen as changes; null when it needs none. */
  ignore: string | null;
}

/**
 * An image sent with a user message: an annotation's PNG screenshot (STORY-76) or an image the user attached
 * (STORY-84), read from the app's attachments folder.
 */
export interface ImageAttachment {
  /** Its file name, which the message's text uses for it. */
  name: string;
  /** Where it is: the message lists this when the image isn't sent itself. */
  path: string;
  mime: ImageMime;
  /** Its size in bytes. */
  bytes: number;
  /** Its size in pixels, from its header; null when the header doesn't hold it. */
  width: number | null;
  height: number | null;
  /** Base64; null when it wasn't read, being over the agent's limits (ADR 0049), so it is listed by path instead. */
  data: string | null;
}

/**
 * The images one message may carry to an agent (STORY-76, ADR 0049). An image over `maxBytes` or `maxSide`, or past
 * `maxCount` or `maxTotalBytes` once the images before it are counted, is listed by its path instead.
 */
export interface ImageLimits {
  maxCount: number;
  /** The largest one image, in bytes as saved. */
  maxBytes: number;
  /** All the images of one message together, in bytes as saved. */
  maxTotalBytes: number;
  /** The longest side, in pixels. */
  maxSide: number;
}

/** One agent conversation. The agent starts with the first message. */
export interface ProviderSession {
  /**
   * Sends the user's message, starting the agent first if it isn't running. `text` is what the user typed, and may be
   * blank when annotations go with it (STORY-76). `images` go with it, in order: only ever what `images` below allows,
   * so an adapter without that capability is never given any. `details`, the annotations' details block, goes after
   * them, apart from the user's text; an adapter that can't carry parts apart appends it to the text. It starts with
   * the attachments block when files go with the message (STORY-84), so the agent reads those at their paths.
   */
  send: (text: string, images?: readonly ImageAttachment[], details?: string) => void;
  /**
   * The images a message may carry (STORY-76, ADR 0049): an optional capability. Absent, the agent takes no images, and
   * the session manager lists their files' paths in the message instead.
   */
  images?: ImageLimits;
  /**
   * Resolves once the agent the last `send` asked for is running, or has failed to start (BUG-15). A story is "started"
   * only then. Absent, the adapter's agent starts at once.
   */
  started?: () => Promise<void>;
  /**
   * Changes what the agent runs as from its next turn (STORY-22): the role (its prompt), and the provider's own names
   * for model, effort and permission mode. A turn already running goes on as it was. How the provider applies it is its
   * own: the Claude adapter replaces the agent and resumes the session.
   */
  configure: (role: Role, settings: ChatSettings) => void;
  /** Ends the running turn; the agent keeps its conversation for the next message. */
  interrupt: () => Promise<void>;
  /**
   * Ends one subagent without ending the turn (STORY-55): an optional capability, present only where the provider can
   * (Claude background subagents). A subagent's `stoppable` is true only while it can be. Its end comes as `ended`.
   */
  stopSubagent?: (id: string) => Promise<void>;
  /** An ended subagent was archived: the adapter forgets it (STORY-55). */
  forgetSubagent?: (id: string) => void;
  /** Ends the agent. */
  close: () => void;
  /** The provider's session id once the agent reported it, kept to resume the conversation (STORY-44). */
  sessionId: () => string | null;
}

export interface ProviderAdapter {
  id: ProviderId;
  /** What the chat list calls the provider's group ("Claude Code"). */
  name: string;
  /** Whether the user has the provider's agent installed: the chat list shows a group for each one that is. */
  installed: () => Promise<boolean>;
  start: (options: SessionOptions) => ProviderSession;
  /**
   * Whether a stopped session goes on in the same provider session, with its transcript (STORY-53): the adapter takes a
   * message for the session after `interrupt`, and `SessionOptions.resume` after a restart. Absent, Resume is refused.
   */
  resumes?: true;
  /** Where its story sessions' worktrees live; absent when the adapter can't run story sessions (STORY-9). */
  worktrees?: WorktreeSpot;
  /**
   * What its agent takes as attached files (STORY-84, ADR 0058): an optional capability. Absent, the composer offers no
   * attachments and the server refuses any.
   */
  attachments?: AttachmentRules;
  /** What the composer can pick for a chat from `role`, under the provider's own names (STORY-22). */
  controls: (role: Role) => ChatControls;
  /** The settings a chat from `role` starts with. */
  settings: (role: Role) => ChatSettings;
  /**
   * A session's transcript as chat events, read from the provider's own record of it without running the agent (no
   * tokens), or null when the provider no longer has the session (STORY-44).
   */
  history: (session: string, cwd: string) => Promise<ChatEvent[] | null>;
}
