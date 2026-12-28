/**
 * The agents' Featra tools (ADR 0010, ADR 0019): the MCP bridge, wired to the services its tools reach. Those only its
 * tools use are made here; the rest come from the services.
 */
import { createActionRequest } from "./action-request.ts";
import { createAgentBridge, type AgentBridge, type AgentBridgeDeps } from "./agent-bridge.ts";
import { createBrowserAgent } from "./browser-agent.ts";
import { createBugRequest, type BugRequestDeps } from "./bug-request.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { createDraftWriter } from "./draft-writer.ts";
import { createFeatureSummary } from "./feature-summary.ts";
import { createLogWriter } from "./log-writer.ts";
import { readBrowserTools, readKnowledge, readMcpEnabled } from "./mcp-enabled.ts";
import { createMergeRequest, type MergeRequestDeps } from "./merge-request.ts";
import type { ServiceOptions } from "./services-options.ts";
import { createStoryMessage, type StoryMessageDeps } from "./story-message.ts";

export interface ServiceAgentsDeps
  extends
    Pick<
      ServiceOptions,
      | "dataDir"
      | "gitCommand"
      | "mcpEntry"
      | "mcpExecPath"
      | "logs"
      | "driveBrowser"
      | "browserOff"
      | "browserOn"
      | "browserDone"
    >,
    Pick<
      AgentBridgeDeps,
      "starts" | "spawns" | "reports" | "handIns" | "checkSettings" | "changes" | "proofQuestion" | "scenarios"
    > {
  scan: StoryMessageDeps["scan"];
  /** `scan`, which throws why the project can't be read (BUG-111). */
  read: MergeRequestDeps["scan"];
  lane: CardLane;
  now: () => Date;
  log: (message: string) => void;
  chats: ChatManager;
  busy: StoryMessageDeps["busy"];
  merge: MergeRequestDeps["merge"];
  bugs: BugRequestDeps["bugs"];
  /** The hosts of the dev servers Featra runs for a project now: its agents open them unasked (STORY-40). */
  ownHosts: (dir: string) => string[];
}

export function createServiceAgents(deps: ServiceAgentsDeps): AgentBridge {
  const { scan, read, lane, now, log, chats, gitCommand, dataDir } = deps;
  const browser = createBrowserAgent({
    chats,
    projectOn: readBrowserTools(dataDir),
    drive: deps.driveBrowser,
    off: deps.browserOff,
    on: deps.browserOn,
    done: deps.browserDone,
    own: deps.ownHosts,
    dataDir,
  });
  return createAgentBridge({
    entry: deps.mcpEntry ?? null,
    execPath: deps.mcpExecPath,
    enabled: readMcpEnabled(dataDir),
    knowledge: readKnowledge(dataDir),
    log,
    chats,
    writer: createLogWriter({ now, ...deps.logs }),
    drafts: createDraftWriter({ scan, read, now, lane }),
    starts: deps.starts,
    spawns: deps.spawns,
    reports: deps.reports,
    handIns: deps.handIns,
    messages: createStoryMessage({ scan: read, chats, busy: deps.busy }),
    checkSettings: deps.checkSettings,
    merges: createMergeRequest({ scan: read, chats, merge: deps.merge, log }),
    bugs: createBugRequest({ chats, bugs: deps.bugs, log }),
    summaries: createFeatureSummary({ scan, read, lane, now, chats, gitCommand }),
    changes: deps.changes,
    actions: createActionRequest({ chats }),
    proofQuestion: deps.proofQuestion,
    browser,
    scenarios: deps.scenarios,
  });
}
