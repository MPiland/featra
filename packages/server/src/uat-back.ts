/**
 * A failure goes back (STORY-95, ADR 0064). A UAT run's failures go to the feature's Dev Lead chat in one message, once
 * the run is over or the user stops it at a failure, and the feature's UAT is then `sent` (send-then-record.ts: the
 * chat has to take the message first). The Dev Lead puts each one somewhere with `route_failure`: the story it belongs
 * to is reopened, or a bug is filed under the feature (bug-filing.ts, in its own turn of the card lane); the scenario
 * says where it went. Once the fixes are done the feature waits at UAT again and its Tester picks the follow-up run with
 * `mark_affected` (uat-service.ts starts it). Feedback that isn't a failure goes to the Dev Lead the same way, is kept
 * on the card, and the Dev Lead says with `route_feedback` whether it became a draft card or a roadmap entry.
 *
 * Every write here is on the feature's branch, where the feature and its stories' cards are, and committed there where
 * it is checked out too (feature-look's `commitFeature`), as the run's results are.
 */
import {
  atUat,
  CHANGES_REFUSALS,
  draftAuthor,
  failureBug,
  failuresMessage,
  failureToRoute,
  feedbackMessage,
  feedbackOf,
  feedbackRefusal,
  FEEDBACK_MESSAGES,
  followUpSize,
  reopenedStory,
  reopenRefusal,
  ROADMAP,
  runFailed,
  runFailures,
  scenariosOf,
  serializeCard,
  TESTER_ROLE,
  toIso,
  UAT_BACK_MESSAGES,
  UAT_MESSAGES,
  uatStatusOf,
  withFailureRouted,
  withFeedback,
  withFeedbackRouted,
  withFollowUp,
  withSent,
  type Card,
  type MarkAffectedInput,
  type RouteFailureInput,
  type RouteFeedbackInput,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { BugFiling } from "./bug-filing.ts";
import { ownedIn } from "./card-actions.ts";
import type { CardLane } from "./card-lane.ts";
import type { ChatManager } from "./chat-manager.ts";
import { leadOf, mustLead } from "./feature-lead.ts";
import { commitFeature, lookAt, type FeatureLook } from "./feature-look.ts";
import type { MergeGit } from "./merge-git.ts";
import { sendThenRecord } from "./send-then-record.ts";
import type { Scan } from "./work-scan.ts";

export interface UatBackDeps {
  scan: (dir: string) => Promise<Scan | null>;
  lane: CardLane;
  now: () => Date;
  chats: Pick<ChatManager, "list" | "dirOf" | "open" | "send">;
  /** Files a failure that fits no story as a bug under the feature. Without it such a failure is refused. */
  bugs?: Pick<BugFiling, "file">;
  git: MergeGit;
}

type Answer = Promise<{ feature: string; message: string }>;

const isDraft = (card: Card | undefined, cards: readonly Card[]): boolean =>
  card?.status === "draft" || cards.find((c) => c.id === card?.parent)?.status === "draft";

export function createUatBack({ scan: scanDir, lane, now, chats, bugs, git }: UatBackDeps) {
  const routing = new Set<string>();
  const at = () => toIso(now());
  const rescan = (dir: string) => scanDir(dir).catch(() => null);

  /** Feature `id` in progress with its UAT begun, read fresh; refused otherwise. */
  async function look(dir: string, id: string): Promise<FeatureLook> {
    const found = await lookAt(git, await scanDir(dir), id);
    if (!found || !uatStatusOf(found.card)) throw new ApiError(UAT_MESSAGES.notWaiting(id));
    return found;
  }

  /** The feature's Dev Lead chat, open in this project, or why a message can't reach it. */
  async function leadChat(dir: string, id: string): Promise<string> {
    const lead = leadOf(chats, dir, await look(dir, id));
    if (!lead) throw new ApiError(CHANGES_REFUSALS.noLead);
    if (chats.dirOf(lead) !== dir) throw new ApiError(CHANGES_REFUSALS.leadGone);
    await chats.open(lead);
    return lead;
  }

  /** Writes `change` of feature `id` read fresh, in the lane, refused with the string it may answer instead. */
  async function change(dir: string, id: string, edit: (found: FeatureLook) => Card | string, message: string) {
    await lane.exclusive(async () => {
      const found = await look(dir, id);
      const next = edit(found);
      if (typeof next === "string") throw new ApiError(next);
      await commitFeature(git, found, serializeCard(next), `${id}: ${message}`);
    });
    await rescan(dir);
  }

  /** Reopens story `story` of the feature for `input`'s failure, then records it went there. */
  async function reopen(dir: string, input: RouteFailureInput & { to: "story" }, lead: string): Promise<void> {
    const { feature: id, scenario, story } = input;
    await lane.exclusive(async () => {
      const found = await look(dir, id);
      mustLead(chats, dir, found, lead);
      const failure = failureToRoute(found.card, scenario);
      if (typeof failure === "string") throw new ApiError(failure);
      const owned = ownedIn(found.scan, story);
      const card = owned?.owned.card;
      const refused = reopenRefusal(card, story, id);
      if (refused || !owned || !card) throw new ApiError(refused ?? UAT_MESSAGES.notStory(story, id));
      const owner = owned.owned.owner;
      if (owner.kind !== "feature" || owner.branch !== found.branch)
        throw new ApiError(UAT_BACK_MESSAGES.inWork(story));
      const next = reopenedStory(card, failure, found.config, draftAuthor(lead), at());
      const on = { ...found, card, path: owned.owned.path, root: owned.root };
      await commitFeature(git, on, serializeCard(next), `${story}: reopened by a UAT failure of ${id}`);
      await scanDir(dir);
      const fresh = await look(dir, id);
      const routed = withFailureRouted(fresh.card, scenario, story);
      if (typeof routed === "string") throw new ApiError(routed);
      await commitFeature(git, fresh, serializeCard(routed), `${id}: UAT failure sent to ${story}`);
    });
  }

  /** Files `input`'s failure as a bug under the feature, then records it went there. */
  async function fileBug(dir: string, input: RouteFailureInput & { to: "bug" }, lead: string): Promise<string> {
    const { feature: id, scenario } = input;
    const found = await look(dir, id);
    mustLead(chats, dir, found, lead);
    const failure = failureToRoute(found.card, scenario);
    if (typeof failure === "string") throw new ApiError(failure);
    if (!bugs) throw new ApiError(UAT_BACK_MESSAGES.noBugs);
    const filed = await bugs.file(dir, failureBug(failure, input.title), `feature:${id}`, draftAuthor(lead));
    await change(dir, id, (f) => withFailureRouted(f.card, scenario, filed.id), `UAT failure sent to ${filed.id}`);
    return filed.id;
  }

  return {
    /**
     * Sends the run's failures to the feature's Dev Lead, then records them sent: when the run is over, or the user
     * stopped it at a failure, and again from the run when that send didn't go. Refused once they went.
     */
    async send(dir: string, id: string): Promise<null> {
      let lead = "";
      await sendThenRecord({
        lane,
        open: async () => {
          lead = await leadChat(dir, id);
        },
        send: async () => {
          const found = await look(dir, id);
          if (uatStatusOf(found.card) === "sent") throw new ApiError(UAT_BACK_MESSAGES.sentAlready(id));
          const scenarios = scenariosOf(found.card);
          if (runFailures(scenarios).length === 0) throw new ApiError(UAT_BACK_MESSAGES.nothingToSend(id));
          chats.send(lead, failuresMessage(found.card, !runFailed(scenarios)));
        },
        record: async () => {
          const found = await look(dir, id);
          await commitFeature(git, found, serializeCard(withSent(found.card, at())), `${id}: UAT failures sent`);
          return true;
        },
      });
      await rescan(dir);
      return null;
    },

    /** The user's feedback during a run, which isn't a failure: sent to the feature's Dev Lead, then kept on the card. */
    async feedback(dir: string, id: string, text: string): Promise<null> {
      const refused = feedbackRefusal(text);
      if (refused) throw new ApiError(refused);
      let lead = "";
      await sendThenRecord({
        lane,
        open: async () => {
          lead = await leadChat(dir, id);
        },
        send: async () => {
          const found = await look(dir, id);
          chats.send(lead, feedbackMessage(id, feedbackOf(found.card).length + 1, text));
        },
        record: async () => {
          const found = await look(dir, id);
          await commitFeature(git, found, serializeCard(withFeedback(found.card, text).card), `${id}: UAT feedback`);
          return true;
        },
      });
      await rescan(dir);
      return null;
    },

    /** The Dev Lead's `route_failure`, by the chat `lead`, which must lead the feature; what it is told. */
    async routeFailure(dir: string, input: RouteFailureInput, lead: string): Answer {
      const key = `${dir}\0${input.feature}\0${input.scenario}`;
      if (routing.has(key)) throw new ApiError(UAT_BACK_MESSAGES.routing(input.scenario));
      routing.add(key);
      try {
        let message = UAT_BACK_MESSAGES.routed(input.scenario, input.to === "story" ? input.story : "");
        if (input.to === "story") {
          await reopen(dir, input, lead);
          message += ` ${UAT_BACK_MESSAGES.reopened(input.story)}`;
        } else message = UAT_BACK_MESSAGES.routed(input.scenario, await fileBug(dir, input, lead));
        await rescan(dir);
        return { feature: input.feature, message };
      } finally {
        routing.delete(key);
      }
    },

    /** The Dev Lead's `route_feedback`: where a piece of feedback went, a draft card or the roadmap. */
    async routeFeedback(dir: string, input: RouteFeedbackInput, lead: string): Answer {
      const id = input.feature;
      await change(
        dir,
        id,
        (found) => {
          mustLead(chats, dir, found, lead);
          const cards = found.scan.resolution.cards.map((c) => c.card);
          if (
            input.to !== ROADMAP &&
            !isDraft(
              cards.find((c) => c.id === input.to),
              cards,
            )
          ) {
            return FEEDBACK_MESSAGES.notDraft(input.to);
          }
          return withFeedbackRouted(found.card, input.feedback, input.to);
        },
        `UAT feedback ${input.feedback} went to ${input.to}`,
      );
      return { feature: id, message: FEEDBACK_MESSAGES.routed(input.feedback, input.to) };
    },

    /** The Tester's `mark_affected`, by the chat `chat`, which must be the feature's Tester: the follow-up run. */
    async markAffected(dir: string, input: MarkAffectedInput, chat: string): Answer {
      const id = input.feature;
      let size = 0;
      await change(
        dir,
        id,
        (found) => {
          const cards = found.scan.resolution.cards.map((c) => c.card);
          if (!atUat(found.card, cards, found.config)) return UAT_MESSAGES.notWaiting(id);
          const tester = chats.list(dir).find((c) => c.id === chat);
          if (tester?.role.id !== TESTER_ROLE || tester.card !== id) return UAT_MESSAGES.notTester;
          const next = withFollowUp(found.card, input.scenarios, draftAuthor(chat), at());
          if (typeof next !== "string") size = followUpSize(next);
          return next;
        },
        "UAT follow-up run by the Tester",
      );
      return { feature: id, message: UAT_BACK_MESSAGES.followUp(id, size) };
    },
  };
}

export type UatBack = ReturnType<typeof createUatBack>;
