/** The API's dependencies, the socket a request came in on, and the shape of an answer (split from api.ts). */
import type { PushEvent, ServerMethod, ServerMethods, ServerPushes } from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import type { AgentBridge } from "./agent-bridge.ts";
import type { ChatApiDeps } from "./api-chat.ts";
import type { EvidenceApiDeps } from "./api-evidence.ts";
import type { FeatureApiDeps } from "./api-feature.ts";
import type { ProofApiDeps } from "./api-proof.ts";
import type { WatchApiDeps } from "./api-watch.ts";
import type { WorkApiDeps } from "./api-work.ts";
import type { BugFiling } from "./bug-filing.ts";
import type { CardActions } from "./card-actions.ts";
import type { ChatManager } from "./chat-manager.ts";
import type { CopyActions } from "./copy-actions.ts";
import type { DraftActions } from "./draft-actions.ts";
import type { DraftReview } from "./draft-review.ts";
import type { FeatureStart } from "./feature-start.ts";
import type { KnowledgeInbox } from "./knowledge-inbox.ts";
import type { OutsideMerges } from "./outside-merges.ts";
import type { StorySpawn } from "./story-spawn.ts";
import type { MarkDone } from "./mark-done.ts";
import type { StoryAcceptance } from "./story-acceptance.ts";
import type { StoryMerge } from "./story-merge.ts";
import type { StoryAbandon } from "./story-abandon.ts";
import type { StoryHold } from "./story-hold.ts";
import type { ChangesApiDeps } from "./api-changes.ts";
import type { CheckSettings } from "./check-settings.ts";
import type { WorkChecks } from "./work-checks.ts";
import type { StoryPrs } from "./story-prs.ts";
import type { StoryStop } from "./story-stop.ts";
import type { Git } from "./git.ts";
import type { RoleRegistry } from "./role-registry.ts";
import type { RoleWatches } from "./role-watch.ts";
import type { WorkWatches } from "./work-watch.ts";
export interface ApiDeps {
  git: Git;
  allowed: AllowedProjects;
  watches: WorkWatches;
  copies: CopyActions;
  cards: CardActions;
  drafts: DraftActions;
  review: DraftReview;
  starts: FeatureStart;
  spawns: StorySpawn;
  stops: StoryStop;
  acceptance: StoryAcceptance;
  /** Merges stories into their features (STORY-12). Without it `story.merge` is refused. */
  merges?: Pick<StoryMerge, "merge">;
  /** Abandons stories (STORY-58). Without it `story.abandonCheck` and `story.abandon` are refused. */
  abandons?: Pick<StoryAbandon, "check" | "abandon">;
  /** Holds stories back from auto-merge (STORY-61). Without it `story.hold` is refused. */
  holds?: Pick<StoryHold, "hold">;
  /** Marks stories done that can't be Verified (BUG-133), and offers it on their cards. Without it `story.markDone` is refused. */
  markDone?: Pick<MarkDone, "mark" | "decorate">;
  /** Accepts and merges features (STORY-14). Without it the `feature.*` ending methods are refused. */
  features?: FeatureApiDeps["features"] & WorkApiDeps["features"];
  /** Asks for changes on features before Approve (STORY-71). Without it `feature.askChanges` is refused. */
  changes?: FeatureApiDeps["changes"];
  /** Files bugs from Work's New bug (STORY-13). Without it `bug.propose` and `bug.file` are refused. */
  bugs?: Pick<BugFiling, "propose" | "file">;
  /** Why a story's session takes no message from the user now: it is merging or being abandoned. */
  busy?: (dir: string, id: string) => string | null;
  /** Why it takes none any more: it is merged or cancelled (STORY-101). */
  ended?: (dir: string, id: string) => Promise<string | null>;
  checks: Pick<WorkChecks, "checksFor" | "rerun" | "focus">;
  checkSettings: CheckSettings;
  prs: Pick<StoryPrs, "prState" | "decorate" | "createPr" | "focus">;
  chats: ChatManager;
  roles: RoleRegistry;
  roleWatches: RoleWatches;
  /** Takes back what an agent logged; without it there is nothing to take back. */
  agents?: Pick<AgentBridge, "undo" | "browserTools">;
  needs?: ChatApiDeps["needs"];
  /** The features ready to test, for the Inbox; New chat's roles; and "Write scenarios again" (STORY-93). */
  uat?: ChatApiDeps["uat"] & FeatureApiDeps["uat"];
  /** The finished work's knowledge to review in the Inbox, and its Approve and Dismiss (STORY-99). */
  knowledge?: ChatApiDeps["knowledge"] & Pick<KnowledgeInbox, "approve" | "dismiss">;
  /** What merges outside Featra left to say in the Inbox, and its Dismiss (BUG-94). */
  outside?: ChatApiDeps["outside"] & Pick<OutsideMerges, "dismiss" | "focus">;
  /** Reads the images a message is sent with (STORY-76). */
  images?: ChatApiDeps["images"];
  /** Reads a sent screenshot for the thread (STORY-76). */
  image?: ChatApiDeps["image"];
  /** Reads the files a message is sent with (STORY-84). */
  files?: ChatApiDeps["files"];
  /** What each story of a feature changed, for its review screen (STORY-69). */
  diffs?: WatchApiDeps["diffs"];
  /** What a chat's folder changed, for the Changes pane (STORY-26). Without it `changes.*` is refused. */
  folders?: ChangesApiDeps["folders"];
  /** Evidence files read back to show next to their criteria (STORY-72). */
  evidence?: EvidenceApiDeps["evidence"];
  /** The project's proof (STORY-25): its settings, Preview, and the notes and Preview a card shows. */
  proof?: ProofApiDeps["proof"] & { capture: WatchApiDeps["proof"]; design?: WatchApiDeps["design"] };
}

/** The socket a request came in on: how a watch pushes to it and ends with it. */
export interface Connection {
  push: <E extends PushEvent>(event: E, watch: number, data: ServerPushes[E]) => void;
  /** Keeps `stop` until `unwatch(id)` or the socket closes, which calls it. */
  keep: (id: number, stop: () => void) => void;
  /** Stops and forgets the watch `id`; false when there is none. */
  unwatch: (id: number) => boolean;
}

/**
 * Answers one request with that method's result (see `ServerMethods`). Params come from the socket and are checked
 * here; a refused request throws an ApiError. `id` is the request's id, which names a watch.
 */
export type Api = (
  method: ServerMethod,
  params: unknown,
  id: number,
  connection: Connection,
) => Promise<ServerMethods[ServerMethod]["result"]>;
