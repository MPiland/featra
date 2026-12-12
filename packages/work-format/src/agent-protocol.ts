/**
 * What an agent's MCP process says to the server (STORY-47, ADR 0019): a second, narrow socket beside the window's,
 * so an agent can log and draft cards and nothing else. The same one-frame-per-message shape as `protocol.ts`, so answers parse with
 * `parseResponse`. Each connection is one chat's: the server knows which from the connection's token, never from the
 * params.
 */
import type { ActionOutcome, ActionRequest } from "./action-request.ts";
import type { BrowserCall, BrowserReply } from "./browser-agent.ts";
import type { BugReport } from "./bug-copy.ts";
import type { ProposeInput } from "./checks.ts";
import type { DraftInput, DraftResult } from "./card-draft-input.ts";
import type { HandInInput, HandInResult } from "./knowledge-change.ts";
import type { LogFile, LogInput } from "./knowledge-log.ts";
import type { ReportInput } from "./card-report.ts";
import type { SummaryInput } from "./feature-summary.ts";
import type { ChangesHandledInput } from "./feature-changes.ts";
import type { ScenariosInput } from "./uat.ts";
import type { MarkAffectedInput, RouteFailureInput } from "./uat-back.ts";
import type { RouteFeedbackInput } from "./uat-feedback.ts";
import type { RequestMergeInput } from "./merge.ts";
import type { MessageInput } from "./story-notice.ts";
import type { SpawnInput } from "./story-start.ts";
import { isRecord } from "./utils/guards.ts";

/** The path agents connect to. */
export const AGENT_PATH = "/v1/agent";

/** What a logged entry is called afterwards: its id, to Undo it, and the file it went to. */
export interface LoggedEntry {
  entry: string;
  file: LogFile;
}

export interface AgentMethods {
  /** Appends an entry to `decisions.md` or `open-questions.md` in the chat's working folder. */
  "log.append": { params: LogInput; result: LoggedEntry };
  /** Drafts a feature and its stories, or revises the chat's open draft in place (STORY-8). */
  "cards.draft": { params: DraftInput; result: DraftResult };
  /** Starts an approved feature: its branch, with the feature active on it, by the chat's session (STORY-52). */
  "feature.start": { params: { feature: string }; result: { branch: string } };
  /** Starts a story's agent in its own worktree as a session nested under the calling chat (STORY-9). */
  "story.spawn": { params: SpawnInput; result: { chat: string; queued: boolean } };
  /** Reports progress on a card: a story session's own, or one of the Dev Lead's feature (STORY-10). `card` is the card's id. */
  "card.update": { params: ReportInput; result: { card: string; changes: string[] } };
  /**
   * STORY-97: a story's or bug's knowledge changes, written (Edit) or kept for review (Propose edits), or for the Inbox
   * (Read only: STORY-99).
   */
  "knowledge.handIn": { params: HandInInput; result: HandInResult };
  /** Whether the project's knowledge is read-only (STORY-99): then the chat's MCP lists only `hand_in_knowledge`. */
  "knowledge.readOnly": { params: null; result: { on: boolean } };
  /** The Dev Lead tells a story's session something, which goes on its next turn; refused for any other chat (STORY-54). */
  "session.message": { params: MessageInput; result: { story: string } };
  /** The Dev Lead proposes the project's check command and linked-test command for the user to confirm (STORY-56). */
  "checks.propose": { params: ProposeInput; result: { proposed: string[] } };
  /** The Dev Lead asks the user to merge a story it started (STORY-12): a card in its chat and the Inbox. */
  "story.requestMerge": { params: RequestMergeInput; result: { story: string } };
  /** The Dev Lead reports a bug (STORY-13): a card in its chat and the Inbox, where the user confirms its place. */
  "bug.report": { params: BugReport; result: { asked: true } };
  /** The Dev Lead writes a feature's summary (STORY-69): shown on its review screen as written by the Dev Lead. */
  "feature.summary": { params: SummaryInput; result: { feature: string; message: string } };
  /** The Dev Lead marks the changes the user asked on a feature handled, saying what it did (STORY-71). */
  "feature.changesHandled": { params: ChangesHandledInput; result: { feature: string; message: string } };
  /** The feature's Tester saves its UAT scenarios (STORY-93): the feature is then ready to test. */
  "uat.scenarios": { params: ScenariosInput; result: { feature: string; message: string } };
  /** Whether the chat's MCP lists `save_scenarios` (STORY-93): only while the project has UAT on. */
  "uat.tools": { params: null; result: { on: boolean } };
  /** The Dev Lead puts a UAT failure somewhere (STORY-95): reopens its story, or files a bug under the feature. */
  "uat.routeFailure": { params: RouteFailureInput; result: { feature: string; message: string } };
  /** The Dev Lead says where a piece of UAT feedback went (STORY-95): a draft card, or the roadmap. */
  "uat.routeFeedback": { params: RouteFeedbackInput; result: { feature: string; message: string } };
  /** The feature's Tester picks the follow-up run (STORY-95): the passed scenarios the fixes affect. */
  "uat.markAffected": { params: MarkAffectedInput; result: { feature: string; message: string } };
  /**
   * An agent asks the user to do something only they can do (STORY-68); answers once the user says Done or Can't do it.
   * `call` names the call on its connection, so `action.cancel` can end it when the agent's host drops the call.
   */
  "action.request": { params: ActionRequest & { call?: string }; result: ActionOutcome };
  /** The agent's host dropped the call `call` (its tool timeout, or Stop): its request ends as cancelled. */
  "action.cancel": { params: { call: string }; result: null };
  /** Whether the chat's browser tools are on (STORY-40): when off the agent's MCP lists none of them. */
  "browser.tools": { params: null; result: { on: boolean } };
  /** One browser tool call on the Browser pane (STORY-40); `call` names it so `browser.cancel` can end it. */
  "browser.call": { params: BrowserCall & { call?: string }; result: BrowserReply };
  /** The agent's host dropped the browser call `call`: a host question it was waiting on goes away. */
  "browser.cancel": { params: { call: string }; result: null };
}
export type AgentMethod = keyof AgentMethods;
export const AGENT_METHODS = [
  "log.append",
  "cards.draft",
  "feature.start",
  "story.spawn",
  "card.update",
  "knowledge.handIn",
  "knowledge.readOnly",
  "session.message",
  "checks.propose",
  "story.requestMerge",
  "bug.report",
  "feature.summary",
  "feature.changesHandled",
  "uat.scenarios",
  "uat.tools",
  "uat.routeFailure",
  "uat.routeFeedback",
  "uat.markAffected",
  "action.request",
  "action.cancel",
  "browser.tools",
  "browser.call",
  "browser.cancel",
] as const satisfies readonly AgentMethod[];

/**
 * What the server tells a chat's MCP process unasked, as a frame with no id (STORY-40): `tools`, the chat's tools
 * changed (its browser tools were switched), so the process tells its agent to list them again.
 */
export type AgentPush = { event: "tools" };

/** A pushed frame, or null for anything else (an answer, or a frame this version doesn't know). */
export function parseAgentPush(text: string): AgentPush | null {
  try {
    const raw: unknown = JSON.parse(text);
    return isRecord(raw) && !("id" in raw) && raw.event === "tools" ? { event: "tools" } : null;
  } catch {
    return null;
  }
}

export interface AgentRequest {
  id: number;
  method: AgentMethod;
  params: unknown;
}

/** A request frame from an agent's MCP process, or why it can't be answered. */
export function parseAgentRequest(text: string): AgentRequest | { id: number | null; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = undefined;
  }
  if (!isRecord(raw) || typeof raw.id !== "number" || !Number.isSafeInteger(raw.id)) {
    return { id: null, error: "Malformed request." };
  }
  const method = AGENT_METHODS.find((m) => m === raw.method);
  if (!method) return { id: raw.id, error: "Unknown method." };
  return { id: raw.id, method, params: raw.params };
}
