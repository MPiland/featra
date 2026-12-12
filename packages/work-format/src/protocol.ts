/**
 * The local server's WebSocket API (ADR 0015): the shapes both ends check. One JSON text frame per message. The
 * client sends `{ id, method, params }`; the server answers each with `{ id, ok: true, result }` or
 * `{ id, ok: false, error }`. Pure, so the server, the client and the tests share one copy.
 */
import type { CardEdit, CardUpdateResult, CardView } from "./card-view-types.ts";
import type { AbandonWarning } from "./abandon-copy.ts";
import type { ApprovalChoice } from "./approvals.ts";
import type { BugPlacements } from "./bug-copy.ts";
import type { Answers } from "./questions.ts";
import type { SettingsMethods } from "./protocol-settings.ts";
import type { EvidenceFile } from "./evidence-link.ts";
import type { ChatControlState, SettingsChange } from "./chat-controls.ts";
import type { ChatSnapshot } from "./chat-events.ts";
import type { ChatList, WorkingAgents } from "./chat-list.ts";
import type { SentAnnotation } from "./annotation-page.ts";
import type { Inbox } from "./inbox.ts";
import type { NeedsList } from "./project-needs.ts";
import type { FeatureReview } from "./review-types.ts";
import type { Role } from "./roles.ts";
import type { RoleEdit, RoleEditResult, RoleList } from "./role-edit.ts";
import type { SetupItemId, SetupPlan } from "./setup-plan.ts";
import type { InitResult, ProjectSetup } from "./protocol-setup.ts";
import type { UatResultAnswer, UatResultParams } from "./uat-run.ts";
import type { WorkList } from "./work-list-types.ts";
import type { ReviewedChange } from "./knowledge-review-types.ts";

/** Only loopback, always: the server must not be reachable from another machine (docs/architecture.md). */
export const SERVER_HOST = "127.0.0.1";

/** The URL path the server answers on: the protocol version. A breaking change gets a new path. */
export const SERVER_PATH = "/v1";

/** What applying or discarding a stale copy did. */
export type CopyActionResult = { ok: true } | { ok: false; error: string };

/** Every method, its params and its result (settings ones in protocol-settings.ts). A new method is added here first. */
export interface ServerMethods extends SettingsMethods {
  /** Whether the project folder is a git repository and holds `.featra/`. */
  "project.setupStatus": { params: { dir: string }; result: ProjectSetup };
  /** Runs `git init` in a folder that is not yet in a repository; answers with the new status. */
  "project.gitInit": { params: { dir: string }; result: ProjectSetup };
  /** Scaffolds `.featra/` and the knowledge files that are missing, in a git repository. */
  "project.init": { params: { dir: string }; result: InitResult };
  /** Before one-screen setup (STORY-42): whether the folder is a repository and which setup items it already has. */
  "project.setupPlan": { params: { dir: string }; result: SetupPlan };
  /** One-screen setup: `git init` if needed, then the chosen items (required ones always), creating only what is missing. */
  "project.setup": { params: { dir: string; items: SetupItemId[] }; result: InitResult };
  /**
   * The project's Work list now; then, until `work.unwatch`, a `work.list` push on this socket each time it changes.
   * The request's id names the watch.
   */
  "work.watch": { params: { dir: string }; result: WorkList };
  /** Stops the watch the `work.watch` request with id `watch` started. */
  "work.unwatch": { params: { watch: number }; result: null };
  /** Applies a stale copy's edit to the owner's file, then restores the copy from git (ADR 0016). */
  "work.applyCopy": { params: { dir: string; key: string }; result: CopyActionResult };
  /** Throws a stale copy's edit away: restores the copy from git. */
  "work.discardCopy": { params: { dir: string; key: string }; result: CopyActionResult };
  /** One card from its owner (null if none), then a `card.view` push on each change until `work.unwatch` (ADR 0017). */
  "card.watch": { params: { dir: string; id: string }; result: CardView | null };
  /**
   * A feature's review screen (STORY-69), null when it has no feature card; then a `review.view` push on each change
   * (stories moving, checks finishing, proof arriving, git read) until `work.unwatch`.
   */
  "review.watch": { params: { dir: string; id: string }; result: FeatureReview | null };
  /** Applies one edit to the card's owner copy, on disk; answers with the card as it is after (ADR 0017). */
  "card.update": { params: { dir: string; id: string; edit: CardEdit }; result: CardUpdateResult };
  /** An evidence file a criterion of the card links, read from the card's owner (STORY-72, ADR 0043). */
  "evidence.read": { params: { dir: string; id: string; path: string }; result: EvidenceFile };
  /** Copies that evidence file for the OS to open; answers with the copy's path (STORY-72, ADR 0043). */
  "evidence.open": { params: { dir: string; id: string; path: string }; result: { file: string } };
  /**
   * Sends a draft feature back to the chat that drafted it with the user's reason, then records it in the feature's
   * history (STORY-50). Refused without a reason, for a feature that isn't a draft, or when its chat is gone.
   */
  "draft.sendBack": { params: { dir: string; id: string; reason: string }; result: { recorded: boolean } };
  /**
   * Approves a draft feature (STORY-51, ADR 0023): marks it approved and commits its cards to
   * main's checkout, never pushing. All or nothing; refused when the feature isn't a draft any more.
   */
  "draft.approve": { params: { dir: string; id: string }; result: { commit: string } };
  /**
   * Starts an approved feature (STORY-52, ADR 0024): creates `feature/N-slug` from the base branch without touching
   * main's checkout, the feature active on it. All or nothing; refused when it isn't approved or its branch exists.
   */
  "feature.start": { params: { dir: string; id: string }; result: { branch: string } };
  /**
   * Starts a story's agent (STORY-9, ADR 0025): a worktree off the feature's branch, the story In Progress there, and a
   * session in it, nested under the feature's chat. Answers `queued` when the project's limit is reached: the session
   * starts when one ends. Refused when the story can't be started or its provider has no runner.
   */
  "story.start": { params: { dir: string; id: string }; result: { chat: string; queued: boolean } };
  /**
   * Stops a story's running turn (STORY-53, ADR 0026): marked Stopped, stage and worktree kept. A story queued and never
   * started leaves the queue instead, unmarked. Refused when it has no turn or is already stopped.
   */
  "story.stop": { params: { dir: string; id: string }; result: null };
  /**
   * Resumes a Stopped story, or an In Progress one whose idle session ended without finishing: the same provider
   * session goes on and Stopped is cleared. Refused when its provider can't resume.
   */
  "story.resume": { params: { dir: string; id: string }; result: null };
  /**
   * Accepts a story waiting in Acceptance (STORY-23): records Accepted in its history, by the user, and moves it to Done
   * when its evidence allows. Refused when the story isn't waiting in Acceptance or is already accepted. A bug too, and
   * `review` says which waiting knowledge changes to write, as reworded, on its branch first (STORY-98).
   */
  "story.accept": { params: { dir: string; id: string; review?: ReviewedChange[] }; result: null };
  /**
   * The Inbox's Approve of a finished story's or bug's knowledge (STORY-99): the changes `review` keeps, as reworded,
   * written onto the branch its card is on; those that no longer fit wait on, with why.
   */
  "knowledge.approve": {
    params: { dir: string; id: string; review: ReviewedChange[] };
    result: { written: number; unfit: number };
  };
  /** The Inbox's Dismiss of a finished story's or bug's knowledge (STORY-99): every waiting change dropped. */
  "knowledge.dismiss": { params: { dir: string; id: string }; result: null };
  /**
   * Merges a Verified story into its feature branch with a merge commit (STORY-12): through its PR when the project uses
   * GitHub, else in git. Afterwards its session stops, and its worktree and branches go. Refused with why when it can't
   * merge; a conflict merges nothing, returns the story to In Progress and is refused with the files. `remains` says
   * what was left behind (a worktree or branch that couldn't be removed); empty when it all went.
   */
  "story.merge": { params: { dir: string; id: string }; result: { remains: string[] } };
  /**
   * Holds a story back from auto-merge, or lets it go (STORY-61): a `held` event in its history, by the user. Merge by
   * hand still works on a held story. Refused while auto-merge is off, and for a story merged, cancelled or read-only.
   */
  "story.hold": { params: { dir: string; id: string; held: boolean }; result: null };
  /**
   * What abandoning a story would lose (STORY-58): its uncommitted files, commits no remote has, the open PR it closes,
   * and the branch it removes. Refused with why when it can't be abandoned.
   */
  "story.abandonCheck": { params: { dir: string; id: string }; result: AbandonWarning };
  /**
   * Abandons a story the user confirmed (STORY-58): its session stops, its PR closes, and its worktree and its local and
   * remote branches go; its card is kept as Cancelled (`keep`) or deleted. Refused when the story no longer matches the
   * warning's `token`. `remains` says what was left behind; empty when it all went.
   */
  "story.abandon": {
    params: { dir: string; id: string; keep: boolean; token: string };
    result: { remains: string[] };
  };
  /**
   * Runs a story's checks on this computer again now (STORY-56): the check command and the linked tests. Refused when
   * checks run in CI for the project or the story isn't in review. The result reaches the card through `card.view`.
   */
  "story.rerunChecks": { params: { dir: string; id: string }; result: null };
  /**
   * The review screen's Approve (STORY-70): accepts a feature in progress whose stories and bugs are all Done or
   * Cancelled and merges it into the base, in one click, once nothing stops the merge. Refused with why otherwise; when
   * the merge fails, the Accept stands and why is thrown, and `feature.merge` retries. The user's only.
   */
  "feature.approve": { params: { dir: string; id: string }; result: { remains: string[] } };
  /** Pushes a finished feature's branch and opens (or adopts) its PR to the base (STORY-14). Refused in local mode. */
  "feature.createPr": { params: { dir: string; id: string }; result: null };
  /** Runs a finished feature's checks on this computer again, at the commit its branch is at (STORY-14). */
  "feature.rerunChecks": { params: { dir: string; id: string }; result: null };
  /**
   * Merges an accepted feature into the base with a merge commit (STORY-14): through its PR when the project uses
   * GitHub, else in git. Refused with why while something stops it. The feature is then Done and the base owns its
   * cards; `remains` says what was left to do.
   */
  "feature.merge": { params: { dir: string; id: string }; result: { remains: string[] } };
  /**
   * The review screen's "Not yet" (STORY-71): sends `reason` to the feature's Dev Lead chat, then records it as changes
   * asked in its history. Refused, recording nothing, without a reason or a Dev Lead chat that takes it; `recorded` is
   * false when the chat has it but the history write failed. The user's only.
   */
  "feature.askChanges": { params: { dir: string; id: string; reason: string }; result: { recorded: boolean } };
  /** Dismisses the changes asked on a feature (STORY-71), recorded in its history; refused when none are asked. */
  "feature.dismissChanges": { params: { dir: string; id: string }; result: null };
  /** Starts a Tester on a feature at UAT again when none could start (STORY-93): its MCP was off, or the start failed. */
  "feature.writeScenarios": { params: { dir: string; id: string }; result: null };
  /**
   * The UAT run's Pass or Fail on one scenario of a feature at UAT (STORY-94), saved on its card; the one that makes every
   * scenario passed records the user's Accept too. Refused when the scenarios aren't ready or changed since the run
   * showed them. The click that ends the run with failures sends them to the Dev Lead (STORY-95): see UatResultAnswer.
   */
  "feature.uatResult": {
    params: UatResultParams;
    result: UatResultAnswer;
  };
  /**
   * Sends a UAT run's failures to the feature's Dev Lead (STORY-95): the run's own send, when it didn't go once the run
   * was over, or again the ones not put anywhere once the Dev Lead's chat isn't working on them. Refused otherwise, or
   * without a Dev Lead chat that takes them. `recorded` is false when the chat has them but the card write failed.
   */
  "feature.uatSend": { params: { dir: string; id: string }; result: { recorded: boolean } };
  /**
   * Feedback during a UAT run that isn't a failure (STORY-95): sent to the feature's Dev Lead, then kept on its card.
   * `recorded` is false when the chat has it but the card write failed.
   */
  "feature.uatFeedback": { params: { dir: string; id: string; text: string }; result: { recorded: boolean } };
  /** Where a bug believed to come from `cause` (or null) would go (STORY-13): the proposal and every place it can go. */
  "bug.propose": { params: { dir: string; cause: string | null }; result: BugPlacements };
  /**
   * Files a bug where the user placed it (STORY-13): a new bug card under a feature in progress or on the project bug
   * list, or a task on a story being worked. Refused when that place can't take it now. `id` is the card it changed.
   */
  "bug.file": {
    params: { dir: string; title: string; description: string; cause: string | null; placement: string };
    result: { kind: "card" | "task"; id: string };
  };
  /**
   * Pushes a story's branch and opens its PR against the feature branch through the user's `gh` (STORY-11), or adopts
   * the open PR from that branch. Refused in local mode, outside review, or when the story has a PR; a push or `gh`
   * failure is refused with its reason, which the card also shows.
   */
  "story.createPr": { params: { dir: string; id: string }; result: null };
  /** The window regained focus: every open project reads its open PRs again soon (STORY-11). */
  "prs.refresh": { params: Record<string, never>; result: null };
  /**
   * Sends a story in Acceptance back to its session with the user's reason, as the user's message (STORY-23): logged in
   * history, the story In Progress again, and with `addCriterion` the reason a new acceptance criterion. Refused
   * without a reason, when the story isn't waiting in Acceptance, or when its session is gone.
   */
  "story.sendBack": {
    params: { dir: string; id: string; reason: string; addCriterion: boolean };
    result: { recorded: boolean };
  };
  /** Rejects a draft feature: deletes its card files. Refused when git tracks any of them. */
  "draft.reject": { params: { dir: string; id: string }; result: { removed: number } };
  /** The roles a chat in this project can start from (ADR 0018). */
  "chat.roles": { params: { dir: string }; result: Role[] };
  /**
   * The project's roles with the files that couldn't be read (STORY-6); then, until `work.unwatch`, a `roles.list`
   * push each time a role file or a provider's agent file or settings change. The request's id names the watch.
   */
  "roles.watch": { params: { dir: string }; result: RoleList };
  /** Applies one edit to the project's roles, writing only `.featra/roles/`; answers with the role it made or why not. */
  "roles.edit": { params: { dir: string; edit: RoleEdit }; result: RoleEditResult };
  /** Starts a chat from a role in the project folder; answers with its id. Its agent starts with the first message. */
  "chat.start": { params: { dir: string; role: string; card?: string }; result: { id: string } };
  /**
   * The chat's event log so far; then, until `work.unwatch`, a `chat.event` push for each new event. The request's id
   * names the watch.
   */
  "chat.watch": { params: { id: string }; result: ChatSnapshot };
  /** The chat's composer controls under its provider's own names, and the settings it runs with (STORY-22). */
  "chat.controls": { params: { id: string }; result: ChatControlState };
  /** Changes the chat's role, model, effort or permission mode from its next turn; answers with the new state. */
  "chat.configure": { params: { id: string; change: SettingsChange }; result: ChatControlState };
  /** Sends the user's message: starts a turn. */
  "chat.send": {
    params: { id: string; text: string; annotations?: SentAnnotation[]; attachments?: string[] };
    result: null;
  };
  /** An image Featra saved as a data URL, for the thread and the composer (STORY-76, STORY-84); null for any file not one. */
  "chat.image": { params: { path: string }; result: string | null };
  /** Interrupts the running turn. */
  "chat.stop": { params: { id: string }; result: null };
  /** Removes an ended subagent from its session's nest (STORY-55); refused for any other chat, or one still running. */
  "chat.archive": { params: { id: string }; result: null };
  /**
   * Answers the tool request the chat waits on (STORY-45): Allow, Allow for this chat, or Deny with an optional
   * reason the agent is sent. Refused when the request isn't waiting.
   */
  "chat.approve": {
    params: { id: string; tool: string; choice: ApprovalChoice; reason?: string; option?: string };
    result: null;
  };
  /**
   * Answers the question the chat waits on (STORY-46): for each question's text, what the user chose. Refused when the
   * question isn't waiting, or the answers don't answer each question as it asks.
   */
  "chat.answer": { params: { id: string; tool: string; answers: Answers }; result: null };
  /**
   * Takes an entry an agent logged (STORY-47) back out of its file: only that entry, whatever was logged since. Refused
   * when the entry is already removed or the user has edited it.
   */
  "chat.undoLog": { params: { id: string; entry: string }; result: null };
  /** Whether the chat's agent has the browser tools (STORY-40); `on` switches them for this chat alone. */
  "chat.browserTools": { params: { id: string; on?: boolean }; result: { on: boolean } };
  /**
   * The project's chats and the providers they group under (STORY-21); then, until `work.unwatch`, a `chat.list` push
   * each time a row changes. The request's id names the watch.
   */
  "chat.list": { params: { dir: string }; result: ChatList };
  /**
   * How many agents are working across every open project, by the chat list's rule (STORY-91); then, until
   * `work.unwatch`, a `chat.working` push each time the count changes. The request's id names the watch.
   */
  "chat.working": { params: Record<string, never>; result: WorkingAgents };
  /**
   * The approvals and questions (of one project, or of every open one without `dir`) that have waited on the user at least `waitMs` on the server's clock, oldest
   * first (STORY-7); then, until `work.unwatch`, an `inbox.list` push each time that set changes. The request's id names
   * the watch.
   */
  "inbox.watch": { params: { dir?: string; waitMs: number }; result: Inbox };
  /**
   * Nothing, then until `work.unwatch` an `inbox.asked` push as soon as a chat of the project asks for an approval or an
   * answer, whatever the wait (STORY-7): what a desktop notification is made from. The request's id names the watch.
   */
  "inbox.asked": { params: { dir?: string }; result: null };
  /**
   * What each open project needs from the user (STORY-66): how many of its agents wait on an answer, and whether it has
   * work to review; then, until `work.unwatch`, a `needs.list` push each time that changes. The request's id names the
   * watch.
   */
  "needs.watch": { params: Record<string, never>; result: NeedsList };
}

// The pushes live in protocol-pushes.ts, the framing and the shared params in protocol-frames.ts and the setup shapes in
// protocol-setup.ts; all are part of this module's surface.
export type { ServerPushes } from "./protocol-pushes.ts";
export { normalizeInitResult, normalizeProjectSetup, type InitResult, type ProjectSetup } from "./protocol-setup.ts";
export {
  dirParams,
  parsePush,
  parseRequest,
  parseResponse,
  SERVER_METHODS,
  type PushEvent,
  type ServerMethod,
  type ServerPush,
  type ServerRequest,
  type ServerResponse,
  unwatchParams,
} from "./protocol-frames.ts";
