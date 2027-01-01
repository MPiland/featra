import { errorMessage } from "@featra/work-format";
import { createApi } from "./api.ts";
import { createCardActions } from "./card-actions.ts";
import { createCardReport } from "./card-report.ts";
import { createKnowledgeHandIn } from "./knowledge-hand-in.ts";
import { createKnowledgeInbox } from "./knowledge-inbox.ts";
import { createDesignReviews } from "./design-reviews.ts";
import { createCardLane } from "./card-lane.ts";
import { createCheckSettings } from "./check-settings.ts";
import { onLeftUncommitted } from "./checkout-files.ts";
import { createWorkChecks } from "./work-checks.ts";
import { createFeatureEnd } from "./feature-end.ts";
import { createFeatureReverts } from "./feature-reverted.ts";
import { createMergeGit } from "./merge-git.ts";
import { createUatAnnotations } from "./uat-annotations.ts";
import { createUat } from "./uat-service.ts";
import { createStoryPrs } from "./story-prs.ts";
import { systemTimers } from "./inbox.ts";
import { createChatManager } from "./chat-manager.ts";
import { fileChatStore, memoryChatStore } from "./chat-store.ts";
import { locateClaude } from "./claude-locate.ts";
import { createClaudeProvider } from "./claude-provider.ts";
import { loadAgentQuery } from "./claude-sdk.ts";
import { createDraftActions } from "./draft-actions.ts";
import { createDraftReview } from "./draft-review.ts";
import { createFeatureStart } from "./feature-start.ts";
import { createFeatureChanges } from "./feature-changes.ts";
import { createServiceReads } from "./services-reads.ts";
import { createStorySpawn } from "./story-spawn.ts";
import { createStoryAcceptance } from "./story-acceptance.ts";
import { createProofServices } from "./proof-services.ts";
import { createStoryEndServices } from "./story-end-services.ts";
import { createStoryEnding } from "./story-ending.ts";
import { createBugFiling } from "./bug-filing.ts";
import { createStoryStop } from "./story-stop.ts";
import { createCopyActions } from "./copy-actions.ts";
import { createEvidenceFiles } from "./evidence-files.ts";
import { readFiles } from "./chat-files.ts";
import { readableAttachments, readAttachments, readImage } from "./chat-images.ts";
import { createGit } from "./git.ts";
import { createOutsideMerges } from "./outside-merges.ts";
import { createProjectNeeds } from "./project-needs.ts";
import { createStoryHold } from "./story-hold.ts";
import { readAgentTools, readAppAutoMerge, readMaxStoryAgents } from "./mcp-enabled.ts";
import { createMarkDone } from "./mark-done.ts";
import { createServiceAgents } from "./services-agents.ts";
import { createRepoGit } from "./repo-git.ts";
import { nodeRoleFs } from "./role-fs.ts";
import { createServiceRoles } from "./services-roles.ts";
import { createWorkWatches } from "./work-watch.ts";
import { createScanner } from "./work-scan.ts";
import type { ServiceOptions, Services } from "./services-options.ts";
import { createSettingsChanges } from "./settings-changes.ts";
import { createClosing } from "./services-close.ts";

export type { ServiceOptions, Services };

/** The API with everything behind it, wired as the server process runs it. `close` ends watches and indexes. */
export function createServices({
  allowed,
  log,
  now = () => new Date(),
  gitCommand,
  repoGit = createRepoGit(gitCommand),
  claude = { loadQuery: () => loadAgentQuery(), locate: () => locateClaude() },
  dataDir,
  chatStore,
  roleFs = nodeRoleFs({}, null, null),
  roleWatchFolder,
  mcpEntry,
  mcpExecPath,
  logs,
  handIns: handInDisk,
  interruptMs,
  markMs,
  ghCommand,
  ghTimeoutMs,
  checkTimeoutMs,
  checkTimers,
  prTimers = systemTimers(),
  capturePage,
  driveBrowser,
  browserOff,
  browserOn,
  browserDone,
  devServers,
}: ServiceOptions): Services {
  // A scan's config carries the auto-merge setting in effect, the app default included, for Hold (STORY-61).
  const appAutoMerge = readAppAutoMerge(dataDir);
  const { closing, closeAll } = createClosing(onLeftUncommitted(log));
  // The one judge of what the base reverted (BUG-124), for the scan and the feature end.
  const reverts = createFeatureReverts(createMergeGit(gitCommand), log);
  const scanner = createScanner(repoGit, { appAutoMerge, log, reverts });
  const watches = createWorkWatches(scanner, log);
  // One lane for every card write: a draft that allocates IDs and a card edit never interleave (ADR 0002).
  const lane = createCardLane();
  // How the services that reach GitHub run git and `gh`.
  const gh = { gitCommand, ghCommand, ghTimeoutMs, ended: closing };
  // The scan after a write: null when it fails, which is logged, as what was written stands (BUG-115).
  const rescan = (dir: string) =>
    watches.scan(dir).catch((err: unknown) => {
      log(`The project couldn't be read again: ${errorMessage(err)}`);
      return null;
    });
  // What most card services take: the scan they decide on, which throws why the project can't be read, the one after a
  // write, the clock and the card lane.
  const at = { read: watches.read, scan: rescan, now, lane };
  const copies = createCopyActions({ ...at, git: repoGit, scan: watches.scan, log });
  const cards = createCardActions({
    ...at,
    log,
    gitCommand,
    checks: (dir, id) => checks.checksFor(dir, id) ?? features.checksFor(dir, id),
    prState: (dir, id) => prs.prState(dir, id) ?? features.prState(dir, id),
  });
  const checkSettings = createCheckSettings({ scan: watches.scan, now, dataDir, log, ...gh });
  // What the services that watch open projects' stories and features share.
  const watched = {
    scan: watches.scan,
    read: watches.read,
    observe: watches.observe,
    allowed,
    settings: checkSettings,
    now,
    lane,
    log,
    gitCommand,
  };
  const checks = createWorkChecks({ ...watched, ...gh, timers: prTimers, timeoutMs: checkTimeoutMs, checkTimers });
  // The stories being merged or abandoned: no PR of theirs opens meanwhile, and each one's dev server stops first.
  const ending = createStoryEnding((dir, id) => proof.servers.stop(dir, id));
  const onMerged = (...pr: Parameters<typeof merges.merged>) => merges.merged(...pr);
  const prs = createStoryPrs({ ...watched, timers: prTimers, ...gh, ending, onMerged });
  const { roles, roleWatches, knowledge, chatRoles } = createServiceRoles({ roleFs, log, roleWatchFolder, dataDir });
  const store = chatStore ?? (dataDir ? fileChatStore(dataDir) : memoryChatStore());
  // Every agent reads the attachments folder (STORY-84), so it is there before any agent starts with it.
  const attachments = readableAttachments(dataDir, log);
  // The bridge needs the chats and the chats need the bridge to give each agent the MCP, so the manager reaches it late.
  const chats = createChatManager({
    providers: [createClaudeProvider(claude)],
    roles: chatRoles,
    log,
    store,
    storyLimit: readMaxStoryAgents(dataDir),
    mcp: { attach: (chat) => agents.attach(chat), release: (chat) => agents.release(chat) },
    readable: [attachments],
  });
  // The project's proof: its dev servers, the screenshots a move to review attaches, the proof question (STORY-25).
  const proof = createProofServices({
    ...at,
    scan: watches.scan,
    chats,
    log,
    dataDir,
    capture: capturePage,
    devServers,
    gitCommand,
  });
  const starts = createFeatureStart({ ...at, scan: watches.scan, gitCommand, log });
  const spawns = createStorySpawn({ scan: watches.read, now, lane, chats, gitCommand, knowledge, log });
  const outside = createOutsideMerges(watched);
  const ends = createStoryEndServices({
    ...at,
    observe: watches.observe,
    fresh: watches.fresh,
    allowed,
    log,
    dataDir,
    settings: checkSettings,
    chats,
    checkedHead: (dir, id, stored) => checks.settledHead(dir, id, stored),
    prComing: prs.prComing,
    prOpening: prs.prOpening,
    stopOpening: prs.stopOpening,
    onGithubMerge: (dir) => prs.refresh(dir),
    outside,
    gh,
    timers: prTimers,
    ending,
  });
  const { busy, merges, autoMerges, abandons } = ends;
  const stops = createStoryStop({ ...at, chats, busy, stopping: ending.stopping, interruptMs, markMs });
  const holds = createStoryHold(at);
  const markDone = createMarkDone({ ...at, ...gh, settings: checkSettings, checks, prs, repush: watches.repush, log });
  // Accept writes the knowledge changes kept, on the story's branch, and pushes it to its PR (STORY-98).
  const { pushAgain, headOf: prHead } = prs;
  const acceptance = createStoryAcceptance({ ...at, chats, busy, gitCommand, pushAgain, prHead });
  const features = createFeatureEnd({
    ...watched,
    ...at,
    chats,
    outside,
    reverts,
    timers: prTimers,
    ...gh,
    checkTimeoutMs,
    checkTimers,
  });
  // A finished feature waits at UAT and a Tester writes its scenarios, with UAT on (STORY-93).
  const bugs = createBugFiling({ ...at, scan: watches.scan, gitCommand });
  // Its failures go back to the Dev Lead, as reopened stories or bugs under it (STORY-95).
  // What the user annotates in a run's preview goes with them, with the screenshots the Dev Lead takes (STORY-96).
  const shots = createUatAnnotations({ dataDir, takes: (chat) => chats.imageLimits(chat) });
  const uat = createUat({ ...watched, chats, bugs, tools: readAgentTools(dataDir), gitCommand, shots });
  const knowledgeInbox = createKnowledgeInbox(watched);
  const drafts = createDraftActions({ scan: watches.read, now, lane, chats });
  // "Not yet" on a feature's review screen and the Dev Lead's reply to it (STORY-71).
  const changes = createFeatureChanges({ ...at, chats, gitCommand });
  // The Dev Lead's design review of a story's screenshots (STORY-73).
  const design = createDesignReviews({ ...at, chats, busy, gitCommand });
  const leads = (dir: string, story: string) =>
    chats.list(dir).flatMap((c) => (c.story?.id === story && c.story.parent ? [c.story.parent] : []));
  const reports = createCardReport({ ...at, leads, proof: proof.capture, review: design });
  // What a story's session learned, handed in when it finishes (STORY-97).
  const handIns = createKnowledgeHandIn({ ...handInDisk, ...at, leads, knowledge, gitCommand });
  const agents = createServiceAgents({
    scan: watches.scan,
    read: watches.read,
    lane,
    now,
    log,
    chats,
    gitCommand,
    dataDir,
    mcpEntry,
    mcpExecPath,
    logs,
    driveBrowser,
    browserOff,
    browserOn,
    browserDone,
    ownHosts: (dir) => proof.servers.hosts(dir),
    starts,
    spawns,
    reports,
    handIns,
    checkSettings,
    changes,
    busy,
    bugs,
    merge: merges.merge,
    proofQuestion: proof.question,
    scenarios: uat,
  });
  // A project the user closed takes its chats with it.
  const stopClosing = allowed.onChange(() => {
    chats.closeProjects(allowed.has);
    roleWatches.closeProjects(allowed.has);
    proof.servers.keepProjects(allowed.dirs());
    // Feature preview checkouts a quit left behind go when their project opens (STORY-74).
    proof.browser.sweep(allowed.dirs());
  });
  // What every open project needs from the user, for the project switcher (STORY-66) and the taskbar and Dock badge
  // (STORY-67); started by the first watch.
  const needs = createProjectNeeds({ allowed, watches, chats, log });
  // What git says changed: a feature's stories for its review screen, and a chat's folder for the Changes pane.
  const reads = createServiceReads({ watches, allowed, chats, timers: prTimers, log, gitCommand });
  const api = createApi({
    git: createGit(gitCommand),
    allowed,
    watches,
    copies,
    cards,
    drafts,
    review: createDraftReview({ ...at, scan: watches.scan, gitCommand, log }),
    starts,
    spawns,
    stops,
    acceptance,
    merges,
    abandons,
    holds,
    markDone,
    features,
    changes,
    bugs,
    busy,
    checks,
    checkSettings,
    prs,
    chats,
    roles,
    roleWatches,
    agents,
    needs: async (listener) => needs.watch(listener),
    uat,
    knowledge: knowledgeInbox,
    outside,
    images: (paths, takes) => readAttachments(dataDir, paths, takes),
    image: (path) => readImage(dataDir, path),
    files: (paths, rules, takes) => readFiles(dataDir, paths, rules, takes),
    ...reads,
    evidence: createEvidenceFiles({ scan: watches.shown, gitCommand, dataDir, log }),
    proof: { settings: proof.settings, capture: proof.capture, design, browser: proof.browser },
  });
  // Saved settings that change a project's auto-merge setting in effect rescan it and re-check auto-merge (STORY-61).
  const settingsChanges = createSettingsChanges({
    appAutoMerge,
    dirs: () => allowed.dirs(),
    scan: watches.scan,
    recheck: () => autoMerges.recheck(),
    log,
  });
  return {
    api,
    agents,
    needs,
    settingsChanged: () => {
      settingsChanges.saved();
      // A project that follows the app default for browser tools may have them on or off now (STORY-40).
      void agents.settingsSaved();
    },
    devServers: proof.servers,
    close: () =>
      closeAll({
        stopListening: stopClosing,
        proof,
        checks,
        markDone,
        followers: [prs, features, uat, knowledgeInbox, outside, autoMerges, reads.diffs, reads.folders],
        needs,
        settingsChanges,
        chats,
        watches,
        roleWatches,
        scanner,
      }),
  };
}
