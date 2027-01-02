import {
  assertNever,
  cardUpdateParams,
  sendBackParams,
  storySendBackParams,
  checksSetParams,
  isRecord,
  starter,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { apiGuards, chatGuard } from "./api-guards.ts";
import type { Api, ApiDeps } from "./api-types.ts";
import { createChangesApi } from "./api-changes.ts";
import { createChatApi } from "./api-chat.ts";
import { knowledgeCall } from "./api-inbox.ts";
import { createBugApi } from "./api-bugs.ts";
import { createEvidenceApi } from "./api-evidence.ts";
import { createProofApi } from "./api-proof.ts";
import { createStoryEndApi } from "./api-story-end.ts";
import { createFeatureApi } from "./api-feature.ts";
import { createProjectApi } from "./api-project.ts";
import { createRoleApi } from "./api-roles.ts";
import { createWatchApi } from "./api-watch.ts";
import { createWorkApi } from "./api-work.ts";
import { ChatError } from "./chat-manager.ts";

export { ApiError };
export type { Api, ApiDeps, Connection } from "./api-types.ts";
export function createApi({
  git,
  allowed,
  watches,
  copies,
  cards,
  drafts,
  review,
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
  ended,
  checks,
  checkSettings,
  prs,
  chats,
  roles,
  roleWatches,
  agents,
  needs,
  uat,
  knowledge,
  diffs,
  folders,
  evidence,
  proof,
  images,
  image,
  files,
  outside,
}: ApiDeps): Api {
  const { allow, project, card } = apiGuards(allowed);
  const workApi = createWorkApi({ watches, allowed, copies, prs, features, allow, project });
  const projectApi = createProjectApi({ git, allow, project });
  const roleApi = createRoleApi({ roles, roleWatches, allowed, allow, project });
  const storyEnd = createStoryEndApi({ merges, abandons, holds, markDone, allow });
  const bugApi = createBugApi({ bugs, allow });
  const featureApi = createFeatureApi({ features, changes, uat, card });
  const evidenceApi = createEvidenceApi({ evidence, allow });
  const proofApi = createProofApi({ proof, allow });
  const watchApi = createWatchApi({
    watches,
    allowed,
    checks,
    prs,
    features,
    diffs,
    card,
    proof: proof?.capture,
    design: proof?.design,
    markDone,
  });
  const changesApi = createChangesApi({ folders, allowed, chat: chatGuard(chats, allow) });
  const chatApi = createChatApi({
    chats,
    roles,
    allowed,
    agents,
    allow,
    project,
    needs,
    uat,
    knowledge,
    outside,
    ...(busy ? { busy } : {}),
    ...(ended ? { ended } : {}),
    ...(images ? { images } : {}),
    ...(image ? { image } : {}),
    ...(files ? { files } : {}),
  });

  const answer: Api = async (method, params, id, connection) => {
    switch (method) {
      case "project.setupStatus":
      case "project.gitInit":
      case "project.init":
      case "project.setupPlan":
      case "project.setup":
        return projectApi(method, params);
      case "work.watch":
      case "work.unwatch":
      case "work.applyCopy":
      case "work.discardCopy":
        return workApi(method, params, id, connection);
      case "card.watch":
      case "review.watch":
        return watchApi(method, params, id, connection);
      case "changes.watch":
      case "changes.file":
        return changesApi(method, params, id, connection);

      case "card.update": {
        const p = cardUpdateParams(params);
        if (!p) throw new ApiError("Expected { dir, id, edit }.");
        return cards.update(allow(p.dir), p.id, p.edit);
      }
      case "evidence.read":
      case "evidence.open":
        return evidenceApi(method, params);
      case "draft.sendBack": {
        const p = sendBackParams(params);
        if (!p) throw new ApiError("Expected { dir, id, reason }.");
        return drafts.sendBack(allow(p.dir), p.id, p.reason);
      }
      case "draft.approve":
      case "draft.reject":
        return method === "draft.approve" ? review.approve(...card(params)) : review.reject(...card(params));
      case "feature.start":
        return starts.start(...card(params), starter(null));
      case "story.start":
        return spawns.start(...card(params));
      case "story.stop":
      case "story.resume":
        return method === "story.stop" ? stops.stop(...card(params)) : stops.resume(...card(params));
      case "story.accept":
        return acceptance.accept(...card(params), isRecord(params) ? params.review : undefined);
      case "knowledge.approve":
      case "knowledge.dismiss":
        return knowledgeCall(knowledge, method, card(params), isRecord(params) ? params.review : undefined);
      case "outside.dismiss": {
        if (!outside) throw new ApiError("This isn't available.");
        return outside.dismiss(...card(params));
      }
      case "story.merge":
      case "story.markDone":
      case "story.hold":
      case "story.abandonCheck":
      case "story.abandon":
        return storyEnd(method, params);
      case "bug.propose":
      case "bug.file":
        return bugApi(method, params);
      case "feature.approve":
      case "feature.createPr":
      case "feature.rerunChecks":
      case "feature.merge":
      case "feature.askChanges":
      case "feature.dismissChanges":
      case "feature.writeScenarios":
      case "feature.uatResult":
      case "feature.uatSend":
      case "feature.uatFeedback":
        return featureApi(method, params);
      case "story.rerunChecks":
        return checks.rerun(...card(params));
      case "story.createPr":
        return prs.createPr(...card(params));
      case "prs.refresh":
        prs.focus();
        checks.focus();
        features?.focus();
        outside?.focus();
        return null;
      case "proof.load":
      case "proof.set":
      case "preview.start":
      case "browser.start":
      case "browser.stop":
      case "story.clearDesignReview":
        return proofApi(method, params, id, connection);
      case "checks.load":
        return checkSettings.load(project(params));
      case "checks.set": {
        const p = checksSetParams(params);
        if (!p) throw new ApiError("Expected { dir, patch }.");
        return checkSettings.set(allow(p.dir), p.patch);
      }
      case "story.sendBack": {
        const p = storySendBackParams(params);
        if (!p) throw new ApiError("Expected { dir, id, reason }.");
        return acceptance.sendBack(allow(p.dir), p.id, p.reason, p.addCriterion);
      }
      case "roles.watch":
      case "roles.edit":
        return roleApi(method, params, id, connection);
      case "chat.roles":
      case "chat.start":
      case "chat.watch":
      case "chat.controls":
      case "chat.configure":
      case "chat.send":
      case "chat.image":
      case "chat.stop":
      case "chat.archive":
      case "chat.approve":
      case "chat.answer":
      case "chat.undoLog":
      case "chat.browserTools":
      case "chat.list":
      case "chat.working":
      case "inbox.watch":
      case "inbox.asked":
      case "needs.watch":
        return chatApi(method, params, id, connection);
      default:
        return assertNever(method);
    }
  };
  // The session manager's refusals are the user's to read, like the API's own.
  return (method, params, id, connection) =>
    answer(method, params, id, connection).catch((err: unknown) => {
      throw err instanceof ChatError ? new ApiError(err.message) : err;
    });
}
