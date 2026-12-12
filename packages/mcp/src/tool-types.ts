/** The shapes every tool shares: what the host offers, what a tool is, and how it refuses. */
import type {
  ActionOutcome,
  ActionRequest,
  BrowserCall,
  BrowserReply,
  BugReport,
  DraftInput,
  DraftResult,
  HandInInput,
  HandInResult,
  LoggedEntry,
  LogInput,
  MessageInput,
  ProposeInput,
  ReportInput,
  RequestMergeInput,
  SpawnInput,
  SummaryInput,
  ChangesHandledInput,
  ScenariosInput,
  RouteFailureInput,
  RouteFeedbackInput,
  MarkAffectedInput,
} from "@featra/work-format";

/** What the tools reach the server through. */
export interface FeatraHost {
  /** Adds an entry to the chat's `decisions.md` or `open-questions.md`. */
  log: (input: LogInput) => Promise<LoggedEntry>;
  /** Drafts a feature and its stories, or revises the chat's open draft in place (STORY-8). */
  draft: (input: DraftInput) => Promise<DraftResult>;
  /** Starts an approved feature: its branch, with the feature active on it (STORY-52). */
  start: (feature: string) => Promise<{ branch: string }>;
  /** Starts a story's agent in its own worktree, nested under this chat; queued when the project is at its limit (STORY-9). */
  spawn: (input: SpawnInput) => Promise<{ chat: string; queued: boolean }>;
  /** Reports progress on a card: the stage, ticks, tasks, a note and evidence links, all Reported (STORY-10). */
  update: (input: ReportInput) => Promise<{ card: string; changes: string[] }>;
  /** Hands in a story's or bug's knowledge changes: written onto its branch, or kept for review (STORY-97). */
  handIn: (input: HandInInput) => Promise<HandInResult>;
  /** The Dev Lead tells a story's session something, as its next turn (STORY-54). */
  message: (input: MessageInput) => Promise<{ story: string }>;
  /** The Dev Lead proposes the check command and linked-test command; the user confirms them in settings (STORY-56). */
  propose: (input: ProposeInput) => Promise<{ proposed: string[] }>;
  /** The Dev Lead asks the user to merge a story into its feature; answers once the user is asked (STORY-12). */
  requestMerge: (input: RequestMergeInput) => Promise<{ story: string }>;
  /** The Dev Lead reports a bug for the user to place; answers once the user is asked (STORY-13). */
  reportBug: (input: BugReport) => Promise<{ asked: true }>;
  /** The Dev Lead writes a feature's summary, shown on its review screen (STORY-69). */
  summarize: (input: SummaryInput) => Promise<{ feature: string; message: string }>;
  /** The Dev Lead marks the changes the user asked on a feature handled, with its reply (STORY-71). */
  changesHandled: (input: ChangesHandledInput) => Promise<{ feature: string; message: string }>;
  /** The feature's Tester saves its UAT scenarios; the feature is then ready to test (STORY-93). */
  saveScenarios: (input: ScenariosInput) => Promise<{ feature: string; message: string }>;
  /** The Dev Lead puts a UAT failure where it gets fixed: its story, reopened, or a bug (STORY-95). */
  routeFailure: (input: RouteFailureInput) => Promise<{ feature: string; message: string }>;
  /** The Dev Lead says where a piece of UAT feedback went: a draft card, or the roadmap (STORY-95). */
  routeFeedback: (input: RouteFeedbackInput) => Promise<{ feature: string; message: string }>;
  /** The feature's Tester picks the follow-up run: the passed scenarios the fixes affect (STORY-95). */
  markAffected: (input: MarkAffectedInput) => Promise<{ feature: string; message: string }>;
  /**
   * Asks the user to do something only they can do; answers once they say Done or Can't do it (STORY-68). `signal`
   * is the call's: when the agent's host drops the call, the request ends as cancelled.
   */
  requestAction: (input: ActionRequest, signal?: AbortSignal) => Promise<ActionOutcome>;
  /** Whether this chat's project has UAT on (STORY-93); off, `save_scenarios` isn't listed. */
  uatTools: () => Promise<boolean>;
  /** Whether this chat's project's knowledge is read-only (STORY-99); then only `hand_in_knowledge` is listed. */
  readOnly: () => Promise<boolean>;
  /** Whether this chat's agent has the browser tools (STORY-40); off, none of them is listed. */
  browserTools: () => Promise<boolean>;
  /** One call on the Browser pane (STORY-40); `signal` is the call's, so a host question it waits on ends with it. */
  browse: (call: BrowserCall, signal?: AbortSignal) => Promise<BrowserReply>;
  /** Hears the server say this chat's tools changed; the MCP then tells its agent to list them again. */
  onToolsChanged: (listener: () => void) => void;
}

export interface Tool {
  name: string;
  description: string;
  /** JSON Schema of the input, as an agent sees it. */
  inputSchema: { type: "object"; properties: Record<string, unknown>; required: string[] };
  /**
   * Runs the call; throws a `ToolRefusal` for input to fix. Resolves with the line the agent is told. `signal` aborts
   * when the agent's host drops the call (its tool timeout, or Stop).
   */
  run: (input: unknown, host: FeatraHost, signal?: AbortSignal) => Promise<string | BrowserReply>;
  /** One of the browser tools (STORY-40): listed, and run, only while the chat's browser tools are on. */
  browser?: true;
  /** A UAT tool (STORY-93): listed, and run, only while the chat's project has UAT on. */
  uat?: true;
  /** Listed, and run, under Read only too (STORY-99): the hand-in, whose changes wait for the Inbox. */
  readOnly?: true;
  /** What a failure that isn't a refusal (the server said no, or is gone) starts with. Default: "Not logged." */
  failed?: string;
}

/** A call that can't be done as given: the message tells the agent what to fix. */
export class ToolRefusal extends Error {}
