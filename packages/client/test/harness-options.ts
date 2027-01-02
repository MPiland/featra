/** What a test can ask of the fake host (harness.tsx): each option stands for something the platform or the server would answer. */
import type {
  Card,
  CardChecks,
  CardPr,
  ChecksView,
  DiffStat,
  FeatureMergeState,
  NeedsList,
  ProofView,
  UatMergeRead,
} from "@featra/work-format";
import type { CopyActionResult } from "@featra/work-format/protocol";
import type { WorkList } from "@featra/work-format/work-list";
import type {
  CloseToTraySupport,
  ProjectRef,
  ProjectSetup,
  SetupItemId,
  UpdateCheck,
  UpdateState,
  WorkOverrides,
} from "../src/bridge.ts";
import type { CardBridge } from "../src/card-pane.ts";
import type { ServerClient } from "../src/server-client.ts";
import type { UatBridge } from "../src/uat.ts";
import type { UatLead } from "./card-server-uat.ts";
import type { BrowserBridge } from "../src/browser.ts";
import type { BugProposal, FiledBug } from "../src/bugs.ts";
import type { BugPlacements } from "@featra/work-format/bug-copy";
import type { EvidenceFile } from "@featra/work-format/evidence-link";
import type { CardProof, ReviewAnswers } from "./card-server.ts";
import type { ChatHost } from "./chat-server.ts";
import type { RolesHost } from "./roles-server.ts";

/** A proposal the fake server gives: the places, or the server's refusal. */
type BugAnswer = BugPlacements | Extract<BugProposal, { ok: false }>;

export interface HostOptions extends ChatHost, RolesHost {
  /** The OS whose dictation the host offers the mic (STORY-85), by the product's own rule. Default: none (Linux). */
  dictateOn?: string;
  /** What the card server answers to Send back. Default: sent and recorded. */
  sendBack?: CardBridge["sendBack"];
  /** What the card server answers to Approve and Reject. Default: it changes the cards as the server does. */
  review?: ReviewAnswers;
  /** Whether Start queues the story's session instead of starting it, as a project at its limit does. Default: starts. */
  queueStories?: boolean;
  closeToTray?: CloseToTraySupport;
  /** Whether this Featra checks for updates (STORY-90). Default: yes, in a desktop window. */
  checksForUpdates?: boolean;
  /** The current project, or null for none. Default: PROJECT. */
  project?: ProjectRef | null;
  /** Every known project. Default: the current one only. */
  projects?: ProjectRef[];
  /** Folders the folder dialog returns, in turn; then it is cancelled. */
  folderPicks?: string[];
  /** What the host answers to a switch, an open or a create, by folder: a refusal such as a folder that is gone. */
  refusals?: Record<string, string>;
  /** What each project's config file overrides, by folder. */
  projectFiles?: Record<string, WorkOverrides>;
  /** A project whose config file can't be read: its error. */
  brokenProjects?: Record<string, string>;
  /**
   * Every settings write fails with this reason, as a disk that still refuses the save after the store's retries does
   * (BUG-32): the host answers with what is stored and why. Mutable: a test deletes it to let writes through.
   */
  failedSaves?: string;
  /** Every settings write throws instead of answering: the IPC call, or the host applying it, failed (BUG-32). */
  throwingSaves?: boolean;
  /** App-settings saves wait until `answerAppSave(n)`, each on its own, and only then pass or fail (BUG-32). */
  slowAppSaves?: boolean;
  /** Config-file writes wait until `releaseWrites()` (or each its `answerProjectWrite(n)`): a slow disk or IPC round trip. */
  slowProjectWrites?: boolean;
  /** Each folder's setup as the server would find it on disk. Default: set up ("ready"). */
  setup?: Record<string, ProjectSetup>;
  /** Setup items already in each folder, as the server would find them. Default: none. */
  existing?: Record<string, SetupItemId[]>;
  /** Folders the server can't check for setup: its error. */
  planFailures?: Record<string, string>;
  /** Folders where the server's setup fails: its error. */
  initFailures?: Record<string, string>;
  /** What the server's setup reports it created and kept, by folder. Default: it created config.yaml only. */
  initResults?: Record<string, { created: string[]; kept: string[] }>;
  /** Each folder's Work list as the server would send it. Default: empty. */
  work?: Record<string, WorkList>;
  /** Folders whose watch can't reach the server: the error it reports first, with no list. `pushWork` sends one later. */
  workUnreachable?: Record<string, string>;
  /** What apply and discard answer. Default: ok. */
  copyResult?: CopyActionResult;
  /**
   * What the server proposes for a bug, by suspected cause ("" for none): one answer, or each in turn and then the last
   * again. Default: only the project bug list.
   */
  bugPlacements?: Record<string, BugAnswer | BugAnswer[]>;
  /** What filing a bug answers: one answer, or each in turn and then the last again. Default: filed as BUG-1. */
  filedBug?: FiledBug | FiledBug[];
  /**
   * Each folder's cards, owned by main and checked out: the Work list and the card pane are built from them by
   * work-format, and the pane's edits change them. Overrides `work` for that folder.
   */
  cards?: Record<string, Card[]>;
  /** What the server's checks say about a story's card, by story id: absent where CI runs them (STORY-56). */
  cardChecks?: Record<string, CardChecks>;
  /** What the server adds to a story's card from the project's proof, by story id (STORY-25). */
  cardProof?: Record<string, CardProof>;
  /**
   * What the server answers when a Browser pane starts its dev server (STORY-74): its URL, that dependencies install
   * first, or why not; the default serves localhost:5173.
   */
  browserStart?: BrowserBridge["start"];
  /** What the server knows of a story's PR, by story id: its last read state, Create PR, opening (STORY-11). */
  cardPrs?: Record<string, CardPr>;
  /** Whether an accepted feature can merge to main now, and why not, by feature id (STORY-14). */
  cardMerges?: Record<string, FeatureMergeState>;
  /**
   * What the server last read of a feature's merge, by id, once every UAT scenario passed (STORY-94): the Work list and
   * the card say from it that its checks failed, why a merge failed, or that it merged. Mutable: a test changes it, then
   * pushes a card.
   */
  uatReads?: Record<string, UatMergeRead>;
  /** What the server answers to a UAT run's Pass or Fail. Default: it saves it on the card as the server does. */
  uatResult?: UatBridge["uatResult"];
  /**
   * What the feature's Dev Lead chat does with what a UAT run sends it (STORY-95): `refuses` it with why, as a busy
   * chat does, or takes it while the card doesn't record it (`unrecorded`). Default: it takes it. Mutable.
   */
  uatLead?: UatLead;
  /** Cards on their feature's branch that no checkout has (STORY-98): read-only, a bug's Accept commits there. */
  away?: string[];
  /** Cards whose worktree's folder is missing (BUG-157): only shown, from its last commit. Mutable, as `uatReads`. */
  lost?: string[];
  /** What is missing of theirs: the folder itself (the default), or the files in it. */
  lostAs?: "folder" | "files";
  /** The project's design review of screenshots, on or off (BUG-136). Default: as its proof has it, off. */
  designReview?: boolean;
  /** The project has a dev server Featra can start (STORY-96): a UAT run shows its preview. Default: none. */
  preview?: boolean;
  /** What git says each story, bug or feature changed, by id, on the review screen (STORY-69). Default: unknown. */
  reviewDiffs?: Record<string, DiffStat>;
  /**
   * What "Not yet" answers when the server refuses it, as the server words it (STORY-71): no Dev Lead chat, a busy one.
   * Default: sent and logged in the feature's history.
   */
  askChangesRefusal?: string;
  /** The evidence files the server reads, by the path a criterion links (STORY-72). Default: none, so each is missing. */
  evidence?: Record<string, EvidenceFile>;

  /** Each folder's Checks section as the server answers it; the user's saves change it. */
  checks?: Record<string, ChecksView>;
  /** Each folder's Proof section as the server answers it (STORY-25); the user's saves change it. */
  proofs?: Record<string, ProofView>;
  /** The server's socket under the real checks bridge (serverChecks), in place of the fake sections (BUG-29). */
  checksServer?: ServerClient;
  /** What each open project needs from the user, as the server first counts it (STORY-66). Default: nothing. */
  needs?: NeedsList;
  /** The update main reports at startup (STORY-89). Default: none; `pushUpdate` changes it. */
  update?: UpdateState;
  /** How a check stands as Help > Check for Updates asks for it (STORY-90). Default: checking; `pushCheck` changes it. */
  updateCheck?: UpdateCheck;
}
